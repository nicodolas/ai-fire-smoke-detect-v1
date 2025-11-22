import express from "express";
import path from "path";
import fs from "fs";
import axios from "axios";
import FormData from "form-data";
import { fileURLToPath } from "url";

import { uploadImageToCloudinary } from "../utils/uploadImage.js";
import { uploadVideo } from "../utils/uploadVideo.js";
import { cutLastSeconds } from "../services/videoClipper.js";
import {
  startRecorderForCamera,
  getLatestSegment,
} from "../services/videoRecorder.js";

import { verifyToken } from "../middlewares/auth.js";
import admin from "../firebase/admin.js";
import { broadcastAlertToCameraUsers } from "../utils/alertsSocket.js";

const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DETECTOR_URL = process.env.DETECTOR_URL || "http://localhost:8000/detect";
const ALERT_API = process.env.ALERT_API || "http://localhost:3000/api/alerts";

// Tạo thư mục lưu ảnh tạm (nếu chưa có)
const UPLOAD_DIR = path.join(__dirname, "../uploads");
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);

// ===================== BIẾN CACHE / CONFIG =====================
// Lưu clip video theo từng camera trong 30 phút
const VIDEO_CACHE = {}; // VIDEO_CACHE[cameraId] = { url, timestamp }

// Cache thông tin camera (streamUrl) trong 5 phút
const CAMERA_INFO_CACHE = {}; // CAMERA_INFO_CACHE[cameraId] = { streamUrl, cachedAt }

// Thời gian reuse clip: default 30 phút
const REUSE_MS = 30 * 60 * 1000;

// Cache camera info 5 phút
const CAMERA_INFO_TTL =0;

// Cắt clip dài 30 giây
const CLIP_SEC = 30;

// Poll segment nhiều lần cho chắc
const SEGMENT_POLL_ATTEMPTS = 6;
const SEGMENT_POLL_INTERVAL_MS = 500;

// === CƠ CHẾ GIỚI HẠN ALERT (COOLDOWN) ===
// Mỗi camera chỉ gửi 1 alert / COOLDOWN_MS
const COOLDOWN_MINUTES = Number(process.env.ALERT_COOLDOWN_MINUTES || 8); // mặc định 8 phút
const COOLDOWN_MS = COOLDOWN_MINUTES * 60 * 1000;
const ALERT_COOLDOWN = {}; // ALERT_COOLDOWN[cameraId] = timestamp_last_alert

// ==================================================================
// HÀM LẤY THÔNG TIN CAMERA (có cache 5 phút để giảm Firestore)
// ==================================================================
async function readCameraInfo(cameraId) {
  const cached = CAMERA_INFO_CACHE[cameraId];
  const now = Date.now();

  // Nếu cache còn hạn → dùng cache
  if (cached && now - cached.cachedAt < CAMERA_INFO_TTL) return cached;

  try {
    const camSnap = await admin
      .firestore
      .collection("users")
      .doc(process.env.ADMIN_UID)
      .collection("cameras")
      .doc(cameraId)
      .get();

    if (!camSnap.exists) return null;

    const data = camSnap.data();

    CAMERA_INFO_CACHE[cameraId] = {
      streamUrl: data.streamUrl,
      cachedAt: now,
    };

    return CAMERA_INFO_CACHE[cameraId];
  } catch (err) {
    console.error("[readCameraInfo] Lỗi Firestore:", err.message);
    return null;
  }
}

// ==================================================================
// Poll đợi lấy segment mới nhất từ recorder (ổn định hơn timeout cứng)
// ==================================================================
async function waitForLatestSegment(cameraId) {
  for (let i = 0; i < SEGMENT_POLL_ATTEMPTS; i++) {
    try {
      const seg = getLatestSegment(cameraId);
      if (seg) return seg;
    } catch (_) {}

    await new Promise((r) => setTimeout(r, SEGMENT_POLL_INTERVAL_MS));
  }
  return null;
}

// ==================================================================
// ========================= ROUTE DETECT ============================
// ==================================================================
router.post("/", verifyToken, async (req, res) => {
  try {
    if (!req.files || !req.files.image) {
      return res.status(400).json({ error: "Thiếu ảnh từ worker" });
    }

    const { cameraId, cameraName, location } = req.body || {};
    if (!cameraId) return res.status(400).json({ error: "Thiếu cameraId" });

    // Lưu frame tạm dưới dạng file (async, không block)
    const buffer = req.files.image.data;
    const fileName = `${Date.now()}.jpg`;
    const filePath = path.join(UPLOAD_DIR, fileName);
    await fs.promises.writeFile(filePath, buffer);

    // Gửi sang Python detector
    const form = new FormData();
    form.append("image", fs.createReadStream(filePath));

    let detectRes;

    try {
      detectRes = await axios.post(DETECTOR_URL, form, {
        headers: form.getHeaders(),
        timeout: 10000,
      });
    } catch (err) {
      try {
        await fs.promises.unlink(filePath);
      } catch (_) {}
      return res.status(500).json({ error: "Detector không phản hồi" });
    }

    const result = detectRes.data;

    // TRẢ KẾT QUẢ CHO WORKER NGAY LẬP TỨC
    res.json(result);

    // Xác định có cảnh báo hay không
    const isAlert =
      result?.fire_detected && ["fire", "smoke"].includes(result.class);

    const now = Date.now();
    const lastAlertAt = ALERT_COOLDOWN[cameraId] || 0;
    const withinCooldown = now - lastAlertAt < COOLDOWN_MS;

    // Nếu đang trong cooldown thì KHÔNG gửi alert (cả early và full).
    // Trả về sớm (đã gửi response), xóa file tạm và không làm background.
    if (isAlert && withinCooldown) {
      console.log(
        `[detect] Bỏ qua alert từ camera ${cameraId} do trong ${COOLDOWN_MINUTES} phút cooldown`
      );
      // dọn file tạm rồi return (background job không chạy)
      try {
        await fs.promises.unlink(filePath);
      } catch (_) {}
      return;
    }

    // ===================== PHASE 1: EARLY ALERT ======================
    // Nếu không trong cooldown thì gửi early alert
    if (isAlert) {
      broadcastAlertToCameraUsers(cameraId, {
        type: result.class,
        cameraId,
        cameraName,
        location,
        confidence: result.confidence,
        timestamp: Date.now(),
        imageUrl: null,
        videoUrl: null,
        isEarly: true,
      });
    }

    // ===================== PHASE 2: FULL ALERT ======================
    if (isAlert) {
      (async () => {
        try {
          const type = result.class;

          // -------- Upload ảnh lên Cloudinary --------
          let imageUrl = null;
          try {
            imageUrl = await uploadImageToCloudinary(filePath, "alerts");
          } catch (err) {
            console.error("[uploadImage] Lỗi upload ảnh:", err.message);
          }

          // -------- Tạo alert trong DB (chỉ có ảnh) --------
          let alertId = null;
          try {
            const alertRes = await axios.post(
              ALERT_API,
              { cameraId, cameraName, location, type, imageUrl },
              { headers: { "x-worker-secret": process.env.WORKER_SECRET } }
            );
            alertId = alertRes.data?.alertId;
          } catch (err) {
            console.error("[ALERT_API create] lỗi:", err.message);
          }

          // ===================== VIDEO LOGIC ==========================
          let finalVideoUrl = null;

          // Lấy streamUrl từ cache hoặc Firestore
          const camInfo = await readCameraInfo(cameraId);

          if (camInfo?.streamUrl) {
            // Khởi động recorder nếu chưa chạy
            try {
              startRecorderForCamera(cameraId, camInfo.streamUrl);
            } catch (_) {}

            const cached = VIDEO_CACHE[cameraId];

            // --------- Nếu clip còn hạn 30 phút → dùng lại ----------
            if (cached && Date.now() - cached.timestamp < REUSE_MS) {
              finalVideoUrl = cached.url;

              // Broadcast full alert NGAY LẬP TỨC
              broadcastAlertToCameraUsers(cameraId, {
                type,
                cameraId,
                cameraName,
                location,
                confidence: result.confidence,
                timestamp: Date.now(),
                imageUrl,
                videoUrl: finalVideoUrl,
                isEarly: false,
              });

              // Patch DB sau (không block)
              if (alertId) {
                axios
                  .patch(
                    `${ALERT_API}/${alertId}`,
                    { videoUrl: finalVideoUrl },
                    {
                      headers: { "x-worker-secret": process.env.WORKER_SECRET },
                    }
                  )
                  .catch(() => {});
              }
            } else {
              // --------- Tạo clip mới từ segment ---------
              const segmentPath = await waitForLatestSegment(cameraId);

              if (segmentPath) {
                try {
                  const clipPath = await cutLastSeconds(segmentPath, CLIP_SEC);

                  if (clipPath && fs.existsSync(clipPath)) {
                    const up = await uploadVideo(
                      clipPath,
                      `fire_alerts/${cameraId}`
                    );

                    finalVideoUrl = up?.secure_url;
                    VIDEO_CACHE[cameraId] = {
                      url: finalVideoUrl,
                      timestamp: Date.now(),
                    };

                    // PATCH alert với videoUrl
                    if (alertId && finalVideoUrl) {
                      axios
                        .patch(
                          `${ALERT_API}/${alertId}`,
                          { videoUrl: finalVideoUrl },
                          {
                            headers: {
                              "x-worker-secret": process.env.WORKER_SECRET,
                            },
                          }
                        )
                        .catch(() => {});
                    }

                    // broadcast full alert
                    broadcastAlertToCameraUsers(cameraId, {
                      type,
                      cameraId,
                      cameraName,
                      location,
                      confidence: result.confidence,
                      timestamp: Date.now(),
                      imageUrl,
                      videoUrl: finalVideoUrl,
                      isEarly: false,
                    });

                    // xóa clip tạm
                    fs.promises.unlink(clipPath).catch(() => {});
                  }
                } catch (err) {
                  console.log("[video clip error]", err.message);
                }
              }
            }
          }

          // ===== Trường hợp không có video → vẫn broadcast full alert =====
          if (!finalVideoUrl) {
            broadcastAlertToCameraUsers(cameraId, {
              type,
              cameraId,
              cameraName,
              location,
              confidence: result.confidence,
              timestamp: Date.now(),
              imageUrl,
              videoUrl: null,
              isEarly: false,
            });
          }

          // ===== Sau khi đã broadcast full alert thành công (có hoặc không có video)
          // CẬP NHẬT thời điểm alert cuối cùng cho cơ chế cooldown
          ALERT_COOLDOWN[cameraId] = Date.now();
        } catch (err) {
          console.error("[detect background] lỗi:", err.message);
        } finally {
          // Xóa file ảnh tạm (không block)
          fs.promises.unlink(filePath).catch(() => {});
        }
      })();
    } else {
      // nếu không alert → xóa file ảnh
      fs.promises.unlink(filePath).catch(() => {});
    }
  } catch (err) {
    console.error("Detector error:", err);
    res.status(500).json({ error: "Detector error" });
  }
});

export default router;

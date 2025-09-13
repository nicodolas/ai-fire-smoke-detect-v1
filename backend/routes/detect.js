import express from "express";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import axios from "axios";
import FormData from "form-data";
import { uploadImageToCloudinary } from "../utils/uploadImage.js";
import { verifyToken } from "../middlewares/auth.js"; // Middleware verifyToken

const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Multer lưu ảnh tạm
const upload = multer({ dest: path.join(__dirname, "../uploads") });

// URL Python detector service
const DETECTOR_URL = process.env.DETECTOR_URL || "http://localhost:8000/detect";

// URL API alert Firestore
const ALERT_API = process.env.ALERT_API || "http://localhost:3000/api/alerts";

/**
 * POST /detect
 * Body: image file + cameraId, cameraName, location
 * Header: Authorization: Bearer <firebase_token>
 */
router.post("/", verifyToken, upload.single("image"), async (req, res) => {
  if (!req.file)
    return res.status(400).json({ error: "No image file uploaded" });

  const filePath = req.file.path;
  const { cameraId, cameraName, location } = req.body;
  const authHeader = req.headers.authorization; // Firebase token

  try {
    // 1️⃣ Gửi ảnh sang Python detector
    const formData = new FormData();
    formData.append("image", fs.createReadStream(filePath));

    const response = await axios.post(DETECTOR_URL, formData, {
      headers: formData.getHeaders(),
      timeout: 10000,
    });

    const result = response.data;

    // 2️⃣ Trả ngay kết quả detect cho client
    res.json(result);

    // 3️⃣ Nếu phát hiện fire/smoke → upload Cloudinary + gọi alert API
    if (result.fire_detected && ["fire", "smoke"].includes(result.class)) {
      (async () => {
        try {
          const type = result.class; // "fire" hoặc "smoke"
          const cloudUrl = await uploadImageToCloudinary(filePath, "alerts");
          console.log("✅ Uploaded to Cloudinary:", cloudUrl);

          // Gọi API alert Firestore, backend alert route sẽ dùng req.uid từ verifyToken
          await axios.post(
            ALERT_API,
            { cameraId, cameraName, location, type, imageUrl: cloudUrl },
            { headers: { Authorization: authHeader } }
          );

          console.log("✅ Alert saved successfully");
        } catch (err) {
          console.error("⚠️ Upload/Alert failed:", err.message);
        } finally {
          fs.unlink(filePath, (unlinkErr) => {
            if (unlinkErr)
              console.error("⚠️ Failed to delete temp file:", unlinkErr);
          });
        }
      })();
    } else {
      // Nếu không phải fire/smoke → xóa file tạm luôn
      fs.unlink(filePath, (unlinkErr) => {
        if (unlinkErr)
          console.error("⚠️ Failed to delete temp file:", unlinkErr);
      });
    }
  } catch (err) {
    console.error("❌ Detector service error:", err.message);

    if (err.response) {
      res.status(err.response.status).json(err.response.data);
    } else {
      res.status(500).json({ error: "Failed to call detector service" });
    }

    fs.unlink(filePath, (unlinkErr) => {
      if (unlinkErr) console.error("⚠️ Failed to delete temp file:", unlinkErr);
    });
  }
});

export default router;

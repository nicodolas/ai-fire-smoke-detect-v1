import express from "express";
import admin from "../firebase/admin.js";
import { spawn } from "child_process";

const router = express.Router();
const workerStreams = {}; // Tách riêng với frontend streams

// FFmpeg worker chạy FPS thấp để giảm tải CPU
const WORKER_FPS = 2;

// JPEG rỗng fallback
const EMPTY_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

function startWorkerFFmpeg(cameraId, streamUrl) {
  console.log(`▶ Worker FFmpeg START for ${cameraId} — URL = ${streamUrl}`);

  const args = [
    "-rtsp_transport",
    "udp", // Camera chỉ hỗ trợ UDP (đã test)

    "-timeout",
    "10000000",

    "-i",
    streamUrl,
    "-vf",
    `fps=${WORKER_FPS}`,
    "-f",
    "image2pipe",
    "-vcodec",
    "mjpeg",
    "-",
  ];

  console.log(`🔧 FFmpeg command: ffmpeg ${args.join(' ')}`);

  const ff = spawn("ffmpeg", args);

  workerStreams[cameraId] = {
    ffmpeg: ff,
    buffer: Buffer.alloc(0),
    lastFrame: null,
  };

  const state = workerStreams[cameraId];

  // 🟥 LOG lỗi FFmpeg
  ff.stderr.on("data", (d) => {
    const msg = d.toString();
    // Chỉ log lỗi quan trọng, bỏ qua warning
    if (msg.includes('Error') || msg.includes('error') || msg.includes('Failed')) {
      console.error(`[worker-ffmpeg ${cameraId} STDERR]`, msg);
    }
  });

  ff.stdout.on("data", (chunk) => {
    console.log(`✅ [worker-ffmpeg ${cameraId}] Received ${chunk.length} bytes`);
    
    state.buffer = Buffer.concat([state.buffer, chunk]);

    const SOI = state.buffer.indexOf(Buffer.from([0xff, 0xd8]));
    const EOI = state.buffer.indexOf(Buffer.from([0xff, 0xd9]), SOI + 2);

    if (SOI !== -1 && EOI !== -1) {
      state.lastFrame = state.buffer.slice(SOI, EOI + 2);
      state.buffer = state.buffer.slice(EOI + 2);
      console.log(`🖼️ [worker-ffmpeg ${cameraId}] Frame extracted: ${state.lastFrame.length} bytes`);
    }

    if (state.buffer.length > 1024 * 1024) {
      console.warn(`[worker-ffmpeg ${cameraId}] buffer reset (too large)`);
      state.buffer = Buffer.alloc(0);
    }
  });

  ff.on("exit", (code, signal) => {
    console.log(
      `🔄 Worker FFmpeg EXIT for ${cameraId} — code: ${code}, signal: ${signal}`
    );
    delete workerStreams[cameraId];
  });

  ff.on("error", (err) => {
    console.error(`❌ [worker-ffmpeg ${cameraId}] Spawn error:`, err);
  });
}

router.get("/:cameraId", async (req, res) => {
  try {
    const camId = req.params.cameraId;

    const snap = await admin.firestore
      .collection("users")
      .doc(process.env.ADMIN_UID)
      .collection("cameras")
      .doc(camId)
      .get();

    if (!snap.exists) return res.status(404).send("Camera not found");

    const { streamUrl } = snap.data();

    // Nếu chưa có FFmpeg worker thì tạo mới
    if (!workerStreams[camId]) {
      console.log(`⚙️ Creating FFmpeg worker for ${camId}`);
      startWorkerFFmpeg(camId, streamUrl);

      res.set("Content-Type", "image/jpeg");
      return res.send(EMPTY_JPEG);
    }

    const state = workerStreams[camId];

    // Nếu chưa có frame
    if (!state.lastFrame) {
      console.log(`⏳ Worker waiting first frame: ${camId}`);
      res.set("Content-Type", "image/jpeg");
      return res.send(EMPTY_JPEG);
    }

    // Trả frame cho worker
    res.set("Content-Type", "image/jpeg");
    res.send(state.lastFrame);
  } catch (err) {
    console.error("❌ Worker Stream error:", err);
    res.set("Content-Type", "image/jpeg");
    res.send(EMPTY_JPEG);
  }
});

export default router;
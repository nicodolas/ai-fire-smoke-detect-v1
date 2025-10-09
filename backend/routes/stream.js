import express from "express";
import { verifyToken } from "../middlewares/auth.js";
import admin from "../firebase/admin.js";
import ffmpeg from "fluent-ffmpeg";

const router = express.Router();

/**
 * @route GET /api/stream/:cameraId
 * @desc Stream camera RTSP → MJPEG
 * @access Private (Firebase Auth)
 */
router.get("/:cameraId", verifyToken, async (req, res) => {
  const { cameraId } = req.params;

  try {
    // 🔹 Lấy thông tin camera từ Firestore
    const cameraDoc = await admin
      .firestore
      .collection("users")
      .doc(req.uid)
      .collection("cameras")
      .doc(cameraId)
      .get();

    if (!cameraDoc.exists) {
      return res.status(404).json({ message: "Camera not found" });
    }

    const { streamUrl, cameraName } = cameraDoc.data();
    if (!streamUrl) {
      return res.status(400).json({ message: "Camera stream URL not found" });
    }

    console.log(`🎥 Starting stream for: ${cameraName} (${cameraId})`);

    // Thiết lập header để gửi MJPEG
    res.writeHead(200, {
      "Content-Type": "multipart/x-mixed-replace; boundary=frame",
      "Cache-Control": "no-cache",
      Connection: "close",
      Pragma: "no-cache",
    });

    // 🔹 Khởi tạo FFmpeg để đọc RTSP → MJPEG
    const command = ffmpeg(streamUrl)
      .addOptions(["-f mjpeg", "-r 10", "-q:v 5"]) // 10fps, chất lượng trung bình
      .outputFormat("mjpeg")
      .on("start", () => {
        console.log(`🔗 Connected to stream: ${streamUrl}`);
      })
      .on("error", (err) => {
        console.error(`❌ Stream error (${cameraId}):`, err.message);
        if (!res.headersSent) res.status(500).end();
      })
      .pipe(res, { end: true });

    // 🔹 Dừng stream khi client ngắt kết nối
    req.on("close", () => {
      console.log(`🛑 Client disconnected from ${cameraName}`);
      command.kill("SIGKILL");
    });
  } catch (err) {
    console.error("Error streaming camera:", err);
    res.status(500).json({ message: "Error streaming camera" });
  }
});

export default router;

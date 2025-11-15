import express from "express";
import admin from "../firebase/admin.js";
import { spawn } from "child_process";

const router = express.Router();

router.get("/:cameraId", async (req, res) => {
  try {
    const cameraId = req.params.cameraId;

    // Lấy thông tin camera
    const snap = await admin.firestore
      .collection("users")
      .doc(process.env.ADMIN_UID)
      .collection("cameras")
      .doc(cameraId)
      .get();

    if (!snap.exists) return res.status(404).send("Camera not found");

    const { streamUrl } = snap.data();

    // Tự detect kiểu stream dựa vào URL
    const isRtsp = streamUrl.startsWith("rtsp://");

    // Tạo args cho ffmpeg
    const args = [];
    if (isRtsp) {
      args.push("-rtsp_transport", "udp");
    }
    args.push("-i", streamUrl, "-frames:v", "1", "-f", "image2", "-");

    // Spawn ffmpeg
    const ff = spawn("ffmpeg", args, {
      windowsHide: true,
      detached: false,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let chunks = [];
    let ffError = [];

    ff.stdout.on("data", (c) => chunks.push(c));
    ff.stderr.on("data", (c) => ffError.push(c.toString()));

    // Timeout 5s để tránh treo ffmpeg
    const timer = setTimeout(() => {
      ff.kill("SIGKILL");
      console.error("❌ FFmpeg timeout:", cameraId);
      return res.status(504).send("FFmpeg timeout");
    }, 5000);

    ff.on("exit", () => {
      clearTimeout(timer);

      if (chunks.length === 0) {
        console.error("❌ FFmpeg failed:", ffError.join(""));
        return res.status(500).send("FFmpeg error");
      }

      res.set("Content-Type", "image/jpeg");
      res.send(Buffer.concat(chunks));
    });
  } catch (err) {
    console.error("❌ Snapshot error:", err);
    res.status(500).send("Server error");
  }
});

export default router;

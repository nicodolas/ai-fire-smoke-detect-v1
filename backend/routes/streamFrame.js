import express from "express";
import admin from "../firebase/admin.js";
import { spawn } from "child_process";

const router = express.Router();
const streams = {};
const FPS = Number(process.env.STREAM_FPS || 5);

function detectType(url) {
  const u = url.toLowerCase();
  if (u.startsWith("rtsp://")) return "rtsp";
  if (u.includes(".m3u8")) return "hls";
  if (u.startsWith("http://") || u.startsWith("https://")) return "http";
  return "unknown";
}

function startFFmpeg(cameraId, streamUrl) {
  const type = detectType(streamUrl);

  let args = [
    "-nostdin",
    "-hide_banner",
    "-loglevel",
    "warning",

  
    ...(type === "rtsp"
      ? [
          "-rtsp_transport",
          "tcp",
          "-fflags",
          "+genpts",
          "-flags",
          "low_delay",
          "-use_wallclock_as_timestamps",
          "1",
          "-reorder_queue_size",
          "0",
          "-max_delay",
          "500000", // 500 ms
          "-rw_timeout",
          "5000000", // 5s
          "-timeout",
          "5000000", // 5s
          "-err_detect",
          "ignore_err",
          "-fflags",
          "+discardcorrupt",
        ]
      : []),

    "-i",
    streamUrl,

    "-vf",
    `fps=${FPS}`,
    "-an",
    "-f",
    "image2pipe",
    "-vcodec",
    "mjpeg",
    "-",
  ];

  const ff = spawn("ffmpeg", args, {
    windowsHide: true,
    detached: false,
    stdio: ["ignore", "pipe", "pipe"],
  });

  streams[cameraId] = {
    ffmpeg: ff,
    buffer: Buffer.alloc(0),
    lastFrame: null,
    lastUpdate: Date.now(),
    restarting: false,
  };

  const state = streams[cameraId];

  ff.stdout.on("data", (chunk) => {
    state.buffer = Buffer.concat([state.buffer, chunk]);

    let start = state.buffer.indexOf(Buffer.from([0xff, 0xd8]));
    let end = state.buffer.indexOf(Buffer.from([0xff, 0xd9]), start + 2);

    while (start !== -1 && end !== -1) {
      state.lastFrame = state.buffer.slice(start, end + 2);
      state.lastUpdate = Date.now();
      state.buffer = state.buffer.slice(end + 2);

      start = state.buffer.indexOf(Buffer.from([0xff, 0xd8]));
      end = state.buffer.indexOf(Buffer.from([0xff, 0xd9]), start + 2);
    }
  });

  ff.stderr.on("data", (c) => {
    const s = c.toString().toLowerCase();
    if (s.includes("error") || s.includes("fail") || s.includes("invalid")) {
      console.error(`ffmpeg [${cameraId}]:`, s);
    }
  });

  ff.on("exit", () => {
    if (!state.restarting) {
      state.restarting = true;
      console.log(`🔄 Restarting FFmpeg for camera ${cameraId}`);
      setTimeout(() => startFFmpeg(cameraId, streamUrl), 1500);
    }
  });
}

router.get("/:cameraId", async (req, res) => {
  try {
    const cameraId = req.params.cameraId;

    const snap = await admin.firestore
      .collection("users")
      .doc(process.env.ADMIN_UID)
      .collection("cameras")
      .doc(cameraId)
      .get();

    if (!snap.exists) return res.status(404).send("Camera not found");

    const { streamUrl } = snap.data();
    if (!streamUrl) return res.status(400).send("No streamUrl");

    // Start FFmpeg if not running
    if (!streams[cameraId] || !streams[cameraId].ffmpeg) {
      startFFmpeg(cameraId, streamUrl);
    }

    const state = streams[cameraId];

    const warmup = 5000;
    if (!state.lastFrame || Date.now() - state.lastUpdate > warmup) {
      return res.status(503).send("Camera warming up");
    }

    res.set("Content-Type", "image/jpeg");
    res.send(state.lastFrame);
  } catch (err) {
    console.error(err);
    res.status(500).send("Server error");
  }
});

export default router;

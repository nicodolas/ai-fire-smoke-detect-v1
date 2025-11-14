import express from "express";
import admin from "../firebase/admin.js";
import { spawn } from "child_process";

const router = express.Router();

router.get("/:cameraId", async (req, res) => {
  const cameraId = req.params.cameraId;

  const snap = await admin.firestore
    .collection("users")
    .doc(process.env.ADMIN_UID)
    .collection("cameras")
    .doc(cameraId)
    .get();

  if (!snap.exists) return res.status(404).send("Camera not found");

  const { streamUrl } = snap.data();

  const ff = spawn("ffmpeg", [
    "-rtsp_transport",
    "udp",
    "-i",
    streamUrl,
    "-frames:v",
    "1",
    "-f",
    "image2",
    "-",
  ]);

  let chunks = [];
  ff.stdout.on("data", (c) => chunks.push(c));
  ff.on("exit", () => {
    res.set("Content-Type", "image/jpeg");
    res.send(Buffer.concat(chunks));
  });
});

export default router;

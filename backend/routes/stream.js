import express from "express";
import admin from "../firebase/admin.js";
import { createMjpegStream } from "../utils/streamSocket.js";

const router = express.Router();

router.get("/:cameraId", async (req, res) => {
  const token = req.query?.token;
  if (!token) return res.status(403).send("Missing token");

  let uid;
  try {
    const decoded = await admin.auth.verifyIdToken(token);
    uid = decoded.uid;
  } catch {
    return res.status(403).send("Invalid token");
  }

  const camDoc = await admin.firestore
    .collection("users")
    .doc(uid)
    .collection("cameras")
    .doc(req.params.cameraId)
    .get();

  if (!camDoc.exists) return res.status(404).send("Camera not found");

  const { streamUrl } = camDoc.data();
  createMjpegStream(streamUrl, res);
});

export default router;

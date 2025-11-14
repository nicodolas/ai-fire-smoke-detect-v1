import express from "express";
import path from "path";
import fs from "fs";
import axios from "axios";
import FormData from "form-data";
import { fileURLToPath } from "url";

import { uploadImageToCloudinary } from "../utils/uploadImage.js";
import { verifyToken } from "../middlewares/auth.js";
import { broadcastAlertToCameraUsers } from "../utils/alertsSocket.js";

const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DETECTOR_URL = process.env.DETECTOR_URL || "http://localhost:8000/detect";
const ALERT_API = process.env.ALERT_API || "http://localhost:3000/api/alerts";

// Ensure uploads folder exists
const UPLOAD_DIR = path.join(__dirname, "../uploads");
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);

router.post("/", verifyToken, async (req, res) => {
  try {
    // MUST HAVE express-fileupload enabled in index.js
    if (!req.files || !req.files.image) {
      return res.status(400).json({ error: "No image uploaded" });
    }

    if (!req.body) {
      return res.status(400).json({ error: "Missing metadata" });
    }

    const { cameraId, cameraName, location } = req.body;
    const authHeader = req.headers.authorization;

    if (!cameraId) {
      return res.status(400).json({ error: "Missing cameraId" });
    }

    // Raw buffer from worker
    const imageBuffer = req.files.image.data;

    // Save temporary file
    const fileName = Date.now() + ".jpg";
    const filePath = path.join(UPLOAD_DIR, fileName);
    fs.writeFileSync(filePath, imageBuffer);

    // Forward file to Python detector
    const formData = new FormData();
    formData.append("image", fs.createReadStream(filePath));

    const detectorRes = await axios.post(DETECTOR_URL, formData, {
      headers: formData.getHeaders(),
      timeout: 10000,
    });

    const result = detectorRes.data;

    // Send detect result immediately
    res.json(result);

    const isAlert =
      result.fire_detected && ["fire", "smoke"].includes(result.class);

    // Phase 1 — early alert without image
    if (isAlert) {
      broadcastAlertToCameraUsers(cameraId, {
        type: result.class,
        cameraId,
        cameraName,
        location,
        confidence: result.confidence || null,
        timestamp: Date.now(),
        imageUrl: null,
        isEarly: true,
      });
    }

    // Phase 2 — upload image, save alert, push full alert
    if (isAlert) {
      (async () => {
        try {
          const type = result.class;

          // Upload to Cloudinary
          const cloudUrl = await uploadImageToCloudinary(filePath, "alerts");
         // console.log("cloudUrl:", cloudUrl);
          // Save alert to DB (via ALERT_API)
          await axios.post(
            ALERT_API,
            { cameraId, cameraName, location, type, imageUrl: cloudUrl },
            { headers: { "x-worker-secret": process.env.WORKER_SECRET } }
          );

          // Full alert
          broadcastAlertToCameraUsers(cameraId, {
            type,
            cameraId,
            cameraName,
            location,
            confidence: result.confidence || null,
            timestamp: Date.now(),
            imageUrl: cloudUrl,
            isEarly: false,
          });
        } catch (err) {
          console.error("Alert handling failed:", err.message);
        } finally {
          fs.unlink(filePath, () => {});
        }
      })();
    } else {
      fs.unlink(filePath, () => {}); // not an alert → delete temp file
    }
  } catch (err) {
    console.error("Detector error:", err);
    res.status(500).json({ error: "Detector error" });
  }
});

export default router;

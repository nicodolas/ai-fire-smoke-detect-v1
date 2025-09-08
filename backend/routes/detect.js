import express from "express";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import axios from "axios";
import FormData from "form-data";

const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Cấu hình nơi lưu ảnh upload tạm
const upload = multer({ dest: path.join(__dirname, "../uploads") });

// Địa chỉ service detector Python (FastAPI)
const DETECTOR_URL = process.env.DETECTOR_URL || "http://localhost:8000/detect";

router.post("/", upload.single("image"), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No image file uploaded" });
  }

  const filePath = req.file.path;

  try {
    // Chuẩn bị form-data để gửi ảnh sang detector service
    const formData = new FormData();
    formData.append("image", fs.createReadStream(filePath));

    // Gọi sang Python detector service
    const response = await axios.post(DETECTOR_URL, formData, {
      headers: formData.getHeaders(),
      timeout: 10000, // 10s timeout tránh treo request
    });

    res.json(response.data);
  } catch (err) {
    console.error("❌ Detector service error:", err.message);

    if (err.response) {
      // Python service trả lỗi
      res.status(err.response.status).json(err.response.data);
    } else {
      // Lỗi khác (timeout, không kết nối được, ...)
      res.status(500).json({ error: "Failed to call detector service" });
    }
  } finally {
    // Dọn file tạm ngay cả khi lỗi
    fs.unlink(filePath, (unlinkErr) => {
      if (unlinkErr) console.error("⚠️ Failed to delete temp file:", unlinkErr);
    });
  }
});

export default router;

import dotenv from "dotenv";
import express from "express";
import expressWs from "express-ws";
import cors from "cors";
import bodyParser from "body-parser";

import detectRouter from "./routes/detect.js";
import cameraRouter from "./routes/cameras.js";
import alertRouter from "./routes/alerts.js";
import setupStreamRoute from "./routes/stream.js"; // ✅
import authRouter from "./routes/auth.js";
import adminRouter from "./routes/adminRoutes.js";
dotenv.config();

console.log("Cloudinary config:", {
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY ? "OK" : "MISSING",
  api_secret: process.env.CLOUDINARY_API_SECRET ? "OK" : "MISSING",
});

// ✅ Khởi tạo app + WebSocket
const app = express();
expressWs(app); // kích hoạt hỗ trợ WebSocket

app.use(
  cors({
    origin: "*",
  })
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 🔹 Kiểm tra API
app.get("/", (req, res) => {
  res.send("🔥 Fire Detection API is running!");
});

// 🔹 Gắn các routes khác
app.use("/api/detect", detectRouter);
app.use("/api/cameras", cameraRouter);
app.use("/api/alerts", alertRouter);
app.use("/api/auth", authRouter);
app.use("/api/admin", adminRouter);
// ✅ Setup RTSP stream WebSocket routes
setupStreamRoute(app); // ⬅ chỉ gọi hàm, KHÔNG dùng app.use()

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🔥 Backend running on http://localhost:${PORT}`);
});

import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import bodyParser from "body-parser";

import detectRouter from "./routes/detect.js";
import cameraRouter from "./routes/cameras.js";
import alertRouter from "./routes/alerts.js";
import streamRoutes from "./routes/stream.js";
import authRouter from "./routes/auth.js"; //

dotenv.config();

console.log("Cloudinary config:", {
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY ? "OK" : "MISSING",
  api_secret: process.env.CLOUDINARY_API_SECRET ? "OK" : "MISSING",
});

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/", (req, res) => {
  res.send("🔥 Fire Detection API is running!");
});

app.use("/api/detect", detectRouter);
app.use("/api/cameras", cameraRouter);
app.use("/api/alerts", alertRouter);
app.use("/api/stream", streamRoutes);
app.use("/api/auth", authRouter);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () =>
  console.log(`🔥 Backend running on http://localhost:${PORT}`)
);

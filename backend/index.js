import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import bodyParser from "body-parser";

import detectRouter from "./routes/detect.js";
import cameraRouter from "./routes/cameras.js";
import alertRouter from "./routes/alerts.js";

dotenv.config();

const app = express();
app.use(cors());
app.use(bodyParser.json());

app.get("/", (req, res) => {
  res.send("🔥 Fire Detection API is running!");
});

app.use("/api/detect", detectRouter);
app.use("/api/cameras", cameraRouter);
app.use("/api/alerts", alertRouter);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () =>
  console.log(`🔥 Backend running on http://localhost:${PORT}`)
);

import rtspRelay from "rtsp-relay";
import admin from "../firebase/admin.js";
import { verifyToken } from "../middlewares/auth.js";

export default function setupStreamRoute(app) {
  const { proxy } = rtspRelay(app);

  /**
   * 🔹 API trả wsUrl cho frontend
   * Frontend gọi trước để lấy wsUrl
   */
  app.get("/api/stream/:cameraId", verifyToken, async (req, res) => {
    const { cameraId } = req.params;
    const userId = req.uid; // từ middleware verifyToken

    try {
      const doc = await admin.firestore
        .collection("users")
        .doc(userId)
        .collection("cameras")
        .doc(cameraId)
        .get();

      if (!doc.exists || !doc.data().streamUrl) {
        return res.status(404).json({
          message: "Camera not found or missing stream URL",
        });
      }

      // Trả wsUrl để frontend kết nối WebSocket
      res.json({ wsUrl: `/api/stream/live/${cameraId}` });
    } catch (err) {
      console.error("🔥 Error fetching camera stream URL:", err);
      res.status(500).json({ message: "Error fetching camera stream" });
    }
  });

  /**
   * 🔹 WebSocket route: RTSP → WS
   * Frontend connect: ws://localhost:3000/api/stream/live/:cameraId?token=<firebaseToken>
   */
  app.ws("/api/stream/live/:cameraId", async (ws, req) => {
    const { cameraId } = req.params;
    const token = req.query.token;

    if (!token) {
      ws.close();
      console.warn("❌ WS connection rejected: missing token");
      return;
    }

    try {
      // Xác thực token với Firebase
      const decoded = await admin.auth.verifyIdToken(token);
      const userId = decoded.uid;

      // Lấy streamUrl từ Firestore
      const doc = await admin.firestore
        .collection("users")
        .doc(userId)
        .collection("cameras")
        .doc(cameraId)
        .get();

      if (!doc.exists || !doc.data().streamUrl) {
        ws.close();
        console.warn(`❌ WS connection rejected: camera ${cameraId} not found`);
        return;
      }

      const streamUrl = doc.data().streamUrl;

      // Chạy proxy RTSP → WebSocket
      proxy({ url: streamUrl, transport: "udp" })(ws);

      console.log(`📡 Streaming camera ${cameraId} for user ${userId}`);
    } catch (err) {
      console.error("❌ Stream relay error:", err);
      ws.close();
    }
  });
}

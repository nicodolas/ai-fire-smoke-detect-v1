// server.js
import express from "express";
import expressWs from "express-ws";
import rtspRelay from "rtsp-relay";

const app = express();
expressWs(app);
const { proxy } = rtspRelay(app);

// 🔹 WS route hardcode RTSP
app.ws("/stream/live/test", (ws, req) => {
  const streamUrl = "rtsp://admin:Hieucamera@192.168.1.76:554/onvif1"; // hardcode camera

  console.log("Client connected to test stream");
  proxy({ url: streamUrl, transport: "udp" })(ws);

  ws.on("close", () => console.log("Client disconnected"));
});

app.listen(3000, () =>
  console.log("✅ WS test running on ws://localhost:3000/stream/live/test")
);

import { spawn } from "child_process";

export function createMjpegStream(rtspUrl, res) {
  res.writeHead(200, {
    "Content-Type": "multipart/x-mixed-replace; boundary=frame",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
    Connection: "close",
  });

  const ff = spawn("ffmpeg", [
    "-rtsp_transport",
    "udp",
    "-i",
    rtspUrl,
    "-f",
    "image2pipe",
    "-q:v",
    "5",
    "-vf",
    "scale=720:-1",
    "-",
  ]);

  ff.stdout.on("data", (chunk) => {
    res.write(`--frame\r\nContent-Type: image/jpeg\r\n\r\n`);
    res.write(chunk);
    res.write("\r\n");
  });

  ff.stderr.on("data", () => {});

  ff.on("close", () => res.end());
  res.on("close", () => ff.kill("SIGKILL"));
}

import { spawn } from "child_process";

export function createMjpegStream(streamUrl, res) {
  res.writeHead(200, {
    "Content-Type": "multipart/x-mixed-replace; boundary=frame",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
    Connection: "close",
  });

  const isRtsp = streamUrl.startsWith("rtsp://");
  const args = [];

  if (isRtsp) args.push("-rtsp_transport", "udp");

  args.push(
    "-fflags",
    "nobuffer",
    "-flags",
    "low_delay",
    "-analyzeduration",
    "0",
    "-probesize",
    "32",
    "-i",
    streamUrl,
    "-an",
    "-f",
    "image2pipe",
    "-q:v",
    "5",
    "-vf",
    "scale=720:-1",
    "-"
  );

  const ff = spawn("ffmpeg", args, {
    windowsHide: true,
    detached: false,
    stdio: ["ignore", "pipe", "pipe"],
  });

  ff.stdout.on("data", (chunk) => {
    res.write(`--frame\r\nContent-Type: image/jpeg\r\n\r\n`);
    res.write(chunk);
    res.write("\r\n");
  });

  ff.stderr.on("data", (data) => {});

  ff.on("close", () => res.end());
  res.on("close", () => ff.kill("SIGKILL"));
}

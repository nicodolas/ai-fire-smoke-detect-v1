import { spawn } from "child_process";

export function createMjpegStream(streamUrl, res) {
  res.writeHead(200, {
    "Content-Type": "multipart/x-mixed-replace; boundary=frame",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
  });

  const isRtsp = streamUrl.startsWith("rtsp://");
  const isHls = streamUrl.includes(".m3u8");

  const args = ["-nostdin", "-hide_banner", "-loglevel", "error"];

  if (isRtsp) {
    args.push("-rtsp_transport", "udp");
    args.push("-fflags", "nobuffer", "-flags", "low_delay");
  }

  if (isHls) {
    args.push("-timeout", "5000000"); // 5s
  }

  args.push(
    "-i",
    streamUrl,
    "-vf",
    "fps=12,scale=720:-1",
    "-an",
    "-f",
    "image2pipe",
    "-vcodec",
    "mjpeg",
    "-"
  );

  const ff = spawn("ffmpeg", args, {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let buffer = Buffer.alloc(0);

  ff.stdout.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);

    let start = buffer.indexOf(Buffer.from([0xff, 0xd8]));
    let end = buffer.indexOf(Buffer.from([0xff, 0xd9]), start + 2);

    while (start !== -1 && end !== -1) {
      const jpeg = buffer.slice(start, end + 2);
      buffer = buffer.slice(end + 2);

      res.write(`--frame\r\nContent-Type: image/jpeg\r\n\r\n`);
      res.write(jpeg);
      res.write("\r\n");

      start = buffer.indexOf(Buffer.from([0xff, 0xd8]));
      end = buffer.indexOf(Buffer.from([0xff, 0xd9]), start + 2);
    }
  });

  res.on("close", () => ff.kill("SIGKILL"));
}

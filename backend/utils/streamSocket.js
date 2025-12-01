import { spawn } from "child_process";

/**
 * Tạo một MJPEG stream từ một URL (RTSP/HLS) và ghi vào response HTTP.
 * @param {string} streamUrl  URL nguồn (rtsp:// hoặc .m3u8)
 * @param {object} res        Express response object
 */
export function createMjpegStream(streamUrl, res) {
  // ---- Header chuẩn multipart MJPEG ----
  res.writeHead(200, {
    "Content-Type": "multipart/x-mixed-replace; boundary=frame",
    "Cache-Control": "no-cache",
    "Pragma": "no-cache",
  });

  const isRtsp = streamUrl.startsWith("rtsp://");
  const isHls = streamUrl.includes(".m3u8");

  // Các tham số cơ bản cho ffmpeg
  const args = ["-nostdin", "-hide_banner", "-loglevel", "info"];

  // ---- RTSP chỉ hỗ trợ UDP ----
  if (isRtsp) {
    args.push("-rtsp_transport", "udp");
    args.push("-fflags", "nobuffer", "-flags", "low_delay");
  }

  // ---- HLS timeout (nếu có) ----
  if (isHls) {
    args.push("-timeout", "30000000"); // 5 s
    args.push("-rw_timeout", "60000000");
  }

  // ---- Input / output options ----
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

  // Khởi chạy ffmpeg
  const ff = spawn("ffmpeg", args, {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  // Đệm lưu dữ liệu JPEG tạm thời
  let buffer = Buffer.alloc(0);

  // Khi ffmpeg xuất dữ liệu JPEG
  ff.stdout.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);

    // Tìm vị trí bắt đầu (SOI) và kết thúc (EOI) của JPEG
    let start = buffer.indexOf(Buffer.from([0xff, 0xd8]));
    let end = buffer.indexOf(Buffer.from([0xff, 0xd9]), start + 2);

    // Trích xuất và gửi từng khung JPEG
    while (start !== -1 && end !== -1) {
      const jpeg = buffer.slice(start, end + 2);
      buffer = buffer.slice(end + 2);

      // Gửi khung MJPEG cho client
      res.write(`--frame\r\nContent-Type: image/jpeg\r\n\r\n`);
      res.write(jpeg);
      res.write("\r\n");

      start = buffer.indexOf(Buffer.from([0xff, 0xd8]));
      end = buffer.indexOf(Buffer.from([0xff, 0xd9]), start + 2);
    }
  });

  // Khi client đóng kết nối, dừng ffmpeg
  res.on("close", () => ff.kill("SIGKILL"));
}
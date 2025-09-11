import cv2
import requests
import base64
import io
import time

API_URL = "http://localhost:3000/api/detect"
FIELD_NAME = "image"   # tên field khi gửi file multipart
SAMPLE_RATE = 10       # gửi 1 frame mỗi 10 frame
VIDEO_PATH = r"test\video\output.mp4"

def encode_frame_jpeg(frame) -> bytes:
    ret, buf = cv2.imencode('.jpg', frame, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
    if not ret:
        raise RuntimeError("Không encode được frame sang JPEG")
    return buf.tobytes()

def main():
    cap = cv2.VideoCapture(VIDEO_PATH)
    if not cap.isOpened():
        raise RuntimeError(f"Không mở được video {VIDEO_PATH}")

    frame_idx = 0
    sent_count = 0
    start_time = time.time()

    while True:
        ret, frame = cap.read()
        if not ret:
            break
        frame_idx += 1

        if frame_idx % SAMPLE_RATE != 0:
            continue

        jpeg = encode_frame_jpeg(frame)

        try:
            # gửi multipart
            files = {FIELD_NAME: ('frame.jpg', io.BytesIO(jpeg), 'image/jpeg')}
            resp = requests.post(API_URL, files=files, timeout=10)
            resp.raise_for_status()
            data = resp.json()
        except Exception as e:
            print(f"[Frame {frame_idx}] lỗi request: {e}")
            continue

        print(f"[Frame {frame_idx}] Response:", data)
        sent_count += 1

    cap.release()
    elapsed = time.time() - start_time
    print(f"Kết thúc. Gửi {sent_count} frames. Thời gian {elapsed:.1f}s")

if __name__ == "__main__":
    main()

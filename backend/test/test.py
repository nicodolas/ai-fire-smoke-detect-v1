import cv2
import requests
import io
import os
import time
from datetime import datetime

API_URL = "http://localhost:3000/api/detect"
FIELD_NAME = "image"   # tên field khi gửi file multipart
SAMPLE_RATE = 10       # gửi 1 frame mỗi 10 frame
VIDEO_PATH = r"D:\AI-fire-smoke-detect\backend\test\video\output.mp4"
SAVE_DIR = r"backend\test\img\test_video"       # folder lưu frame khi phát hiện khói/lửa

os.makedirs(SAVE_DIR, exist_ok=True)  # tạo folder nếu chưa có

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

        # Hiển thị video
        cv2.imshow("Video Stream", frame)

        # gửi mỗi SAMPLE_RATE frame
        if frame_idx % SAMPLE_RATE != 0:
            if cv2.waitKey(1) & 0xFF == ord("q"):
                break
            continue

        jpeg = encode_frame_jpeg(frame)

        try:
            files = {FIELD_NAME: ("frame.jpg", io.BytesIO(jpeg), "image/jpeg")}
            resp = requests.post(API_URL, files=files, timeout=10)
            resp.raise_for_status()
            data = resp.json()
        except Exception as e:
            print(f"[Frame {frame_idx}] lỗi request: {e}")
            if cv2.waitKey(1) & 0xFF == ord("q"):
                break
            continue

        print(f"[Frame {frame_idx}] Response:", data)
        sent_count += 1

        # Kiểm tra response → nếu detect khói hoặc lửa thì lưu frame
        if "class" in data and data["class"] in ["fire", "smoke"]:
            timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
            save_path = os.path.join(SAVE_DIR, f"{data['class']}_{frame_idx}_{timestamp}.jpg")
            cv2.imwrite(save_path, frame)
            print(f"🔥 Lưu frame phát hiện {data['class']} tại {save_path}")

        # Nhấn Q để thoát
        if cv2.waitKey(1) & 0xFF == ord("q"):
            break

    cap.release()
    cv2.destroyAllWindows()

    elapsed = time.time() - start_time
    print(f"Kết thúc. Gửi {sent_count} frames. Thời gian {elapsed:.1f}s")

if __name__ == "__main__":
    main()

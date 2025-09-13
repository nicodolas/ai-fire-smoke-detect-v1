import cv2
import requests
import io
import time
from datetime import datetime

# --- Cấu hình ---
API_URL = "http://localhost:3000/api/detect"
FIELD_NAME = "image"
SAMPLE_RATE = 10            # gửi 1 frame mỗi 10 frame
CAMERA_ID = "CAM_LAPTOP_01"
CAMERA_NAME = "Laptop Camera"
LOCATION = "Phòng Test"
FIREBASE_TOKEN = "Bearer eyJhbGciOiJSUzI1NiIsImtpZCI6ImUzZWU3ZTAyOGUzODg1YTM0NWNlMDcwNTVmODQ2ODYyMjU1YTcwNDYiLCJ0eXAiOiJKV1QifQ.eyJpc3MiOiJodHRwczovL3NlY3VyZXRva2VuLmdvb2dsZS5jb20vYWktZGV0ZWN0LWZpcmUtc21va2UiLCJhdWQiOiJhaS1kZXRlY3QtZmlyZS1zbW9rZSIsImF1dGhfdGltZSI6MTc1Nzc0NTUyMywidXNlcl9pZCI6IlhzMDZ0V2hOdlRZbktiS3pvWTNXMXpkYUIyRjIiLCJzdWIiOiJYczA2dFdoTnZUWW5LYkt6b1kzVzF6ZGFCMkYyIiwiaWF0IjoxNzU3NzQ1NTIzLCJleHAiOjE3NTc3NDkxMjMsImVtYWlsIjoiYWRtaW5AZ21haWwuY29tIiwiZW1haWxfdmVyaWZpZWQiOmZhbHNlLCJmaXJlYmFzZSI6eyJpZGVudGl0aWVzIjp7ImVtYWlsIjpbImFkbWluQGdtYWlsLmNvbSJdfSwic2lnbl9pbl9wcm92aWRlciI6InBhc3N3b3JkIn19.rzztKunhNn5e_a06uD_Z_U2D0FeOh1S0ZbRENGTnj-dmMXtvPiMzPNcj_H3asn_05sSkuoUfDs6btwgsCpsfOEzLwDGVxDh-u6BJkaV0P6he_dhM0ctw-xSz9gnwpYGfAz5oju9uKdidu5MIdCPucIbRaop3mcFz_xfmBIzbBhU8BL0JKu8x3pIzHCX2OpSsIMf4ujP_rQNtcnUR-R3Jtz3Ct-x0tDYGhuFwqFhuYq_UIMlcAqd2EKHNMdpy7UCFYNti1VpNzF3vWEJErRu7Ohy-KfuLStmvQHXvnxrj_N8htpAxKseoU_PV00RECQ72XJUUWtSoBjZlYcBQc_J76A"  # nếu backend verify token
SAVE_DIR = r"backend\test\img\test_webcam"

import os
os.makedirs(SAVE_DIR, exist_ok=True)

def encode_frame_jpeg(frame) -> bytes:
    ret, buf = cv2.imencode('.jpg', frame, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
    if not ret:
        raise RuntimeError("Không encode được frame sang JPEG")
    return buf.tobytes()

def main():
    cap = cv2.VideoCapture(0)  # mở webcam laptop
    if not cap.isOpened():
        raise RuntimeError("Không mở được webcam laptop")

    frame_idx = 0
    sent_count = 0
    start_time = time.time()

    while True:
        ret, frame = cap.read()
        if not ret:
            break
        frame_idx += 1

        # Hiển thị video trực tiếp
        cv2.imshow("Webcam Stream", frame)

        # Gửi mỗi SAMPLE_RATE frame
        if frame_idx % SAMPLE_RATE != 0:
            if cv2.waitKey(1) & 0xFF == ord("q"):
                break
            continue

        jpeg = encode_frame_jpeg(frame)
        files = {FIELD_NAME: ("frame.jpg", io.BytesIO(jpeg), "image/jpeg")}
        data = {
            "cameraId": CAMERA_ID,
            "cameraName": CAMERA_NAME,
            "location": LOCATION
        }
        headers = {"Authorization": FIREBASE_TOKEN}

        try:
            resp = requests.post(API_URL, files=files, data=data, headers=headers, timeout=10)
            resp.raise_for_status()
            result = resp.json()
        except Exception as e:
            print(f"[Frame {frame_idx}] Lỗi request: {e}")
            if cv2.waitKey(1) & 0xFF == ord("q"):
                break
            continue

        print(f"[Frame {frame_idx}] Response:", result)
        sent_count += 1

        # Nếu detect khói/lửa, lưu ảnh vào thư mục
        if result.get("fire_detected") and result.get("class") in ["fire", "smoke"]:
            timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
            save_path = os.path.join(SAVE_DIR, f"{result['class']}_{frame_idx}_{timestamp}.jpg")
            cv2.imwrite(save_path, frame)
            print(f"🔥 Lưu frame phát hiện {result['class']} tại {save_path}")

        # Nhấn Q để thoát
        if cv2.waitKey(1) & 0xFF == ord("q"):
            break

    cap.release()
    cv2.destroyAllWindows()
    elapsed = time.time() - start_time
    print(f"Kết thúc. Gửi {sent_count} frames. Thời gian {elapsed:.1f}s")

if __name__ == "__main__":
    main()

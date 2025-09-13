import cv2
import requests
import io
import time

API_URL = "http://localhost:3000/api/detect"
FIELD_NAME = "image"
SAMPLE_RATE = 10       # gửi 1 frame mỗi 10 frame
VIDEO_PATH = r"D:\AI-fire-smoke-detect\backend\test\video\output.mp4"
CAMERA_ID = "CAM_01"
CAMERA_NAME = "Camera 01"
LOCATION = "Xưởng 1"
FIREBASE_TOKEN = "eyJhbGciOiJSUzI1NiIsImtpZCI6IjUwMDZlMjc5MTVhMTcwYWIyNmIxZWUzYjgxZDExNjU0MmYxMjRmMjAiLCJ0eXAiOiJKV1QifQ.eyJpc3MiOiJodHRwczovL3NlY3VyZXRva2VuLmdvb2dsZS5jb20vYWktZGV0ZWN0LWZpcmUtc21va2UiLCJhdWQiOiJhaS1kZXRlY3QtZmlyZS1zbW9rZSIsImF1dGhfdGltZSI6MTc1Nzc0NDM5MiwidXNlcl9pZCI6IlhzMDZ0V2hOdlRZbktiS3pvWTNXMXpkYUIyRjIiLCJzdWIiOiJYczA2dFdoTnZUWW5LYkt6b1kzVzF6ZGFCMkYyIiwiaWF0IjoxNzU3NzQ0MzkyLCJleHAiOjE3NTc3NDc5OTIsImVtYWlsIjoiYWRtaW5AZ21haWwuY29tIiwiZW1haWxfdmVyaWZpZWQiOmZhbHNlLCJmaXJlYmFzZSI6eyJpZGVudGl0aWVzIjp7ImVtYWlsIjpbImFkbWluQGdtYWlsLmNvbSJdfSwic2lnbl9pbl9wcm92aWRlciI6InBhc3N3b3JkIn19.M6Cm9_HmSVEQ16TwbOW5X_EplYFfaM5R6sDIHyK0lJUvs3exTcH2pHU2I-5u_wR8R38pft-a59sR7zb1Pqq8UECRKaXupxn3ia-eNapS6cWdE-PRMsnjI6NXCPwnSusG8yGLp7rc9bRNRvCJ6Q4rhe8dINLOETZFujPkGezL_yE1grN_0Oe0FvnNV9ZaiaS30JmTRSsrswJuEBi4S1lMOh6vdy9wqLiHRD6fs4B3dkt0dIc71sKbS77-CLlxU6zBSWcDju8cPILumzStgJRGlLiBG8utB0Xrrx6lgmOsLZCld_ozU6rTkgjq_scVAOVoNvo252IdX8LbhHIxII_GTQ"
ALERT_EXTRA_FRAME_COUNT = 5   # gửi thêm 5 frame khi phát hiện
ALERT_FRAME_INTERVAL = 5      # khoảng cách giữa các frame (giây)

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
    send_extra_frames = 0
    last_extra_frame_time = 0

    while True:
        ret, frame = cap.read()
        if not ret:
            break
        frame_idx += 1

        cv2.imshow("Video Stream", frame)

        # Kiểm tra có cần gửi frame bình thường
        send_normal_frame = frame_idx % SAMPLE_RATE == 0

        # Kiểm tra có cần gửi thêm frame alert
        now = time.time()
        if send_extra_frames > 0 and now - last_extra_frame_time >= ALERT_FRAME_INTERVAL:
            send_normal_frame = True
            last_extra_frame_time = now
            send_extra_frames -= 1

        if not send_normal_frame:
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
        headers = {"Authorization": f"Bearer {FIREBASE_TOKEN}"}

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

        # Nếu phát hiện fire/smoke, bật cơ chế gửi 5 frame tiếp theo
        if result.get("fire_detected") and result.get("class") in ["fire", "smoke"]:
            send_extra_frames = ALERT_EXTRA_FRAME_COUNT
            last_extra_frame_time = time.time()

        if cv2.waitKey(1) & 0xFF == ord("q"):
            break

    cap.release()
    cv2.destroyAllWindows()
    elapsed = time.time() - start_time
    print(f"Kết thúc. Gửi {sent_count} frames. Thời gian {elapsed:.1f}s")

if __name__ == "__main__":
    main()

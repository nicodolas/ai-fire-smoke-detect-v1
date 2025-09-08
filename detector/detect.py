import os
import cv2
import warnings
import logging
import numpy as np
from ultralytics import YOLO
from fastapi import FastAPI, UploadFile, File
import uvicorn

# Vô hiệu hóa cảnh báo và log
warnings.filterwarnings("ignore")
logging.getLogger().setLevel(logging.CRITICAL)

# Load model 1 lần
model_path = os.path.join(os.path.dirname(__file__), "fireandsmoke.pt")
model = YOLO(model_path)

app = FastAPI()

def run_inference(img_bytes: bytes):
    nparr = np.frombuffer(img_bytes, np.uint8)
    img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    if img is None:
        return {"fire_detected": False, "class": "none", "confidence": None, "error": "Unable to decode image"}

    results = model.predict(source=img, save=False, imgsz=(640, 384), conf=0.25, verbose=False)
    boxes = results[0].boxes
    names = results[0].names

    if boxes and len(boxes.cls) > 0:
        best_idx = int(boxes.conf.argmax())
        cls = int(boxes.cls[best_idx])
        label = names[cls]
        confidence = float(boxes.conf[best_idx])
        return {"fire_detected": True, "class": label, "confidence": round(confidence, 4)}
    else:
        return {"fire_detected": False, "class": "none", "confidence": None}

@app.post("/detect")
async def detect(image: UploadFile = File(...)):
    img_bytes = await image.read()
    return run_inference(img_bytes)

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
#uvicorn detect:app --reload --host 0.0.0.0 --port 8000
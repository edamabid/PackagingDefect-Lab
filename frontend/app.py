"""Streamlit live demo. Run:  streamlit run frontend/app.py   (FastAPI must be running)."""
import os
import threading
import time

import av
import cv2
import requests
import streamlit as st
from streamlit_webrtc import WebRtcMode, webrtc_streamer

API_URL = os.getenv("API_URL", "http://localhost:8000")
COLORS = {False: (0, 200, 0), True: (0, 0, 255)}  # BGR: green = good, red = defect
ICONS = {"good": "✅ GOOD"}  # other classes are shown as "❌ <CLASS>"

st.set_page_config(page_title="PackagingDefect Lab", page_icon="💊", layout="wide")
st.title("💊 PackagingDefect Lab — Blister defect detection")

try:
    info = requests.get(f"{API_URL}/health", timeout=3).json()
    st.caption(f"API OK · device: {info['device']} · classes: {', '.join(info['classes'])} · "
               f"test Macro-F1: {info.get('test_macro_f1') or 'n/a'}")
except Exception:
    st.error(f"Cannot reach the API at {API_URL}. Start it with: uvicorn api.main:app --port 8000")
    st.stop()


def call_api(jpg_bytes: bytes) -> dict:
    r = requests.post(f"{API_URL}/predict", files={"file": ("frame.jpg", jpg_bytes, "image/jpeg")}, timeout=5)
    r.raise_for_status()
    return r.json()


def show_result(res: dict):
    label = res["label"]
    text = f"{ICONS.get(label, '❌ ' + label.upper())}  ({res['confidence']:.1%})"
    (st.error if res["is_defect"] else st.success)(text)
    st.bar_chart(res["probabilities"])


mode = st.sidebar.radio("Mode", ["Live webcam", "Upload image"])
interval = st.sidebar.slider("Min. delay between API calls (ms)", 0, 1000, 100, 50)

if mode == "Live webcam":

    class Processor:
        def __init__(self):
            self.lock = threading.Lock()
            self.result, self.last, self.fps = None, 0.0, 0.0

        def recv(self, frame: av.VideoFrame) -> av.VideoFrame:
            img = frame.to_ndarray(format="bgr24")
            now = time.time()
            if now - self.last >= interval / 1000:
                ok, buf = cv2.imencode(".jpg", img)
                if ok:
                    try:
                        res = call_api(buf.tobytes())
                        with self.lock:
                            self.fps = 1.0 / max(time.time() - self.last, 1e-6) if self.last else 0.0
                            self.result, self.last = res, now
                    except Exception:
                        pass
            with self.lock:
                res, fps = self.result, self.fps
            if res:
                color = COLORS[res["is_defect"]]
                cv2.rectangle(img, (0, 0), (img.shape[1] - 1, img.shape[0] - 1), color, 8)
                cv2.putText(img, f"{res['label'].upper()} {res['confidence']:.0%}", (20, 50),
                            cv2.FONT_HERSHEY_SIMPLEX, 1.4, color, 3)
                cv2.putText(img, f"{fps:.1f} req/s | {res['inference_ms']} ms", (20, img.shape[0] - 20),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
            return av.VideoFrame.from_ndarray(img, format="bgr24")

    st.write("Point the webcam at a blister cavity. The frame border turns **green** (good) or **red** (defect).")
    webrtc_streamer(key="live", mode=WebRtcMode.SENDRECV, video_processor_factory=Processor,
                    media_stream_constraints={"video": True, "audio": False}, async_processing=True)
else:
    up = st.file_uploader("Blister / cavity image", type=["jpg", "jpeg", "png"])
    if up:
        col1, col2 = st.columns(2)
        col1.image(up, use_container_width=True)
        with col2:
            show_result(call_api(up.getvalue()))

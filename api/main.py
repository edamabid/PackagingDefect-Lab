"""FastAPI server. Run from the project root:  uvicorn api.main:app --host 0.0.0.0 --port 8000"""
import io
import os
import time
import uuid
import zipfile
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from PIL import Image, ImageOps, UnidentifiedImageError

from api.predict import DEVICE, load_model

state = {}

# Examples recorded from the web app (live camera frames, or photos the model got wrong), with the right answer.
# Zipped by GET /collect/zip, they are added to the training data in the Colab notebook (section 2b).
COLLECT_DIR = Path(os.getenv("COLLECT_DIR", Path(__file__).resolve().parent.parent / "collected"))
LABELS = ("good", "defective")
MAX_BYTES = 20 * 1024 * 1024
MAX_SIDE = 1024  # training uses 320 px: no need to keep full-size photos


@asynccontextmanager
async def lifespan(app: FastAPI):
    # the YOLO detector when models/detector.pt exists, the EfficientNet-B0 classifier otherwise (api/predict.py)
    state["model"] = load_model()
    print(f"Model: {state['model'].arch} ({state['model'].kind})")
    yield


app = FastAPI(title="PackagingDefect Lab API", lifespan=lifespan)

# the Next.js web app (web/) calls this API from the browser
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(","),
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.get("/health")
def health():
    model = state["model"]
    return {"status": "ok", "device": str(DEVICE), "kind": model.kind, "model": model.arch, "classes": model.classes, **model.meta}


@app.post("/predict")
async def predict(file: UploadFile = File(...)):
    data = await file.read()
    t = time.perf_counter()
    try:
        result = state["model"].predict_bytes(data)
    except UnidentifiedImageError:
        raise HTTPException(status_code=400, detail="File is not a valid image")
    result["inference_ms"] = round((time.perf_counter() - t) * 1000, 2)
    return result


def collected(label: str) -> list[Path]:
    return sorted((COLLECT_DIR / label).glob("*.jpg"))


def collect_counts() -> dict:
    return {label: len(collected(label)) for label in LABELS}


@app.get("/collect")
def collect_stats():
    return collect_counts()


@app.post("/collect")
async def collect(label: str = Form(...), file: UploadFile = File(...)):
    if label not in LABELS:
        raise HTTPException(status_code=400, detail="label must be 'good' or 'defective'")
    data = await file.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="Image too large (20 MB max)")
    try:
        image = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
    except (UnidentifiedImageError, OSError):
        raise HTTPException(status_code=400, detail="File is not a valid image")
    image.thumbnail((MAX_SIDE, MAX_SIDE))
    folder = COLLECT_DIR / label
    folder.mkdir(parents=True, exist_ok=True)
    image.save(folder / f"{time.strftime('%Y%m%d-%H%M%S')}-{uuid.uuid4().hex[:6]}.jpg", quality=92)
    return collect_counts()


@app.post("/collect/undo")
def collect_undo():
    """Removes the most recently recorded example (a wrong click)."""
    files = [f for label in LABELS for f in collected(label)]
    if files:
        max(files, key=lambda f: f.stat().st_mtime).unlink()
    return collect_counts()


@app.get("/collect/zip")
def collect_zip():
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_STORED) as archive:  # JPEGs do not compress further
        for label in LABELS:
            for f in collected(label):
                archive.write(f, f"{label}/{f.name}")
    buffer.seek(0)
    return StreamingResponse(
        buffer,
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="mes_exemples.zip"'},
    )

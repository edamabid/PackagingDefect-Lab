"""Model loading and inference for PackagingDefect Lab.

Two kinds of model can answer /predict:
- DefectClassifier: EfficientNet-B0 trained on whole photos labelled good / defective (notebook/training.ipynb);
- DefectDetector: a YOLO detector trained on the defect boxes (notebook/train_yolo.ipynb). It also says where the
  defects are.
load_model() uses the detector when models/detector.pt exists, the classifier otherwise. MODEL_KIND=classifier or
MODEL_KIND=detector forces one of them.
"""
import io
import json
import os
from pathlib import Path

import torch
import torch.nn as nn
from PIL import Image, ImageOps
from torchvision import transforms
from torchvision.models import efficientnet_b0

MODELS_DIR = Path(__file__).resolve().parent.parent / "models"
MODEL_PATH = Path(os.getenv("MODEL_PATH", MODELS_DIR / "model_finetuned.pth"))
DETECTOR_PATH = Path(os.getenv("DETECTOR_PATH", MODELS_DIR / "detector.pt"))
MODEL_KIND = os.getenv("MODEL_KIND", "auto").lower()  # auto | classifier | detector
DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")
# Any class not in this set is treated as a defect. The current model's classes are "defective" and "good";
# the old 5-class model had only defect types, so all its predictions counted as defects.
OK_CLASSES = {"good", "ok", "normal"}


def open_image(data: bytes) -> Image.Image:
    # Phone photos are often stored sideways with an EXIF rotation tag. Turn them upright, as the browser shows them
    # (the Roboflow training images are already upright).
    return ImageOps.exif_transpose(Image.open(io.BytesIO(data)))


class DefectClassifier:
    kind = "classifier"
    arch = "EfficientNet-B0"

    def __init__(self, path: Path = MODEL_PATH):
        ckpt = torch.load(path, map_location="cpu", weights_only=False)
        self.classes = ckpt["classes"]
        model = efficientnet_b0(weights=None)
        model.classifier = nn.Sequential(nn.Dropout(0.2), nn.Linear(model.classifier[1].in_features, len(self.classes)))
        model.load_state_dict(ckpt["state_dict"])
        self.model = model.to(DEVICE).eval()
        size = ckpt.get("img_size", 224)
        self.tf = transforms.Compose([
            transforms.Resize((size, size)),
            transforms.ToTensor(),
            transforms.Normalize(ckpt.get("mean", [0.485, 0.456, 0.406]), ckpt.get("std", [0.229, 0.224, 0.225])),
        ])
        self.meta = {k: ckpt.get(k) for k in ("dataset", "test_macro_f1", "baseline_macro_f1", "project_type")}

    @torch.inference_mode()
    def predict(self, image: Image.Image) -> dict:
        x = self.tf(image.convert("RGB")).unsqueeze(0).to(DEVICE)
        probs = torch.softmax(self.model(x), dim=1)[0].cpu()
        idx = int(probs.argmax())
        label = self.classes[idx]
        return {
            "label": label,
            "confidence": round(float(probs[idx]), 4),
            "is_defect": label.lower() not in OK_CLASSES,
            "probabilities": {c: round(float(p), 4) for c, p in zip(self.classes, probs)},
            "model": self.arch,
        }

    def predict_bytes(self, data: bytes) -> dict:
        return self.predict(open_image(data))


class DefectDetector:
    """A pack is defective when at least one defect box scores at least `threshold`, the threshold chosen on the
    validation photos in the notebook and stored in detector.json beside the weights."""

    kind = "detector"

    def __init__(self, path: Path = DETECTOR_PATH):
        os.environ.setdefault("YOLO_OFFLINE", "1")  # no update checks or usage statistics from the API
        # Ultralytics settings in the project, not in the user's global settings file: other projects on the same
        # machine may use another Ultralytics version, which resets a file written in a newer format.
        os.environ.setdefault("YOLO_CONFIG_DIR", str(MODELS_DIR.parent / ".ultralytics"))
        from ultralytics import YOLO  # only needed for the detector: pip install -r requirements-detector.txt

        self.model = YOLO(str(path))
        meta_file = path.with_suffix(".json")
        meta = json.loads(meta_file.read_text(encoding="utf-8")) if meta_file.exists() else {}
        self.threshold = min(max(float(meta.get("threshold", 0.25)), 1e-3), 0.999)
        self.imgsz = int(meta.get("imgsz", 640))
        self.names = {int(k): str(v) for k, v in self.model.names.items()}
        self.defect_ids = {k for k, v in self.names.items() if v.lower() not in OK_CLASSES}
        self.arch = meta.get("model", "YOLO")
        self.classes = ["defective", "good"]  # what /predict answers, as for the classifier
        self.meta = {
            "dataset": meta.get("dataset"),
            "test_macro_f1": meta.get("test_macro_f1"),
            "threshold": self.threshold,
            "defect_classes": [self.names[k] for k in sorted(self.defect_ids)],
        }

    def _rescaled(self, score: float) -> float:
        """The strongest box score, mapped so that the threshold sits at 0.5 like the classifier's decision."""
        t = self.threshold
        return 0.5 * score / t if score < t else 0.5 + 0.5 * (score - t) / (1 - t)

    @torch.inference_mode()
    def predict(self, image: Image.Image) -> dict:
        result = self.model.predict(image.convert("RGB"), imgsz=self.imgsz, conf=min(0.05, self.threshold), verbose=False)[0]
        score, boxes = 0.0, []
        for xyxy, conf, cls in zip(result.boxes.xyxyn.tolist(), result.boxes.conf.tolist(), result.boxes.cls.tolist()):
            if int(cls) not in self.defect_ids:
                continue
            score = max(score, conf)
            if conf >= self.threshold:
                boxes.append({"label": self.names[int(cls)], "confidence": round(conf, 4), "box": [round(v, 4) for v in xyxy]})
        p = self._rescaled(score)
        defective = score >= self.threshold
        return {
            "label": "defective" if defective else "good",
            "confidence": round(p if defective else 1 - p, 4),
            "is_defect": defective,
            "probabilities": {"defective": round(p, 4), "good": round(1 - p, 4)},
            "defect_score": round(score, 4),
            "boxes": sorted(boxes, key=lambda b: -b["confidence"]),
            "model": self.arch,
        }

    def predict_bytes(self, data: bytes) -> dict:
        return self.predict(open_image(data))


def load_model():
    if MODEL_KIND == "classifier" or (MODEL_KIND == "auto" and not DETECTOR_PATH.exists()):
        return DefectClassifier()
    try:
        return DefectDetector()
    except ImportError:
        if MODEL_KIND == "detector":
            raise
        print(f"WARNING: {DETECTOR_PATH.name} found but ultralytics is not installed "
              "(pip install -r requirements-detector.txt): using the classifier.")
        return DefectClassifier()

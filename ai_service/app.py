"""
Gauseva Cattle Disease Screening Inference Service (FastAPI + PyTorch)
Exposes /health, /model-info, and /predict endpoints compatible with
server/src/services/aiDiseaseService.js.
"""

import base64
import io
import json
import urllib.request
from pathlib import Path
from typing import Optional

import joblib
import numpy as np
import pandas as pd
import torch
import torch.nn as nn
from fastapi import FastAPI, HTTPException
from PIL import Image
from pydantic import BaseModel

ROOT_DIR = Path(__file__).resolve().parents[1]
MODEL_PATH = ROOT_DIR / "ai_service" / "models" / "cattle_disease_model.pth"
TABULAR_MODEL_PATH = ROOT_DIR / "ai_service" / "models" / "cattle_health_tabular_model.joblib"
LABEL_MAP_PATH = ROOT_DIR / "dataset" / "metadata" / "label_mapping.json"
MANIFEST_PATH = ROOT_DIR / "dataset" / "metadata" / "dataset_manifest.json"
TABULAR_EVAL_PATH = ROOT_DIR / "dataset" / "metadata" / "tabular_evaluation_report.json"

IMAGE_SIZE = 224
IMAGENET_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
IMAGENET_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)
CONFIDENCE_THRESHOLD = 0.60
DEFAULT_TABULAR_CONFIDENCE_THRESHOLD = 0.30
AMBIGUITY_MARGIN = 0.08


class CattleDiseaseCNN(nn.Module):
    def __init__(self, num_classes: int):
        super().__init__()
        self.features = nn.Sequential(
            nn.Conv2d(3, 32, kernel_size=3, padding=1),
            nn.BatchNorm2d(32),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),
            nn.Conv2d(32, 64, kernel_size=3, padding=1),
            nn.BatchNorm2d(64),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),
            nn.Conv2d(64, 128, kernel_size=3, padding=1),
            nn.BatchNorm2d(128),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),
            nn.Conv2d(128, 256, kernel_size=3, padding=1),
            nn.BatchNorm2d(256),
            nn.ReLU(inplace=True),
            nn.AdaptiveAvgPool2d((1, 1)),
        )
        self.classifier = nn.Sequential(
            nn.Flatten(),
            nn.Dropout(0.3),
            nn.Linear(256, num_classes),
        )

    def forward(self, x):
        return self.classifier(self.features(x))


class PredictRequest(BaseModel):
    imageUrl: str
    animalType: str = "cow"
    animalIdTag: str = "Cattle Tag"
    symptoms: str = ""


class TabularPredictRequest(BaseModel):
    cattle_type: Optional[str] = "Cattle"
    age_months: Optional[float] = None
    body_temperature_c: Optional[float] = None
    appetite: Optional[str] = "Unknown"
    milk_production: Optional[str] = "Unknown"
    rumination: Optional[str] = "Unknown"
    fever: Optional[str] = "Unknown"
    skin_lesions: Optional[str] = "Unknown"
    udder_swelling: Optional[str] = "Unknown"
    abnormal_milk: Optional[str] = "Unknown"
    lameness: Optional[str] = "Unknown"
    mouth_lesions: Optional[str] = "Unknown"
    salivation: Optional[str] = "Unknown"
    nasal_discharge: Optional[str] = "Unknown"
    diarrhea: Optional[str] = "Unknown"
    respiratory_distress: Optional[str] = "Unknown"
    abdominal_pain: Optional[str] = "Unknown"
    lethargy_weakness: Optional[str] = "Unknown"


app = FastAPI(title="Gauseva Cattle Disease AI Service", version="1.1.0")

_model = None
_classes = []
_model_version = "untrained"

_tabular_bundle = None


def load_model():
    global _model, _classes, _model_version, _tabular_bundle
    if MODEL_PATH.exists():
        try:
            ckpt = torch.load(MODEL_PATH, map_location="cpu", weights_only=True)
            _classes = ckpt["classes"]
            _model_version = ckpt.get("model_version", "gauseva-cattle-v1.0")
            m = CattleDiseaseCNN(num_classes=len(_classes))
            m.load_state_dict(ckpt["model_state_dict"])
            m.eval()
            _model = m
        except Exception:
            _model = None
    if TABULAR_MODEL_PATH.exists():
        try:
            _tabular_bundle = joblib.load(TABULAR_MODEL_PATH)
        except Exception:
            _tabular_bundle = None


load_model()


def decode_image(image_url: str) -> Image.Image:
    if image_url.startswith("data:image/"):
        _, b64_data = image_url.split(",", 1)
        raw = base64.b64decode(b64_data)
        return Image.open(io.BytesIO(raw)).convert("RGB")
    if image_url.startswith("http://") or image_url.startswith("https://"):
        req = urllib.request.Request(image_url, headers={"User-Agent": "Gauseva-AI-Service/1.0"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            return Image.open(io.BytesIO(resp.read())).convert("RGB")
    raise ValueError("Unsupported imageUrl format for AI inference.")


@app.get("/health")
def health():
    return {
        "status": "ok",
        "modelLoaded": _model is not None,
        "modelVersion": _model_version,
        "classes": _classes,
        "tabularModelLoaded": _tabular_bundle is not None,
        "tabularModelVersion": _tabular_bundle.get("model_version") if _tabular_bundle else None,
        "tabularClasses": _tabular_bundle.get("classes", []) if _tabular_bundle else [],
    }


@app.get("/model-info")
def model_info():
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8")) if MANIFEST_PATH.exists() else {}
    tabular_eval = json.loads(TABULAR_EVAL_PATH.read_text(encoding="utf-8")) if TABULAR_EVAL_PATH.exists() else None
    return {
        "modelLoaded": _model is not None,
        "modelVersion": _model_version,
        "classes": _classes,
        "tabularModelLoaded": _tabular_bundle is not None,
        "tabularModelVersion": _tabular_bundle.get("model_version") if _tabular_bundle else None,
        "tabularEvaluation": tabular_eval,
        "manifest": manifest,
    }


@app.post("/predict")
def predict(req: PredictRequest):
    if _model is None:
        raise HTTPException(
            status_code=503,
            detail="Trained PyTorch checkpoint not found. Download dataset and run dataset/scripts/train_model.py first.",
        )

    try:
        img = decode_image(req.imageUrl)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image input: {exc}")

    resized = img.resize((IMAGE_SIZE, IMAGE_SIZE), Image.BILINEAR)
    arr = np.asarray(resized, dtype=np.float32) / 255.0
    arr = (arr - IMAGENET_MEAN) / IMAGENET_STD
    tensor = torch.from_numpy(arr.transpose(2, 0, 1)).unsqueeze(0)

    with torch.no_grad():
        logits = _model(tensor)
        probs = torch.softmax(logits, dim=1).squeeze(0).numpy()

    top_idx = int(np.argmax(probs))
    top_prob = float(probs[top_idx])
    top_class = _classes[top_idx]

    label_map = json.loads(LABEL_MAP_PATH.read_text(encoding="utf-8")) if LABEL_MAP_PATH.exists() else {}
    meta = label_map.get(top_class, {})

    if top_prob < CONFIDENCE_THRESHOLD:
        return {
            "condition": "Inconclusive — Veterinary Examination Recommended",
            "confidence": round(top_prob * 100),
            "symptoms": req.symptoms or "Visual indicators are below automated confidence threshold.",
            "recommendations": "Automated image screening is inconclusive. Please consult a licensed veterinarian for a physical clinical examination.",
            "veterinarianRecommended": True,
            "isInconclusive": True,
            "modelVersion": _model_version,
            "datasetVersion": "1.0.0",
            "inferenceSource": "pytorch_model",
        }

    return {
        "condition": meta.get("displayName", top_class),
        "confidence": round(top_prob * 100),
        "symptoms": meta.get("visualIndicators", req.symptoms),
        "recommendations": meta.get(
            "recommendations",
            "Preliminary screening completed. Please consult a licensed veterinarian for confirmation.",
        ),
        "veterinarianRecommended": bool(meta.get("veterinarianRecommended", True)),
        "isInconclusive": False,
        "modelVersion": _model_version,
        "datasetVersion": "1.0.0",
        "inferenceSource": "pytorch_model",
    }


def _format_disease_label(raw_label: str) -> str:
    return raw_label.replace("_", " ").title()


@app.post("/predict-tabular")
def predict_tabular(req: TabularPredictRequest):
    if _tabular_bundle is None:
        raise HTTPException(
            status_code=503,
            detail="Tabular model not available or failed to load. Run dataset/scripts/train_tabular_model.py first.",
        )

    payload = req.model_dump()
    features = _tabular_bundle["features"]
    symptom_cols = _tabular_bundle.get("symptom_cols", [k for k in features if k != "cattle_type"])
    pipeline = _tabular_bundle["pipeline"]
    threshold = float(_tabular_bundle.get("confidence_threshold", DEFAULT_TABULAR_CONFIDENCE_THRESHOLD))
    conflict_map = _tabular_bundle.get("conflict_map", {})
    model_version = _tabular_bundle.get("model_version", "gauseva-tabular-logreg-v2.0")
    dataset_version = _tabular_bundle.get("dataset_version", "1.0.0")

    # Check if at least one clinical symptom was reported as abnormal/present
    provided_values = [str(payload.get(k, "Unknown")).strip() for k in symptom_cols]
    if all(v in {"Unknown", "", "None"} for v in provided_values):
        return {
            "condition": "Inconclusive — Veterinary Examination Recommended",
            "confidence": 0,
            "symptoms": "No clinical symptoms provided.",
            "recommendations": "Insufficient symptom observations for automated screening. Please consult a licensed veterinarian.",
            "veterinarianRecommended": True,
            "isInconclusive": True,
            "isAmbiguous": False,
            "overlappingConditions": [],
            "calibrationEstablished": False,
            "modelVersion": model_version,
            "datasetVersion": dataset_version,
            "inferenceSource": "tabular_csv_model",
        }

    row_df = pd.DataFrame([{k: payload.get(k, "Unknown") or "Unknown" for k in features}])
    probs = pipeline.predict_proba(row_df)[0]
    classes = list(pipeline.classes_)
    sorted_indices = np.argsort(probs)[::-1]
    top_idx = int(sorted_indices[0])
    second_idx = int(sorted_indices[1]) if len(sorted_indices) > 1 else top_idx
    top_prob = float(probs[top_idx])
    second_prob = float(probs[second_idx])
    top_class = str(classes[top_idx])

    observed_summary = ", ".join(
        f"{k.replace('_', ' ')}: {payload.get(k)}"
        for k in symptom_cols
        if payload.get(k) not in {None, "", "Unknown", "Normal", "Absent"}
    )
    if req.body_temperature_c is not None:
        observed_summary = f"Body temp: {req.body_temperature_c}°C" + (f", {observed_summary}" if observed_summary else "")

    # Check if exact symptom vector matches a known conflicting profile in the CSV
    sig = "|".join(str(payload.get(k, "Unknown") or "Unknown") for k in symptom_cols)
    conflict_entry = conflict_map.get(sig)
    is_close_margin = len(sorted_indices) > 1 and (top_prob - second_prob) < AMBIGUITY_MARGIN
    is_ambiguous = bool(conflict_entry) or is_close_margin

    overlapping_conditions = []
    if conflict_entry:
        overlapping_conditions = [_format_disease_label(k) for k in conflict_entry.keys()]
    elif is_close_margin:
        overlapping_conditions = [
            _format_disease_label(str(classes[int(i)]))
            for i in sorted_indices[:3]
            if float(probs[int(i)]) >= max(0.15, top_prob - AMBIGUITY_MARGIN)
        ]

    if top_prob < threshold or not observed_summary:
        return {
            "condition": "Inconclusive — Veterinary Examination Recommended",
            "confidence": round(top_prob * 100),
            "symptoms": observed_summary or "Mild or non-specific observations.",
            "recommendations": (
                "Symptom pattern is insufficient or overlaps across multiple conditions in the CSV dataset. "
                "Please consult a licensed veterinarian for clinical examination."
            ),
            "veterinarianRecommended": True,
            "isInconclusive": True,
            "isAmbiguous": is_ambiguous,
            "overlappingConditions": overlapping_conditions,
            "calibrationEstablished": False,
            "modelVersion": model_version,
            "datasetVersion": dataset_version,
            "inferenceSource": "tabular_csv_model",
        }

    if is_ambiguous and overlapping_conditions:
        rec_text = (
            f"Observed symptoms overlap across multiple conditions in the dataset ({', '.join(overlapping_conditions)}). "
            "This is a preliminary AI screening result, not a veterinary diagnosis. Please consult a licensed veterinarian."
        )
    else:
        rec_text = (
            "Preliminary symptom-based screening completed using local CSV dataset model. "
            "This is not a confirmed diagnosis; please consult a licensed veterinarian for physical examination."
        )

    return {
        "condition": f"Possible {_format_disease_label(top_class)} (Preliminary Symptom Screening)",
        "rawLabel": top_class,
        "confidence": round(top_prob * 100),
        "symptoms": observed_summary,
        "recommendations": rec_text,
        "veterinarianRecommended": True,
        "isInconclusive": False,
        "isAmbiguous": is_ambiguous,
        "overlappingConditions": overlapping_conditions,
        "calibrationEstablished": False,
        "modelVersion": model_version,
        "datasetVersion": dataset_version,
        "inferenceSource": "tabular_csv_model",
    }

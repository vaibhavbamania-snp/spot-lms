"""
Optional Detoxify ML Moderation Microservice
Wraps Unitary AI's Detoxify neural classifier behind an isolated FastAPI HTTP endpoint
so the Node.js backend stays fast, non-blocking, and resilient even when PyTorch is offline.
"""

from fastapi import FastAPI
from pydantic import BaseModel
from typing import Dict, List
import os

app = FastAPI(title="SPOT Detoxify Moderation Service", version="1.0.0")

THRESHOLDS: Dict[str, float] = {
    "toxicity": 0.60,
    "severe_toxicity": 0.40,
    "obscene": 0.60,
    "threat": 0.50,
    "insult": 0.60,
    "identity_attack": 0.50,
}

MODEL_NAME = os.getenv("DETOXIFY_MODEL", "original")
_model = None

try:
    from detoxify import Detoxify
    _model = Detoxify(MODEL_NAME)
except Exception as exc:
    print(f"[DetoxifyService] Could not initialize model: {exc}")


class ModerateRequest(BaseModel):
    text: str


@app.get("/health")
def health():
    return {"status": "ok", "model_loaded": _model is not None, "model": MODEL_NAME}


@app.post("/moderate")
def moderate(payload: ModerateRequest):
    text = payload.text.strip()
    if not text or _model is None:
        return {"is_abusive": False, "detected_categories": [], "scores": {}}

    raw = _model.predict(text)
    scores: Dict[str, float] = {}
    detected: List[str] = []
    is_abusive = False

    for category, threshold in THRESHOLDS.items():
        val = raw.get(category, 0.0)
        score = float(val.item()) if hasattr(val, "item") else float(val)
        scores[category] = round(score, 4)
        if score >= threshold:
            is_abusive = True
            detected.append(f"{category.replace('_', ' ').capitalize()} ({round(score * 100)}%)")

    return {"is_abusive": is_abusive, "detected_categories": detected, "scores": scores}

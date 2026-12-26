#!/usr/bin/env python3
"""Small GPU inference HTTP service for the Medistory prescription model.

Accepts a prescription image upload and returns the same medications JSON that
``inference/predict.py`` produces, using the production step457 adapter and
optional Formulary Matcher v2.

This process needs a CUDA GPU (for example a Colab/Kaggle T4 16 GB). It cannot
run in the browser or on the current Render free-plan API.

  python scripts/setup_weights.py
  uvicorn service.app:app --host 0.0.0.0 --port 8090
"""
from __future__ import annotations

import os
import sys
import tempfile
import threading
from pathlib import Path
from typing import Any, Callable, Dict, Optional

from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from fastapi.responses import JSONResponse

MODEL_ROOT = Path(__file__).resolve().parent.parent
if str(MODEL_ROOT) not in sys.path:
    sys.path.insert(0, str(MODEL_ROOT))
if str(MODEL_ROOT / "inference") not in sys.path:
    sys.path.insert(0, str(MODEL_ROOT / "inference"))

from inference.predict import (  # noqa: E402
    ADAPTERS,
    FORMULARY_INDEX,
    apply_formulary,
    enforce_safety,
    load_model,
    parse_meds_salvage,
    run_inference,
)

ALLOWED_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}
DISCLAIMER = (
    "Decision support only. A healthcare professional must verify every line before clinical use."
)

app = FastAPI(
    title="Medistory Rx GPU inference",
    version="1.0.0",
    description="Qwen2.5-VL step457 prescription extraction. CUDA GPU required.",
)

_model_lock = threading.Lock()
_model = None
_tokenizer = None
_predictor_override: Optional[Callable[[Path, bool], Dict[str, Any]]] = None


def set_predictor_override(fn: Optional[Callable[[Path, bool], Dict[str, Any]]]) -> None:
    """Test hook: replace GPU inference with a CPU-only stub."""
    global _predictor_override
    _predictor_override = fn


def _adapter_dir() -> Path:
    override = (os.environ.get("RX_ADAPTER_DIR") or "").strip()
    if override:
        return Path(override)
    name = (os.environ.get("RX_ADAPTER") or "step457").strip() or "step457"
    if name not in ADAPTERS:
        raise RuntimeError(f"Unknown adapter {name!r}; expected one of {sorted(ADAPTERS)}")
    return ADAPTERS[name]


def _use_formulary() -> bool:
    raw = (os.environ.get("RX_USE_FORMULARY") or "true").strip().lower()
    return raw not in {"0", "false", "no", "off"}


def _weights_ready() -> bool:
    return (_adapter_dir() / "adapter_model.safetensors").is_file()


def _formulary_ready() -> bool:
    index = Path(os.environ.get("RX_FORMULARY_INDEX") or FORMULARY_INDEX)
    return index.is_file()


def _require_api_key(x_api_key: Optional[str], authorization: Optional[str]) -> None:
    expected = (os.environ.get("RX_MODEL_API_KEY") or "").strip()
    if not expected:
        return
    provided = (x_api_key or "").strip()
    if not provided and authorization:
        scheme, _, token = authorization.partition(" ")
        if scheme.lower() == "bearer":
            provided = token.strip()
    if provided != expected:
        raise HTTPException(status_code=401, detail="Invalid or missing GPU service API key")


def _ensure_model():
    global _model, _tokenizer
    if _model is not None and _tokenizer is not None:
        return _model, _tokenizer
    with _model_lock:
        if _model is None or _tokenizer is None:
            _model, _tokenizer = load_model(_adapter_dir())
    return _model, _tokenizer


def predict_prescription_image(image_path: Path, use_formulary: bool) -> Dict[str, Any]:
    """Run the same parse/safety/formulary path as inference/predict.py."""
    if _predictor_override is not None:
        return _predictor_override(image_path, use_formulary)

    model, tokenizer = _ensure_model()
    decoded = run_inference(model, tokenizer, image_path)
    parsed = parse_meds_salvage(decoded)
    meds = enforce_safety(parsed["medications"])
    formulary_on = False
    if use_formulary:
        index_path = Path(os.environ.get("RX_FORMULARY_INDEX") or FORMULARY_INDEX)
        if index_path.is_file():
            meds = apply_formulary(meds, index_path)
            formulary_on = True
        else:
            meds = enforce_safety(meds)
    adapter_name = (os.environ.get("RX_ADAPTER") or "step457").strip() or "step457"
    return {
        "image": image_path.name,
        "adapter": adapter_name,
        "formulary_matcher_v2": formulary_on,
        "json_salvaged": parsed["salvaged"],
        "medications": meds,
        "disclaimer": DISCLAIMER,
    }


def _suffix_for_upload(filename: str, content_type: str) -> str:
    suffix = Path(filename or "").suffix.lower()
    if suffix in ALLOWED_SUFFIXES:
        return suffix
    mapping = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
        "image/bmp": ".bmp",
        "image/tiff": ".tif",
    }
    return mapping.get((content_type or "").lower(), "")


@app.get("/health")
def health():
    return {
        "status": "ok",
        "adapter": (os.environ.get("RX_ADAPTER") or "step457").strip() or "step457",
        "weights_ready": _weights_ready(),
        "formulary_ready": _formulary_ready(),
        "formulary_enabled": _use_formulary(),
        "cuda_required": True,
        "setup": "python scripts/setup_weights.py",
    }


@app.post("/predict")
async def predict(
    file: UploadFile = File(...),
    x_api_key: Optional[str] = Header(default=None),
    authorization: Optional[str] = Header(default=None),
):
    """Extract medications from an uploaded prescription image."""
    _require_api_key(x_api_key, authorization)
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=422, detail="Uploaded image is empty")
    suffix = _suffix_for_upload(file.filename or "", file.content_type or "")
    if not suffix:
        raise HTTPException(status_code=422, detail="Upload a JPG, PNG, or WEBP prescription image")

    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            tmp.write(raw)
            tmp_path = Path(tmp.name)
        result = predict_prescription_image(tmp_path, _use_formulary())
        result["image"] = file.filename or tmp_path.name
        return JSONResponse(result)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Prescription inference failed: {type(exc).__name__}",
        ) from exc
    finally:
        if tmp_path is not None:
            try:
                tmp_path.unlink(missing_ok=True)
            except Exception:
                pass

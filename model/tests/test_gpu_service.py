"""GPU service contract tests that stub inference and never load CUDA weights."""

from __future__ import annotations

import io
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

MODEL_ROOT = Path(__file__).resolve().parents[1]
if str(MODEL_ROOT) not in sys.path:
    sys.path.insert(0, str(MODEL_ROOT))

from service.app import app, set_predictor_override  # noqa: E402


def _png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), "white").save(buf, format="PNG")
    return buf.getvalue()


def test_health_reports_cuda_requirement_and_weight_setup():
    client = TestClient(app)
    payload = client.get("/health").json()
    assert payload["status"] == "ok"
    assert payload["adapter"] == "step457"
    assert payload["cuda_required"] is True
    assert "setup_weights.py" in payload["setup"]


def test_predict_returns_medications_json_without_gpu():
    def stub(_path, _formulary):
        return {
            "image": "rx.png",
            "adapter": "step457",
            "formulary_matcher_v2": True,
            "json_salvaged": False,
            "medications": [
                {
                    "drug_name": "Glycomet",
                    "generic_salt": "metformin",
                    "strength": None,
                    "frequency": "BD",
                    "duration": None,
                    "confidence": 0.9,
                    "drug_name_confidence": 0.9,
                    "strength_confidence": 0.2,
                    "frequency_confidence": 0.8,
                    "duration_confidence": None,
                    "needs_verification": True,
                    "verification_reason": "missing_strength",
                }
            ],
            "disclaimer": "Decision support only.",
        }

    set_predictor_override(stub)
    try:
        client = TestClient(app)
        response = client.post(
            "/predict",
            files={"file": ("rx.png", _png_bytes(), "image/png")},
        )
        assert response.status_code == 200
        body = response.json()
        assert body["adapter"] == "step457"
        assert body["medications"][0]["drug_name"] == "Glycomet"
        assert body["medications"][0]["strength"] is None
        assert body["medications"][0]["needs_verification"] is True
    finally:
        set_predictor_override(None)


def test_predict_rejects_non_image_upload():
    client = TestClient(app)
    response = client.post(
        "/predict",
        files={"file": ("notes.txt", b"not-an-image", "text/plain")},
    )
    assert response.status_code == 422

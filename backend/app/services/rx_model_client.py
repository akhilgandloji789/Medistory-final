"""HTTP client for the optional GPU prescription inference service."""

from __future__ import annotations

from typing import Any, Optional

import httpx

from app.core.config import get_settings

PREDICT_PATH = "/predict"


def rx_model_url() -> str:
    return (get_settings().RX_MODEL_URL or "").strip().rstrip("/")


def rx_model_configured() -> bool:
    return bool(rx_model_url())


def predict_prescription_image(
    image_bytes: bytes,
    *,
    filename: str = "prescription.png",
    content_type: str = "image/png",
) -> Optional[dict[str, Any]]:
    """POST a prescription image to RX_MODEL_URL. Return None on any failure."""
    base = rx_model_url()
    if not base or not image_bytes:
        return None

    settings = get_settings()
    timeout = float(settings.RX_MODEL_TIMEOUT_SECONDS or 120)
    headers: dict[str, str] = {}
    api_key = (settings.RX_MODEL_API_KEY or "").strip()
    if api_key:
        headers["X-API-Key"] = api_key

    try:
        response = httpx.post(
            f"{base}{PREDICT_PATH}",
            files={"file": (filename, image_bytes, content_type)},
            headers=headers,
            timeout=timeout,
        )
        response.raise_for_status()
        payload = response.json()
    except Exception:
        return None

    if not isinstance(payload, dict):
        return None
    medications = payload.get("medications")
    if not isinstance(medications, list):
        return None
    return payload

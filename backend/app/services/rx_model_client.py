"""HTTP client for the optional GPU prescription inference service."""

from __future__ import annotations

from typing import Any, Optional

import httpx

from app.core.config import get_settings

PREDICT_PATH = "/predict"
HEALTH_PATH = "/health"
CLIENT_HEADERS = {
    "Accept": "application/json",
    "User-Agent": "Medistory-Rx-Client/1.0",
}


def rx_model_url() -> str:
    return (get_settings().RX_MODEL_URL or "").strip().rstrip("/")


def rx_model_configured() -> bool:
    return bool(rx_model_url())


def _request_headers() -> dict[str, str]:
    headers = dict(CLIENT_HEADERS)
    api_key = (get_settings().RX_MODEL_API_KEY or "").strip()
    if api_key:
        headers["X-API-Key"] = api_key
    return headers


def probe_rx_model_health() -> Optional[dict[str, Any]]:
    """GET /health on the configured GPU service. Return None on any failure."""
    base = rx_model_url()
    if not base:
        return None
    timeout = float(get_settings().RX_MODEL_TIMEOUT_SECONDS or 120)
    try:
        response = httpx.get(
            f"{base}{HEALTH_PATH}",
            headers=_request_headers(),
            timeout=timeout,
            follow_redirects=True,
        )
        response.raise_for_status()
        payload = response.json()
    except Exception:
        return None
    return payload if isinstance(payload, dict) else None


def predict_prescription_image(
    image_bytes: bytes,
    *,
    filename: str = "prescription.png",
    content_type: str = "image/png",
) -> Optional[dict[str, Any]]:
    """POST a prescription image to RX_MODEL_URL. Return None on any failure.

    Live tunnel contract: POST /predict, multipart field ``file``, optional
    ``X-API-Key``. The service URL comes only from RX_MODEL_URL.
    """
    base = rx_model_url()
    if not base or not image_bytes:
        return None

    timeout = float(get_settings().RX_MODEL_TIMEOUT_SECONDS or 120)
    try:
        response = httpx.post(
            f"{base}{PREDICT_PATH}",
            files={"file": (filename, image_bytes, content_type)},
            headers=_request_headers(),
            timeout=timeout,
            follow_redirects=True,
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

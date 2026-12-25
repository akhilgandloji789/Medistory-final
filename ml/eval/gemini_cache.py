"""
Shared disk cache for raw Gemini prescription extractions.

Every live API response is stored in eval/baseline_cache.json keyed by
(model, sha256 of the image bytes, prompt version), so the same image is
never sent to the API twice. The API key is read only from the environment
and is never written to the cache.
"""
import hashlib
import json
import os
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from PIL import Image

CACHE_PATH = Path(__file__).resolve().parent / "baseline_cache.json"  # cross-platform: the eval/ folder next to this file
DEFAULT_MODEL = os.environ.get("MEDISTORY_GEMINI_MODEL", "gemini-3.5-flash-lite")
PROMPT_VERSION = "v1"

SYSTEM_PROMPT = (
    "You are Medistory Clinical OCR, an Indian medical prescription extraction model. "
    "Extract every prescribed medication into strict JSON with schema: "
    '{"medications": [{"drug_name": string, "generic_salt": string|null, "strength": string|null, '
    '"frequency": string|null, "duration": string|null, "confidence": float, '
    '"drug_name_confidence": float, "strength_confidence": float, '
    '"frequency_confidence": float, "duration_confidence": float, '
    '"needs_verification": bool, "verification_reason": string|null}]}. '
    "CRITICAL SAFETY RULE: If a dose/strength is missing or illegible on the prescription, "
    "set strength to null, strength_confidence <= 0.4, needs_verification=true, and "
    "verification_reason='missing_strength' (or 'multi_strength_picker_required'). NEVER guess a missing dose."
)
USER_PROMPT = "Extract all medications with per-field confidence scores into strict JSON. Never guess missing doses."


def _scrub(text: str) -> str:
    key = os.environ.get("GEMINI_API_KEY")
    return text.replace(key, "***") if key else text


def image_sha256(path_or_bytes) -> str:
    data = path_or_bytes if isinstance(path_or_bytes, (bytes, bytearray)) else Path(path_or_bytes).read_bytes()
    return hashlib.sha256(data).hexdigest()


def cache_key(model: str, sha: str) -> str:
    return f"{model}|{sha}|{PROMPT_VERSION}"


def load_cache() -> Dict[str, Any]:
    if CACHE_PATH.exists():
        try:
            return json.loads(CACHE_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def save_cache(cache: Dict[str, Any]) -> None:
    CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = CACHE_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(cache, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, CACHE_PATH)


def parse_medications(text: str) -> List[Dict[str, Any]]:
    text = text or ""
    try:
        data = json.loads(text[text.find("{"): text.rfind("}") + 1] if "{" in text else text)
    except Exception:
        try:
            data = json.loads(text)
        except Exception:
            return []
    if isinstance(data, list):
        return [m for m in data if isinstance(m, dict)]
    if isinstance(data, dict):
        meds = data.get("medications", [])
        return [m for m in meds if isinstance(m, dict)] if isinstance(meds, list) else []
    return []


def extract_cached(
    img: Image.Image,
    sha: str,
    model: str = DEFAULT_MODEL,
    record_id: Optional[str] = None,
    allow_api: bool = True,
    max_retries: int = 4,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Return (medications, meta). meta['from_cache'] tells whether the API was skipped."""
    cache = load_cache()
    k = cache_key(model, sha)
    if k in cache:
        e = cache[k]
        return e["medications"], {"from_cache": True, "latency_ms": e.get("latency_ms"), "model": model, "error": None}

    if not allow_api:
        raise RuntimeError(f"No cached response for {record_id or sha[:12]} and API calls disabled")
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY not set in environment")

    from google import genai
    from google.genai import types

    client = genai.Client(api_key=api_key)  # standard Google AI Studio endpoint
    last_err = None
    for attempt in range(max_retries):
        t0 = time.perf_counter()
        try:
            resp = client.models.generate_content(
                model=model,
                contents=[img.convert("RGB"), USER_PROMPT],
                config=types.GenerateContentConfig(
                    system_instruction=SYSTEM_PROMPT,
                    response_mime_type="application/json",
                    temperature=0.1,
                ),
            )
            latency_ms = round((time.perf_counter() - t0) * 1000, 1)
            text = _scrub(resp.text or "")
            meds = parse_medications(text)
            usage = None
            try:
                um = resp.usage_metadata
                usage = {"prompt_tokens": um.prompt_token_count, "output_tokens": um.candidates_token_count, "total_tokens": um.total_token_count}
            except Exception:
                pass
            cache = load_cache()
            cache[k] = {
                "record_id": record_id,
                "model": model,
                "endpoint": "google_ai_studio",
                "image_sha256": sha,
                "prompt_version": PROMPT_VERSION,
                "latency_ms": latency_ms,
                "raw_text": text,
                "medications": meds,
                "usage": usage,
                "cached_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
            }
            save_cache(cache)
            return meds, {"from_cache": False, "latency_ms": latency_ms, "model": model, "error": None}
        except Exception as e:
            last_err = _scrub(f"{type(e).__name__}: {e}")[:500]
            transient = any(s in last_err for s in ("429", "RESOURCE_EXHAUSTED", "500", "503", "UNAVAILABLE", "DEADLINE"))
            if transient and attempt < max_retries - 1:
                time.sleep(8 * (attempt + 1))
                continue
            break
    return [], {"from_cache": False, "latency_ms": None, "model": model, "error": last_err}

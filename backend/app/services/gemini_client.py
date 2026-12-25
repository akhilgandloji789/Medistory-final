from datetime import datetime, timezone
import threading
import time
from typing import Type, TypeVar

from google import genai
from google.genai import types
import httpx
from pydantic import BaseModel

from app.core.config import get_settings
from app.core.security import AppError

T = TypeVar("T", bound=BaseModel)


class GeminiQuotaTracker:
    """Thread-safe daily call counter for free-tier Gemini safety."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._day = datetime.now(timezone.utc).date()
        self._count = 0

    def check_and_increment(self, limit: int) -> int:
        with self._lock:
            today = datetime.now(timezone.utc).date()
            if today != self._day:
                self._day = today
                self._count = 0
            if self._count >= limit:
                raise AppError(
                    429,
                    "GEMINI_DAILY_QUOTA_EXCEEDED",
                    "Daily AI free-tier quota reached. Please try again tomorrow.",
                )
            self._count += 1
            return self._count

    def remaining(self, limit: int) -> int:
        with self._lock:
            today = datetime.now(timezone.utc).date()
            if today != self._day:
                return limit
            return max(0, limit - self._count)


quota_tracker = GeminiQuotaTracker()


def _is_retryable_error(exc: Exception) -> bool:
    if isinstance(
        exc,
        (
            httpx.ReadError,
            httpx.ReadTimeout,
            httpx.ConnectError,
            httpx.ConnectTimeout,
            httpx.RemoteProtocolError,
            TimeoutError,
            ConnectionError,
        ),
    ):
        return True
    msg = str(exc).lower()
    return any(
        code in msg
        for code in (
            "429",
            "500",
            "502",
            "503",
            "504",
            "resource_exhausted",
            "unavailable",
            "readerror",
            "timeout",
            "timed out",
            "connection",
            "reset by peer",
            "eof",
        )
    )


def generate_structured_json(
    *,
    system_instruction: str,
    contents: object,
    response_schema: Type[T],
    thinking_level: str = "LOW",
    model: str | None = None,
    temperature: float | None = None,
) -> tuple[T, str]:
    """
    Call Gemini with Pydantic structured JSON output, 3x exponential backoff on 429/5xx,
    using the task-specific model when supplied or falling back from GEMINI_MODEL.
    """
    settings = get_settings()
    quota_tracker.check_and_increment(settings.GEMINI_DAILY_LIMIT)
    client = genai.Client(
        api_key=settings.GEMINI_API_KEY,
        http_options=types.HttpOptions(
            timeout=60_000,
            retry_options=types.HttpRetryOptions(attempts=1),
        ),
    )

    config_kwargs: dict = {
        "system_instruction": system_instruction,
        "response_mime_type": "application/json",
        "response_schema": response_schema,
        "thinking_config": types.ThinkingConfig(thinking_level=thinking_level),
    }
    if temperature is not None:
        config_kwargs["temperature"] = temperature
    config = types.GenerateContentConfig(**config_kwargs)

    if model:
        models_to_try = [model]
        for fallback in ("gemini-3.5-flash-lite", settings.GEMINI_FALLBACK_MODEL, settings.GEMINI_MODEL):
            if fallback and fallback not in models_to_try:
                models_to_try.append(fallback)
    else:
        models_to_try = [settings.GEMINI_MODEL]
        for extra in (settings.GEMINI_FALLBACK_MODEL, "gemini-3.6-flash", "gemini-3.5-flash-lite"):
            if extra and extra not in models_to_try:
                models_to_try.append(extra)

    last_error: Exception | None = None
    for model_name in models_to_try:
        for attempt in range(3):
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=contents,
                    config=config,
                )
                raw_text = response.text or ""
                parsed = response_schema.model_validate_json(raw_text)
                return parsed, model_name
            except Exception as exc:
                last_error = exc
                msg_low = str(exc).lower()
                # If free-tier daily quota (limit: 20) is exhausted for this model, move immediately to fallback
                if "resource_exhausted" in msg_low or "429" in msg_low:
                    break
                if _is_retryable_error(exc) and attempt < 2:
                    time.sleep(0.5 * (2**attempt))
                    continue
                break

    last_msg = str(last_error).lower() if last_error else ""
    if "resource_exhausted" in last_msg or "429" in last_msg:
        raise AppError(
            429,
            "AI_RATE_LIMITED",
            "Gemini API usage limit reached. Please retry shortly.",
            details={"reason": type(last_error).__name__ if last_error else "quota"},
        )

    raise AppError(
        503,
        "AI_SERVICE_UNAVAILABLE",
        "AI processing is temporarily unavailable. Please retry shortly.",
        details={"reason": type(last_error).__name__ if last_error else "unknown"},
    )

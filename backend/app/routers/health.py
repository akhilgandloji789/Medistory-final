from fastapi import APIRouter
from pydantic import BaseModel

from app.core.config import get_settings
from app.services.gemini_client import generate_structured_json, quota_tracker

router = APIRouter(tags=["health"])


class GeminiPingSchema(BaseModel):
    status: str
    model_ready: bool


@router.get("/health")
def health_check():
    """Service liveness and configuration readiness endpoint."""
    settings = get_settings()
    return {
        "status": "ok",
        "environment": settings.APP_ENV,
        "supabase_configured": bool(settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY),
        "gemini_configured": bool(settings.GEMINI_API_KEY),
        "gemini_primary_model": settings.GEMINI_MODEL,
        "gemini_fallback_model": settings.GEMINI_FALLBACK_MODEL,
        "gemini_daily_remaining": quota_tracker.remaining(settings.GEMINI_DAILY_LIMIT),
        "rx_model_configured": bool((settings.RX_MODEL_URL or "").strip()),
    }


@router.get("/health/gemini-test")
def gemini_connectivity_test():
    """Phase 1 smoke test verifying Gemini returns valid Pydantic-validated JSON."""
    result, used_model = generate_structured_json(
        system_instruction="Return strict JSON matching the schema with status='ok' and model_ready=true.",
        contents="Respond with readiness confirmation.",
        response_schema=GeminiPingSchema,
        thinking_level="LOW",
    )
    return {"model": used_model, "result": result.model_dump()}

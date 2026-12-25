from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.voice_pipeline_boot import boot_voice_pipeline

boot_voice_pipeline()

from app.core.config import get_settings
from app.core.security import SecurityHeadersMiddleware, register_exception_handlers
from app.routers import admin, auth, analysis, chat, documents, facts, health, me, patients, share, timeline, voice

settings = get_settings()

app = FastAPI(
    title="MEDISTORY AI API",
    version="0.2.0",
    description="Evidence-first clinical history intelligence API (synthetic data only).",
    docs_url="/docs",
    redoc_url="/redoc",
)

app.add_middleware(SecurityHeadersMiddleware)
cors_kwargs = {
    "allow_origins": settings.cors_origin_list,
    "allow_credentials": True,
    "allow_methods": ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    "allow_headers": ["Authorization", "Content-Type", "ngrok-skip-browser-warning"],
    "allow_private_network": True,
}
if settings.APP_ENV.lower() != "production":
    cors_kwargs["allow_origin_regex"] = (
        r"^https?://(192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$"
    )

app.add_middleware(CORSMiddleware, **cors_kwargs)

register_exception_handlers(app)

app.include_router(health.router)
app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(patients.router)
app.include_router(documents.router)
app.include_router(me.router)
app.include_router(facts.router)
app.include_router(timeline.router)
app.include_router(analysis.router)
app.include_router(chat.router)
app.include_router(share.router)
app.include_router(voice.router, prefix="/api/voice")
app.include_router(voice.router, prefix="/voice")

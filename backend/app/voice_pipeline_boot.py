"""Put the reusable voice_pipeline package on sys.path and bind Medistory adapters."""

from __future__ import annotations

import sys
from pathlib import Path

_BOUND = False


def pipeline_backend_dir() -> Path:
    """Resolve voice_pipeline/backend for both the repo checkout and the Docker image."""
    here = Path(__file__).resolve()
    candidates = [
        here.parents[2] / "voice_pipeline" / "backend",  # repo: <root>/backend/app
        here.parents[1] / "voice_pipeline" / "backend",  # docker: /app/app
        Path("/app/voice_pipeline/backend"),
    ]
    for path in candidates:
        if (path / "voice_pipeline").is_dir():
            return path
    return candidates[0]


PIPELINE_BACKEND = pipeline_backend_dir()

if str(PIPELINE_BACKEND) not in sys.path:
    sys.path.insert(0, str(PIPELINE_BACKEND))


def boot_voice_pipeline() -> None:
    global _BOUND
    backend_dir = pipeline_backend_dir()
    if str(backend_dir) not in sys.path:
        sys.path.insert(0, str(backend_dir))
    if _BOUND:
        return

    from voice_pipeline.host import configure_host
    import app.services.voice_service as voice_service
    from app.core.security import AppError
    from app.services.chat_service import resolve_citations_server_side

    configure_host(
        get_supabase_admin=lambda: voice_service.get_supabase_admin(),
        get_settings=lambda: voice_service.get_settings(),
        AppError=AppError,
        load_prompt=lambda filename: voice_service.load_prompt(filename),
        generate_structured_json=lambda **kwargs: voice_service.generate_structured_json(**kwargs),
        resolve_citations_server_side=lambda patient_id, fact_ids: resolve_citations_server_side(patient_id, fact_ids),
        elevenlabs_tts=lambda text, language: voice_service._elevenlabs_tts(text, language),
        edge_tts_bytes=lambda text, language: voice_service._edge_tts_bytes(text, language),
        gtts_bytes=lambda text, language: voice_service._gtts_bytes(text, language),
    )
    _BOUND = True

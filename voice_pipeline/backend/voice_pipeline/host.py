"""Injectable host adapters so the pipeline can run in Medistory or any FastAPI app."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any, Callable, Optional

from voice_pipeline.errors import VoicePipelineError
from voice_pipeline.settings import get_settings as default_get_settings

_host = SimpleNamespace(
    get_supabase_admin=None,
    get_settings=default_get_settings,
    AppError=VoicePipelineError,
    load_prompt=None,
    generate_structured_json=None,
    resolve_citations_server_side=None,
    load_snapshot=None,
)


def configure_host(**kwargs: Any) -> None:
    for key, value in kwargs.items():
        setattr(_host, key, value)


def get_host() -> SimpleNamespace:
    return _host


def get_supabase_admin():
    getter: Optional[Callable] = _host.get_supabase_admin
    if getter is None:
        raise VoicePipelineError(500, "HOST_NOT_CONFIGURED", "Voice pipeline host database adapter is not configured")
    return getter()


def get_settings():
    getter = _host.get_settings or default_get_settings
    return getter()


def AppError(status_code: int, code: str, message: str, details: object = None):
    factory = _host.AppError or VoicePipelineError
    return factory(status_code, code, message, details)


def load_prompt(filename: str) -> str:
    if _host.load_prompt:
        return _host.load_prompt(filename)
    from pathlib import Path

    return (Path(__file__).resolve().parent / "prompts" / filename).read_text(encoding="utf-8")


def generate_structured_json(**kwargs):
    if not _host.generate_structured_json:
        raise RuntimeError("Structured LLM adapter is not configured")
    return _host.generate_structured_json(**kwargs)


def resolve_citations_server_side(patient_id: str, fact_ids: list[str]):
    if _host.resolve_citations_server_side:
        return _host.resolve_citations_server_side(patient_id, fact_ids)
    raise RuntimeError("Citation adapter is not configured")

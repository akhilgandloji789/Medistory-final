"""Medistory adapter for reusable patient-scoped voice search."""

from app.voice_pipeline_boot import boot_voice_pipeline

boot_voice_pipeline()

from voice_pipeline.search import *  # noqa: E402,F401,F403

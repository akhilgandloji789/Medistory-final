"""Medistory adapter for reusable organ hotspot mapping."""

from app.voice_pipeline_boot import boot_voice_pipeline

boot_voice_pipeline()

from voice_pipeline.organ_mapping import *  # noqa: E402,F401,F403

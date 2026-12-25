"""Medistory adapter for the reusable disease-to-salt catalog."""

from app.voice_pipeline_boot import boot_voice_pipeline

boot_voice_pipeline()

from voice_pipeline.disease_salt_lookup import *  # noqa: E402,F401,F403

"""Medistory adapter: re-exports the reusable voice_pipeline engine."""

from app.voice_pipeline_boot import boot_voice_pipeline
from app.core.auth import get_supabase_admin
from app.core.config import get_settings
from app.prompts.loader import load_prompt
from app.services.gemini_client import generate_structured_json

boot_voice_pipeline()

from voice_pipeline.engine import (  # noqa: E402
    DISCLAIMER,
    EDGE_VOICES,
    MEDICATION_INDICATED_CONTEXT,
    answer_voice_query,
    iter_voice_query_stream,
    build_deterministic_engine,
    clear_voice_brief_cache,
    correct_stt_drug_names,
    detect_duplicate_medications,
    get_or_generate_voice_brief,
    load_patient_clinical_snapshot,
    normalize_language,
    route_voice_action,
    select_tts_voice_plan,
    split_two_tier_conditions,
    synthesize_tts,
    validate_citation_ids,
    _edge_tts_bytes,
    _elevenlabs_tts,
    _gtts_bytes,
)

boot_voice_pipeline()

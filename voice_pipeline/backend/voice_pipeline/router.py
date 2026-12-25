"""Standalone FastAPI router for the reusable voice pipeline."""

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import JSONResponse, StreamingResponse
import json
from pydantic import BaseModel, Field

from voice_pipeline.engine import (
    answer_voice_query,
    detect_duplicate_medications,
    get_or_generate_voice_brief,
    iter_voice_query_stream,
    load_patient_clinical_snapshot,
    normalize_language,
    synthesize_tts,
)
from voice_pipeline.organ_mapping import map_organ_hotspots
from voice_pipeline.search import search_patient_records


class VoiceQueryRequest(BaseModel):
    patient_id: str
    query_text: str = Field(min_length=1, max_length=1000)
    language: str = "en-IN"
    data_version: int | None = None


class VoiceTtsRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2500)
    language: str = "en-IN"


def create_voice_router(
    *,
    get_current_user,
    verify_patient_access,
    validate_uuid=None,
    write_audit_log=None,
    enforce_ai_user_limit=None,
) -> APIRouter:
    """Mount with host auth. Example: app.include_router(create_voice_router(...), prefix='/api/voice')."""

    router = APIRouter(tags=["voice"])

    def _audit(**kwargs):
        if write_audit_log:
            write_audit_log(**kwargs)

    def _limit(user_id):
        if enforce_ai_user_limit:
            enforce_ai_user_limit(user_id)

    def _pid(value: str) -> str:
        return validate_uuid(value, "patient_id") if validate_uuid else value

    @router.get("/brief/{patient_id}")
    def get_voice_brief(
        patient_id: str,
        request: Request,
        language: str = Query(default="en-IN"),
        user=Depends(get_current_user),
    ):
        lang = normalize_language(language)
        patient = verify_patient_access(patient_id, user)
        brief = get_or_generate_voice_brief(patient["id"], lang, use_gemini=True)
        if not brief.get("cached"):
            _limit(getattr(user, "id", None))
        _audit(
            actor_id=getattr(user, "id", None),
            action="voice.brief",
            resource_type="patient",
            resource_id=patient["id"],
            patient_id=patient["id"],
            request=request,
            metadata={"language": lang, "cached": bool(brief.get("cached"))},
        )
        return brief

    @router.get("/search/{patient_id}")
    def get_voice_search(
        patient_id: str,
        request: Request,
        q: str = Query(default="", max_length=200),
        user=Depends(get_current_user),
    ):
        patient = verify_patient_access(patient_id, user)
        result = search_patient_records(patient["id"], q)
        _audit(
            actor_id=getattr(user, "id", None),
            action="voice.search",
            resource_type="patient",
            resource_id=patient["id"],
            patient_id=patient["id"],
            request=request,
            metadata={"query": q, "llm_used": False},
        )
        return result

    @router.get("/organs/{patient_id}")
    def get_voice_organs(
        patient_id: str,
        request: Request,
        user=Depends(get_current_user),
    ):
        patient = verify_patient_access(patient_id, user)
        snapshot = load_patient_clinical_snapshot(patient["id"])
        facts = snapshot.get("facts") or []
        duplicates = detect_duplicate_medications(facts, snapshot.get("discrepancies") or [])
        hotspots = map_organ_hotspots(facts, duplicates)
        _audit(
            actor_id=getattr(user, "id", None),
            action="voice.organs",
            resource_type="patient",
            resource_id=patient["id"],
            patient_id=patient["id"],
            request=request,
            metadata={"hotspot_count": len(hotspots)},
        )
        return {"patient_id": patient["id"], "organ_hotspots": hotspots, "duplicate_medications": duplicates}

    @router.post("/query")
    def post_voice_query(
        body: VoiceQueryRequest,
        request: Request,
        user=Depends(get_current_user),
    ):
        lang = normalize_language(body.language)
        pid = _pid(body.patient_id)
        patient = verify_patient_access(pid, user)
        result = answer_voice_query(
            patient_id=patient["id"],
            query_text=body.query_text.strip(),
            language=lang,
            caller_role=getattr(user, "role", "clinician"),
            caller_name=getattr(user, "full_name", "") or "",
            use_gemini=True,
        )
        if result.get("llm_used"):
            _limit(getattr(user, "id", None))
        _audit(
            actor_id=getattr(user, "id", None),
            action="voice.query",
            resource_type="patient",
            resource_id=patient["id"],
            patient_id=patient["id"],
            request=request,
            metadata={"language": lang, "action": result.get("action"), "llm_used": bool(result.get("llm_used"))},
        )
        return result

    @router.post("/query/stream")
    def post_voice_query_stream(
        body: VoiceQueryRequest,
        request: Request,
        user=Depends(get_current_user),
    ):
        lang = normalize_language(body.language)
        pid = _pid(body.patient_id)
        patient = verify_patient_access(pid, user)

        def _events():
            llm_used = False
            for item in iter_voice_query_stream(
                patient_id=patient["id"],
                query_text=body.query_text.strip(),
                language=lang,
                caller_role=getattr(user, "role", "clinician"),
                caller_name=getattr(user, "full_name", "") or "",
                use_gemini=True,
            ):
                if item.get("event") == "done":
                    llm_used = bool(item.get("llm_used"))
                yield f"event: {item['event']}\ndata: {json.dumps(item)}\n\n"
            if llm_used:
                _limit(getattr(user, "id", None))

        _audit(
            actor_id=getattr(user, "id", None),
            action="voice.query_stream",
            resource_type="patient",
            resource_id=patient["id"],
            patient_id=patient["id"],
            request=request,
            metadata={"language": lang},
        )
        return StreamingResponse(_events(), media_type="text/event-stream")

    @router.post("/tts")
    def post_voice_tts(
        body: VoiceTtsRequest,
        request: Request,
        user=Depends(get_current_user),
    ):
        lang = normalize_language(body.language)
        result = synthesize_tts(body.text.strip(), lang)
        _audit(
            actor_id=getattr(user, "id", None),
            action="voice.tts",
            resource_type="voice",
            resource_id=None,
            patient_id=None,
            request=request,
            metadata={"language": lang, "provider": result.get("provider") or "browser"},
        )
        if result.get("audio"):
            audio_bytes = result["audio"]

            def _audio_stream():
                yield audio_bytes

            return StreamingResponse(
                _audio_stream(),
                media_type="audio/mpeg",
                headers={"X-TTS-Provider": result.get("provider") or "unknown"},
            )
        return JSONResponse(
            {
                "fallback": "browser",
                "text": result["text"],
                "language": result["language"],
            }
        )

    return router

#!/usr/bin/env python3
"""Automated checks for the patient-scoped Medistory Voice Assistant."""
from __future__ import annotations

import io
import json
import os
import sqlite3
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

EVAL_DIR = Path(__file__).resolve().parent
ROOT = EVAL_DIR.parent
sys.path.insert(0, str(EVAL_DIR))
sys.path.insert(0, str(ROOT / "scripts"))

from clinical_engine import (  # noqa: E402
    compute_clinical_facts,
    correct_stt_drug_names,
    verify_citation_ids,
)


DEMO_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7"
DECOY_ID = "0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    db = tmp_path / "voice_test.db"
    monkeypatch.setenv("MEDISTORY_DB_PATH", str(db))
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    monkeypatch.delenv("ELEVENLABS_API_KEY", raising=False)
    import test_app
    import voice_assistant

    test_app.init_db()
    voice_assistant.ensure_voice_tables()
    voice_assistant.clear_voice_cache()
    with TestClient(test_app.app) as c:
        yield c


def _seed(client: TestClient) -> dict:
    res = client.post("/api/voice/seed-demo", json={"reset": True})
    assert res.status_code == 200, res.text
    return res.json()


def test_schema_migration_adds_patient_id(tmp_path, monkeypatch):
    db = tmp_path / "legacy.db"
    conn = sqlite3.connect(db)
    conn.execute("""
        CREATE TABLE prescription_transcripts (
            id TEXT PRIMARY KEY,
            perceptual_hash TEXT NOT NULL,
            image_sha256 TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT "ai_extracted",
            model_version TEXT NOT NULL,
            base_extraction_json TEXT NOT NULL,
            raw_ai_extraction_json TEXT NOT NULL,
            active_transcript_json TEXT NOT NULL,
            hit_count INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    """)
    conn.commit()
    conn.close()
    monkeypatch.setenv("MEDISTORY_DB_PATH", str(db))
    import test_app
    test_app.init_db()
    conn = sqlite3.connect(db)
    cols = {r[1] for r in conn.execute("PRAGMA table_info(prescription_transcripts)").fetchall()}
    conn.close()
    assert "patient_id" in cols


def test_seed_demo_creates_multiyear_timeline(client):
    data = _seed(client)
    assert data["patient_id"] == DEMO_ID
    assert data["record_count"] == 4
    dates = [p["prescription_date"] for p in data["prescriptions"]]
    assert dates == ["2023-04-10", "2024-08-22", "2025-12-05", "2026-02-14"]
    assert any(p["status"] == "needs_verification" for p in data["prescriptions"])


def test_strict_patient_id_isolation(client):
    _seed(client)
    demo = client.get(f"/api/patients/{DEMO_ID}/transcripts").json()
    decoy = client.get(f"/api/patients/{DECOY_ID}/transcripts").json()
    demo_ids = {t["transcript_id"] for t in demo["transcripts"]}
    decoy_ids = {t["transcript_id"] for t in decoy["transcripts"]}
    assert demo_ids.isdisjoint(decoy_ids)
    assert all(t["patient_id"] == DEMO_ID for t in demo["transcripts"])
    assert all(t["patient_id"] == DECOY_ID for t in decoy["transcripts"])

    q = client.post("/api/voice/query", json={
        "patient_id": DEMO_ID,
        "query_text": "Is Dolo 650 prescribed?",
        "language": "en-IN",
    }).json()
    answer_blob = (q.get("answer_text") or "").lower()
    assert "dolo" not in answer_blob
    assert "paracetamol" not in answer_blob
    assert "not recorded" in answer_blob
    assert DECOY_ID not in json.dumps(q.get("citation_ids"))
    assert "rx-decoy-dolo" not in q.get("citation_ids", [])

    brief = client.get(f"/api/voice/brief/{DEMO_ID}").json()
    brief_blob = json.dumps(brief).lower()
    assert "dolo" not in brief_blob
    assert "fever" not in brief_blob
    assert all(cid in demo_ids for cid in brief["citation_ids"])


def _png_bytes(color=(180, 40, 40), size=(48, 48)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color=color).save(buf, format="PNG")
    return buf.getvalue()


def _insert_cached_transcript(patient_id: str, phash: str, transcript_id: str, drug_name: str) -> None:
    payload = [{
        "drug_name": drug_name,
        "generic_salt": drug_name,
        "strength": "50mcg",
        "frequency": "1-0-0",
        "duration": "30 days",
        "needs_verification": False,
        "doctor_verified": True,
    }]
    blob = json.dumps(payload)
    now = "2026-02-14T09:30:00+00:00"
    conn = sqlite3.connect(os.environ["MEDISTORY_DB_PATH"])
    conn.execute(
        """INSERT INTO prescription_transcripts
           (id, patient_id, perceptual_hash, image_sha256, status, model_version,
            base_extraction_json, raw_ai_extraction_json, active_transcript_json,
            hit_count, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)""",
        (
            transcript_id, patient_id, phash, "sha-" + transcript_id, "doctor_verified",
            "cache-isolation-test", blob, blob, blob, now, now,
        ),
    )
    conn.commit()
    conn.close()


def test_lookup_cache_requires_patient_id(client):
    import test_app

    with pytest.raises(ValueError, match="patient_id is required"):
        test_app.lookup_cache("0123456789abcdef", "")
    with pytest.raises(ValueError, match="patient_id is required"):
        test_app.lookup_cache("0123456789abcdef", "   ")


def test_lookup_cache_is_scoped_by_patient_id(client):
    import test_app

    img = Image.open(io.BytesIO(_png_bytes())).convert("RGB")
    phash = test_app.compute_dhash(img)
    near_hash = f"{(int(phash, 16) ^ 0b1):016x}"
    _insert_cached_transcript(DEMO_ID, phash, "rx-demo-cache-thyronorm", "Thyronorm")
    _insert_cached_transcript(DECOY_ID, phash, "rx-decoy-cache-dolo", "Dolo 650")

    demo_hit = test_app.lookup_cache(phash, DEMO_ID)
    decoy_hit = test_app.lookup_cache(phash, DECOY_ID)
    assert demo_hit is not None
    assert decoy_hit is not None
    assert demo_hit[0]["id"] == "rx-demo-cache-thyronorm"
    assert demo_hit[0]["patient_id"] == DEMO_ID
    assert "Thyronorm" in demo_hit[0]["active_transcript_json"]
    assert "Dolo" not in demo_hit[0]["active_transcript_json"]
    assert decoy_hit[0]["id"] == "rx-decoy-cache-dolo"
    assert decoy_hit[0]["patient_id"] == DECOY_ID
    assert "Dolo 650" in decoy_hit[0]["active_transcript_json"]
    assert "Thyronorm" not in decoy_hit[0]["active_transcript_json"]

    near_demo = test_app.lookup_cache(near_hash, DEMO_ID)
    assert near_demo is not None
    assert near_demo[0]["id"] == "rx-demo-cache-thyronorm"
    assert near_demo[1] <= test_app.HAMMING_THRESHOLD

    other = test_app.lookup_cache(phash, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee")
    assert other is None


def test_extract_cache_does_not_return_another_patients_transcript(client, monkeypatch):
    import test_app

    png = _png_bytes()
    img = Image.open(io.BytesIO(png)).convert("RGB")
    phash = test_app.compute_dhash(img)
    _insert_cached_transcript(DEMO_ID, phash, "rx-demo-cache-thyronorm", "Thyronorm")

    def fake_extract(img, filename, api_key, raw_bytes=None):
        return ([{
            "drug_name": "Dolo 650",
            "generic_salt": "Paracetamol",
            "strength": "650mg",
            "frequency": "1-0-1",
            "duration": "3 days",
            "confidence": 0.9,
            "drug_name_confidence": 0.9,
            "strength_confidence": 0.9,
            "frequency_confidence": 0.9,
            "duration_confidence": 0.9,
        }], "test-fresh-model")

    def fake_pipeline(base_meds):
        enriched = []
        for idx, med in enumerate(base_meds):
            row = dict(med)
            row["med_index"] = idx
            row["needs_verification"] = False
            row["doctor_verified"] = False
            enriched.append(row)
        return enriched

    monkeypatch.setattr(test_app, "run_base_extraction", fake_extract)
    monkeypatch.setattr(test_app, "run_formulary_safety_pipeline", fake_pipeline)

    decoy = client.post(
        "/api/extract",
        data={"patient_id": DECOY_ID, "bypass_cache": "false"},
        files={"file": ("rx.png", png, "image/png")},
    )
    assert decoy.status_code == 200, decoy.text
    decoy_body = decoy.json()
    assert decoy_body["cache_status"] == "fresh"
    assert decoy_body["patient_id"] == DECOY_ID
    assert decoy_body["transcript_id"] != "rx-demo-cache-thyronorm"
    decoy_blob = json.dumps(decoy_body).lower()
    assert "thyronorm" not in decoy_blob
    assert "dolo" in decoy_blob

    demo = client.post(
        "/api/extract",
        data={"patient_id": DEMO_ID, "bypass_cache": "false"},
        files={"file": ("rx.png", png, "image/png")},
    )
    assert demo.status_code == 200, demo.text
    demo_body = demo.json()
    assert demo_body["cache_status"] == "cached"
    assert demo_body["transcript_id"] == "rx-demo-cache-thyronorm"
    assert demo_body["patient_id"] == DEMO_ID
    assert "Thyronorm" in json.dumps(demo_body)
    assert "Dolo" not in json.dumps(demo_body)

    unscoped = client.post(
        "/api/extract",
        data={"bypass_cache": "false"},
        files={"file": ("rx.png", png, "image/png")},
    )
    assert unscoped.status_code == 200, unscoped.text
    unscoped_body = unscoped.json()
    assert unscoped_body["cache_status"] == "fresh"
    assert unscoped_body["transcript_id"] != "rx-demo-cache-thyronorm"
    assert "thyronorm" not in json.dumps(unscoped_body).lower()


def test_name_only_lookup_is_rejected(client):
    _seed(client)
    res = client.get("/api/voice/brief/Lakshmi Devi")
    assert res.status_code == 404
    res = client.post("/api/voice/query", json={
        "patient_id": "Lakshmi Devi",
        "query_text": "What medicines is she on?",
        "language": "en-IN",
    })
    assert res.status_code == 404


def test_two_tier_condition_separation(client):
    _seed(client)
    brief = client.get(f"/api/voice/brief/{DEMO_ID}?language=en-IN").json()
    documented = " ".join(brief["sections"]["documented_conditions"]).lower()
    indicated = " ".join(brief["sections"]["medication_indicated_context"]).lower()
    assert "hypothyroidism" in documented
    assert "hypertension" in documented
    assert "diabetes" not in documented
    assert "glucose-lowering" in indicated
    assert "no written diagnosis on file" in indicated
    assert "glimy" in indicated or "2026-02-14" in indicated

    q = client.post("/api/voice/query", json={
        "patient_id": DEMO_ID,
        "query_text": "What conditions does this patient have?",
        "language": "en-IN",
    }).json()
    text = q["answer_text"].lower()
    assert "hypothyroidism" in text
    assert "no written diagnosis" in text
    assert "has diabetes" not in text
    assert "diagnosed with diabetes" not in text


def test_same_salt_duplicate_detection(client):
    _seed(client)
    brief = client.get(f"/api/voice/brief/{DEMO_ID}").json()
    alerts = " ".join(brief["sections"]["verification_duplicate_salt_alerts"]).lower()
    assert "telmisartan" in alerts
    assert "telma" in alerts
    assert "telmikind" in alerts

    q = client.post("/api/voice/query", json={
        "patient_id": DEMO_ID,
        "query_text": "Any same-salt duplicate brands?",
        "language": "en-IN",
    }).json()
    assert "telmisartan" in q["answer_text"].lower()
    assert q["citation_ids"]


def test_dose_timeline_and_verification_alert(client):
    _seed(client)
    brief = client.get(f"/api/voice/brief/{DEMO_ID}").json()
    changes = " ".join(brief["sections"]["recent_dose_changes"]).lower()
    assert "25mcg" in changes.replace(" ", "")
    assert "50mcg" in changes.replace(" ", "")
    alerts = " ".join(brief["sections"]["verification_duplicate_salt_alerts"]).lower()
    assert "glimy" in alerts
    assert "verification tray" in alerts


def test_deterministic_fallback_and_citation_verification(client, monkeypatch):
    _seed(client)
    q = client.post("/api/voice/query", json={
        "patient_id": DEMO_ID,
        "query_text": "What is the current Thyronorm dose?",
        "language": "en-IN",
    }).json()
    assert q["engine"].startswith("deterministic")
    assert "50mcg" in q["answer_text"].replace(" ", "").lower() or "50 mcg" in q["answer_text"].lower()
    demo_ids = {t["transcript_id"] for t in client.get(f"/api/patients/{DEMO_ID}/transcripts").json()["transcripts"]}
    assert q["citation_ids"]
    assert set(q["citation_ids"]).issubset(demo_ids)

    import voice_assistant

    def fake_gemini(query_text, facts, language):
        return {
            "answer_text": "Patient also takes Dolo from another chart.",
            "citation_ids": ["rx-decoy-dolo", "not-a-real-id"],
        }

    monkeypatch.setattr(voice_assistant, "call_gemini_grounded", fake_gemini)
    voice_assistant.clear_voice_cache()
    rejected = client.post("/api/voice/query", json={
        "patient_id": DEMO_ID,
        "query_text": "Summarise current medicines",
        "language": "en-IN",
    }).json()
    assert "dolo" not in rejected["answer_text"].lower()
    assert "rx-decoy-dolo" not in rejected["citation_ids"]
    assert set(rejected["citation_ids"]).issubset(demo_ids)


def test_missing_data_is_stated_plainly(client):
    _seed(client)
    q = client.post("/api/voice/query", json={
        "patient_id": DEMO_ID,
        "query_text": "What is the latest HbA1c lab value?",
        "language": "en-IN",
    }).json()
    assert "not recorded" in q["answer_text"].lower()


def test_response_caching(client):
    _seed(client)
    first = client.get(f"/api/voice/brief/{DEMO_ID}?language=en-IN").json()
    second = client.get(f"/api/voice/brief/{DEMO_ID}?language=en-IN").json()
    assert first["from_cache"] is False
    assert second["from_cache"] is True
    assert first["brief_text"] == second["brief_text"]

    q1 = client.post("/api/voice/query", json={
        "patient_id": DEMO_ID, "query_text": "Show the Thyronorm dose timeline", "language": "en-IN"
    }).json()
    q2 = client.post("/api/voice/query", json={
        "patient_id": DEMO_ID, "query_text": "Show the Thyronorm dose timeline", "language": "en-IN"
    }).json()
    # Timeline phrasing is also an action-router hit; use a clinical question for cache.
    c1 = client.post("/api/voice/query", json={
        "patient_id": DEMO_ID, "query_text": "What is the current Thyronorm dose?", "language": "en-IN"
    }).json()
    c2 = client.post("/api/voice/query", json={
        "patient_id": DEMO_ID, "query_text": "What is the current Thyronorm dose?", "language": "en-IN"
    }).json()
    assert c1["from_cache"] is False
    assert c2["from_cache"] is True
    assert q1["answer_text"] == q2["answer_text"]


def test_voice_action_routing_skips_llm(client, monkeypatch):
    _seed(client)
    import voice_assistant

    def boom(*_a, **_k):
        raise AssertionError("LLM must not be called for navigation actions")

    monkeypatch.setattr(voice_assistant, "call_gemini_grounded", boom)
    for phrase, action in [
        ("please open reports", "open_reports"),
        ("guide upload", "guide_upload"),
        ("read verified rx", "read_verified_rx"),
        ("ask timeline", "ask_timeline"),
        ("switch to hindi", "switch_language"),
    ]:
        res = client.post("/api/voice/query", json={
            "patient_id": DEMO_ID, "query_text": phrase, "language": "en-IN"
        }).json()
        assert res["engine"] == "action_router"
        assert res["action"]["type"] == action
        if action == "switch_language":
            assert res["action"]["language"] == "hi-IN"


def test_stt_corrector_is_patient_scoped(client):
    _seed(client)
    demo_rows = []
    conn = sqlite3.connect(os.environ["MEDISTORY_DB_PATH"])
    conn.row_factory = sqlite3.Row
    demo_rows = [dict(r) for r in conn.execute(
        "SELECT * FROM prescription_transcripts WHERE patient_id = ?", (DEMO_ID,)
    ).fetchall()]
    decoy_rows = [dict(r) for r in conn.execute(
        "SELECT * FROM prescription_transcripts WHERE patient_id = ?", (DECOY_ID,)
    ).fetchall()]
    conn.close()
    facts = compute_clinical_facts(demo_rows, DEMO_ID, matcher=None)
    corrected = correct_stt_drug_names("what is the dose of thyro norm", facts["records"])
    assert "thyronorm" in corrected["corrected_query"].lower()
    leaked = correct_stt_drug_names("dose of dolo", facts["records"])
    assert "dolo" in leaked["corrected_query"].lower()
    decoy_facts = compute_clinical_facts(decoy_rows, DECOY_ID, matcher=None)
    decoy_fix = correct_stt_drug_names("dose of dolo", decoy_facts["records"])
    assert decoy_fix["lexicon"]
    assert all("thyronorm" not in x.lower() for x in decoy_facts["patient_lexicon"])


def test_tts_falls_back_to_browser_without_key(client, monkeypatch):
    import voice_assistant

    monkeypatch.setattr(voice_assistant, "synthesize_elevenlabs", lambda text: None)

    async def no_edge(text, language):
        return None

    monkeypatch.setattr(voice_assistant, "synthesize_edge_tts", no_edge)
    monkeypatch.setattr(voice_assistant, "synthesize_gtts", lambda text, language: None)
    res = client.post("/api/voice/tts", json={"text": "Thyronorm 50 mcg once daily", "language": "en-IN"})
    assert res.status_code == 200
    data = res.json()
    assert data["use_browser_tts"] is True
    assert data["provider"] == "browser"


def test_tts_returns_audio_from_edge_when_no_elevenlabs(client, monkeypatch):
    import voice_assistant

    monkeypatch.delenv("ELEVENLABS_API_KEY", raising=False)
    monkeypatch.setattr(voice_assistant, "synthesize_elevenlabs", lambda text: None)

    async def fake_edge(text, language):
        assert language in ("en-IN", "hi-IN", "te-IN")
        assert text
        return b"ID3fake-mp3-bytes"

    monkeypatch.setattr(voice_assistant, "synthesize_edge_tts", fake_edge)
    for language in ("en-IN", "hi-IN", "te-IN"):
        res = client.post("/api/voice/tts", json={"text": "Thyronorm 50 mcg once daily", "language": language})
        assert res.status_code == 200
        assert "audio" in (res.headers.get("content-type") or "")
        assert res.headers.get("x-tts-provider") == "edge-tts"
        assert res.content.startswith(b"ID3")


def test_tts_prefers_elevenlabs_over_edge(client, monkeypatch):
    import voice_assistant

    monkeypatch.setattr(voice_assistant, "synthesize_elevenlabs", lambda text: b"ID3eleven")

    async def boom(text, language):
        raise AssertionError("edge-tts must not run when ElevenLabs succeeds")

    monkeypatch.setattr(voice_assistant, "synthesize_edge_tts", boom)
    res = client.post("/api/voice/tts", json={"text": "Read the verified prescription", "language": "en-IN"})
    assert res.status_code == 200
    assert res.headers.get("x-tts-provider") == "elevenlabs"
    assert res.content == b"ID3eleven"


def test_tts_uses_gtts_when_edge_unavailable(client, monkeypatch):
    import voice_assistant

    monkeypatch.setattr(voice_assistant, "synthesize_elevenlabs", lambda text: None)

    async def no_edge(text, language):
        return None

    monkeypatch.setattr(voice_assistant, "synthesize_edge_tts", no_edge)
    monkeypatch.setattr(voice_assistant, "synthesize_gtts", lambda text, language: b"ID3gtts")
    res = client.post("/api/voice/tts", json={"text": "नमस्ते", "language": "hi-IN"})
    assert res.status_code == 200
    assert res.headers.get("x-tts-provider") == "gtts"
    assert res.content == b"ID3gtts"


def test_citation_verifier_drops_foreign_ids():
    facts = {"citation_ids": ["rx-demo-2023-thyronorm", "rx-demo-2024-dose-up"]}
    assert verify_citation_ids(["rx-demo-2024-dose-up", "rx-decoy-dolo"], facts) == ["rx-demo-2024-dose-up"]


def test_zero_getusermedia_and_camera_button():
    banned = ("getUserMedia", "mediaDevices", "capture=")
    scanned = []
    for path in list(ROOT.rglob("*.html")) + list(ROOT.rglob("*.py")) + list(ROOT.rglob("*.js")):
        skip_dirs = {".venv", "venv", "site-packages", ".git", "node_modules", "__pycache__"}
        if skip_dirs.intersection(path.parts):
            continue
        if path.name.startswith("test_"):
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        scanned.append(path)
        for token in banned:
            assert token not in text, f"{token} found in {path}"
        if path.suffix == ".html":
            assert 'type="file"' in text
            assert "camera" not in text.lower() or "Camera capture is not used" in text
    assert scanned


def test_index_has_spotlight_voice_bar_not_chat_bubble(client):
    html = client.get("/").text
    assert "voiceCommandBar" in html
    assert "20-Sec Clinical Brief" in html
    assert "Hold to talk" in html
    assert "हिंदी" in html
    assert "తెలుగు" in html
    assert "chat-bubble" not in html
    assert "getUserMedia" not in html
    assert 'accept="image/*"' in html
    assert 'id="voicePlayer"' in html
    assert 'id="voiceUnlock"' in html
    assert "Replay audio" in html
    assert "unlockAudio" in html
    assert "voiceschanged" in html
    assert "speechSynthesis.resume" in html
    assert "pickVoice" in html
    # Chrome drops utterances if cancel() is followed immediately by speak().
    assert "speechSynthesis.cancel();\n    var u=new SpeechSynthesisUtterance" not in html
    assert "setTimeout(start,80)" in html


def test_browser_tts_prefers_female_voices(client):
    html = client.get("/").text
    for name in ("Neerja", "Heera", "Swara", "Shruti", "Kalpana", "Zira", "Samantha", "Victoria", "Priya"):
        assert name.lower() in html.lower()
    for name in ("David", "Ravi", "Mark", "Prabhat", "Madhur", "Mohan"):
        assert name.lower() in html.lower()
    assert "FEMALE_VOICE_HINTS" in html
    assert "MALE_VOICE_HINTS" in html
    assert "scoreVoice" in html

    from voice_assistant import EDGE_TTS_VOICES, ELEVENLABS_VOICE_ID
    assert ELEVENLABS_VOICE_ID == "21m00Tcm4TlvDq8ikWAM"  # Rachel
    assert EDGE_TTS_VOICES["en-IN"] == "en-IN-NeerjaNeural"
    assert EDGE_TTS_VOICES["hi-IN"] == "hi-IN-SwaraNeural"
    assert EDGE_TTS_VOICES["te-IN"] == "te-IN-ShrutiNeural"

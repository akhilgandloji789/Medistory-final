from copy import deepcopy
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from voice_pipeline.disease_salt_lookup import match_condition, resolve_salt
from voice_pipeline.engine import (
    EDGE_VOICES,
    detect_duplicate_medications,
    iter_voice_query_stream,
    load_patient_clinical_snapshot,
    select_tts_voice_plan,
    split_two_tier_conditions,
)
from voice_pipeline.sentences import split_sentences
from voice_pipeline.snapshot_pin import clear_snapshot_pins, get_pinned_snapshot
from voice_pipeline.host import configure_host
from voice_pipeline.organ_mapping import map_organ_hotspots
from voice_pipeline.router import create_voice_router
from voice_pipeline.search import search_patient_records

PATIENT_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
PATIENT_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"


class FakeResult:
    def __init__(self, data):
        self.data = data


class FakeQuery:
    def __init__(self, store, table):
        self.store = store
        self.table = table
        self.filters = []
        self._limit = None

    def select(self, *_args, **_kwargs):
        return self

    def eq(self, key, value):
        self.filters.append(("eq", key, value))
        return self

    def neq(self, key, value):
        self.filters.append(("neq", key, value))
        return self

    def limit(self, n):
        self._limit = n
        return self

    def execute(self):
        rows = [row for row in self.store.get(self.table, []) if self._match(row)]
        if self._limit is not None:
            rows = rows[: self._limit]
        return FakeResult(deepcopy(rows))

    def _match(self, row):
        for op, key, value in self.filters:
            current = row.get(key)
            if op == "eq" and current != value:
                return False
            if op == "neq" and current == value:
                return False
        return True


class FakeSupabase:
    def __init__(self, store):
        self.store = store

    def table(self, name):
        return FakeQuery(self.store, name)


def _store():
    return {
        "patients": [{"id": PATIENT_A, "full_name": "Raghavendra Rao", "patient_code": "SYN-A"}],
        "medical_facts": [
            {
                "id": "10000000-0000-0000-0000-000000000001",
                "patient_id": PATIENT_A,
                "document_id": "doc-a",
                "category": "diagnosis",
                "name": "Type 2 Diabetes Mellitus",
                "normalized_name": "type 2 diabetes mellitus",
                "event_date": "2016-01-01",
                "verification_status": "verified",
                "source_text": "Type 2 Diabetes Mellitus",
            },
            {
                "id": "10000000-0000-0000-0000-000000000002",
                "patient_id": PATIENT_A,
                "document_id": "doc-a",
                "category": "medication",
                "name": "Metformin",
                "normalized_name": "metformin",
                "dosage": "500 mg",
                "event_date": "2023-05-10",
                "verification_status": "verified",
                "source_text": "Metformin 500 mg",
            },
            {
                "id": "10000000-0000-0000-0000-000000000003",
                "patient_id": PATIENT_A,
                "document_id": "doc-b",
                "category": "medication",
                "name": "Glucophage",
                "normalized_name": "metformin",
                "dosage": "1000 mg",
                "event_date": "2023-05-18",
                "verification_status": "verified",
                "source_text": "Glucophage 1000 mg",
            },
            {
                "id": "10000000-0000-0000-0000-000000000004",
                "patient_id": PATIENT_A,
                "document_id": "doc-a",
                "category": "medication",
                "name": "Thyronorm",
                "normalized_name": "levothyroxine",
                "dosage": "50 mcg",
                "event_date": "2024-03-12",
                "verification_status": "verified",
                "source_text": "Thyronorm 50 mcg",
            },
            {
                "id": "20000000-0000-0000-0000-000000000001",
                "patient_id": PATIENT_B,
                "document_id": "doc-z",
                "category": "diagnosis",
                "name": "Hypertension",
                "normalized_name": "hypertension",
                "verification_status": "verified",
            },
        ],
        "medical_visits": [],
        "discrepancies": [],
        "missing_items": [],
        "medical_documents": [
            {"id": "doc-a", "patient_id": PATIENT_A, "filename": "rx.pdf", "document_date": "2023-05-10"}
        ],
    }


@pytest.fixture()
def fake_host():
    store = _store()
    fake = FakeSupabase(store)
    configure_host(
        get_supabase_admin=lambda: fake,
        generate_structured_json=lambda **_kwargs: (_ for _ in ()).throw(RuntimeError("offline")),
        resolve_citations_server_side=lambda _pid, ids: [{"fact_id": fid} for fid in ids],
    )
    clear_snapshot_pins()
    return fake


def test_disease_to_salt_catalog():
    diabetes = match_condition("diabetes")
    assert diabetes["organ"] == "pancreas"
    assert "metformin" in diabetes["salts"]
    assert resolve_salt("Thyronorm 50 mcg") == "levothyroxine"
    assert match_condition("blood pressure")["organ"] == "heart"


def test_two_tier_separation_and_duplicates():
    facts = _store()["medical_facts"]
    patient_facts = [f for f in facts if f["patient_id"] == PATIENT_A]
    split = split_two_tier_conditions(patient_facts)
    assert split["documented_conditions"][0]["name"] == "Type 2 Diabetes Mellitus"
    assert any(item["normalized_name"] == "levothyroxine" for item in split["medication_indicated_context"])
    dups = detect_duplicate_medications(patient_facts, [])
    assert any(item.get("normalized_name") == "metformin" for item in dups)


def test_search_is_patient_scoped_and_labels_indicated_context(fake_host):
    diabetes = search_patient_records(PATIENT_A, "diabetes")
    assert diabetes["patient_id"] == PATIENT_A
    assert diabetes["llm_used"] is False
    assert any("Diabetes" in item["name"] for item in diabetes["documented_condition"])
    assert all(item.get("fact_id") != "20000000-0000-0000-0000-000000000001" for item in diabetes["matching_records"])

    thyroid = search_patient_records(PATIENT_A, "thyroid")
    assert thyroid["documented_condition"] == []
    assert thyroid["medication_indicated_context"]
    assert all(item["note"] == "no written diagnosis on file" for item in thyroid["medication_indicated_context"])


def test_organ_hotspots_from_extracted_facts():
    facts = [f for f in _store()["medical_facts"] if f["patient_id"] == PATIENT_A]
    hotspots = {row["organ"]: row for row in map_organ_hotspots(facts, detect_duplicate_medications(facts, []))}
    assert hotspots["pancreas"]["tier"] in {"documented", "conflict"}
    assert hotspots["thyroid"]["tier"] == "indicated"


def test_female_tts_voice_plan():
    plan = select_tts_voice_plan("en-IN")
    assert plan["elevenlabs_voice_name"] == "Rachel"
    assert plan["elevenlabs_voice_id"] == "21m00Tcm4TlvDq8ikWAM"
    assert EDGE_VOICES["en-IN"] == "en-IN-NeerjaNeural"
    assert EDGE_VOICES["hi-IN"] == "hi-IN-SwaraNeural"
    assert EDGE_VOICES["te-IN"] == "te-IN-ShrutiNeural"
    assert "neerja" in plan["browser_prefer_female"]
    assert "david" in plan["browser_deprioritize_male"]


def test_standalone_router_search_and_tts_fallback(fake_host, monkeypatch):
    class User:
        id = "doctor-1"
        role = "doctor"
        full_name = "Dr. Meera"

    def current_user():
        return User()

    def verify(patient_id, user):
        if patient_id != PATIENT_A:
            from fastapi import HTTPException

            raise HTTPException(status_code=403, detail="forbidden")
        return {"id": patient_id}

    app = FastAPI()
    app.include_router(
        create_voice_router(get_current_user=current_user, verify_patient_access=verify),
        prefix="/api/voice",
    )
    monkeypatch.setattr("voice_pipeline.engine._elevenlabs_tts", lambda *_a, **_k: None)
    monkeypatch.setattr("voice_pipeline.engine._edge_tts_bytes", lambda *_a, **_k: None)
    monkeypatch.setattr("voice_pipeline.engine._gtts_bytes", lambda *_a, **_k: None)

    with TestClient(app) as client:
        search = client.get(f"/api/voice/search/{PATIENT_A}?q=diabetes")
        assert search.status_code == 200
        assert search.json()["matching_tablets"]
        denied = client.get(f"/api/voice/search/{PATIENT_B}?q=hypertension")
        assert denied.status_code == 403
        tts = client.post("/api/voice/tts", json={"text": "Documented conditions only.", "language": "te-IN"})
        assert tts.status_code == 200
        assert tts.json()["fallback"] == "browser"


def test_sentence_splitter_preserves_decimals_abbreviations_and_danda():
    english = split_sentences("Dr. Meera noted HbA1c is 9.1%. Tab. Metformin continues.")
    assert english == ["Dr. Meera noted HbA1c is 9.1%.", "Tab. Metformin continues."]
    hindi = split_sentences("रोगी को मधुमेह है। मेटफॉर्मिन 500 mg जारी है।")
    assert hindi == ["रोगी को मधुमेह है।", "मेटफॉर्मिन 500 mg जारी है।"]
    questions = split_sentences("Is the dose 500.5 mg? Yes!")
    assert questions == ["Is the dose 500.5 mg?", "Yes!"]


def test_query_stream_emits_sentences_then_verified_citations(fake_host):
    events = list(
        iter_voice_query_stream(
            patient_id=PATIENT_A,
            query_text="what is the documented metformin dose timeline?",
            language="en-IN",
            caller_role="doctor",
            use_gemini=False,
        )
    )
    assert events
    assert all(item["event"] == "sentence" for item in events[:-1])
    done = events[-1]
    assert done["event"] == "done"
    assert done["patient_id"] == PATIENT_A
    cited = set(done["cited_fact_ids"])
    assert "20000000-0000-0000-0000-000000000001" not in cited
    patient_facts = {row["id"] for row in fake_host.store["medical_facts"] if row["patient_id"] == PATIENT_A}
    assert cited <= patient_facts


def test_standalone_query_stream_endpoint(fake_host, monkeypatch):
    class User:
        id = "doctor-1"
        role = "doctor"
        full_name = "Dr. Meera"

    app = FastAPI()
    app.include_router(
        create_voice_router(get_current_user=lambda: User(), verify_patient_access=lambda patient_id, user: {"id": patient_id}),
        prefix="/api/voice",
    )
    monkeypatch.setattr("voice_pipeline.engine.generate_structured_json", lambda **_k: (_ for _ in ()).throw(RuntimeError("offline")))
    with TestClient(app) as client:
        response = client.post(
            "/api/voice/query/stream",
            json={"patient_id": PATIENT_A, "query_text": "show documented conditions", "language": "en-IN"},
        )
        assert response.status_code == 200
        assert "text/event-stream" in response.headers.get("content-type", "")
        body = response.text
        assert "event: sentence" in body
        assert "event: done" in body
        assert "20000000-0000-0000-0000-000000000001" not in body


def test_pinned_snapshot_reuse_and_invalidation(fake_host):
    first = load_patient_clinical_snapshot(PATIENT_A)
    assert first["data_version"] == 1
    pinned = get_pinned_snapshot(PATIENT_A, 1)
    assert pinned is not None
    assert pinned["facts"][0]["id"] == first["facts"][0]["id"]

    fake_host.store["medical_facts"].append(
        {
            "id": "should-not-appear-until-invalidated",
            "patient_id": PATIENT_A,
            "category": "lab",
            "name": "HbA1c",
            "verification_status": "verified",
        }
    )
    reused = load_patient_clinical_snapshot(PATIENT_A)
    assert all(row["id"] != "should-not-appear-until-invalidated" for row in reused["facts"])

    fake_host.store["patients"][0]["data_version"] = 2
    refreshed = load_patient_clinical_snapshot(PATIENT_A)
    assert refreshed["data_version"] == 2
    assert any(row["id"] == "should-not-appear-until-invalidated" for row in refreshed["facts"])
    assert get_pinned_snapshot(PATIENT_A, 1) is None
    assert get_pinned_snapshot(PATIENT_A, 2) is not None

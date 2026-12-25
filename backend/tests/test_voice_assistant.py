from copy import deepcopy
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from app.core.auth import AuthenticatedUser, get_current_user
from app.core.config import get_settings
from app.main import app
from app.services.voice_service import (
    answer_voice_query,
    build_deterministic_engine,
    clear_voice_brief_cache,
    correct_stt_drug_names,
    detect_duplicate_medications,
    get_or_generate_voice_brief,
    route_voice_action,
    split_two_tier_conditions,
    validate_citation_ids,
)

PATIENT_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
PATIENT_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
DOCTOR_ID = "dddddddd-dddd-dddd-dddd-dddddddddddd"
PATIENT_USER_A = "11111111-1111-1111-1111-111111111111"
FACT_DM = "10000000-0000-0000-0000-000000000001"
FACT_MET_500 = "10000000-0000-0000-0000-000000000002"
FACT_MET_1000 = "10000000-0000-0000-0000-000000000003"
FACT_ATORVA_A = "10000000-0000-0000-0000-000000000004"
FACT_ATORVA_B = "10000000-0000-0000-0000-000000000005"
FACT_B_ONLY = "20000000-0000-0000-0000-000000000001"
DOC_A1 = "30000000-0000-0000-0000-000000000001"
DOC_A2 = "30000000-0000-0000-0000-000000000002"
DOC_B1 = "30000000-0000-0000-0000-000000000003"


class FakeResult:
    def __init__(self, data):
        self.data = data


class FakeQuery:
    def __init__(self, store: dict, table: str):
        self.store = store
        self.table = table
        self.filters = []
        self._limit = None
        self._insert = None
        self._delete = False
        self._update = None

    def select(self, *_args, **_kwargs):
        return self

    def eq(self, key, value):
        self.filters.append(("eq", key, value))
        return self

    def neq(self, key, value):
        self.filters.append(("neq", key, value))
        return self

    def in_(self, key, values):
        self.filters.append(("in", key, list(values)))
        return self

    def limit(self, n):
        self._limit = n
        return self

    def order(self, *_args, **_kwargs):
        return self

    def is_(self, *_args, **_kwargs):
        return self

    def ilike(self, key, value):
        self.filters.append(("ilike", key, value))
        return self

    def insert(self, payload):
        self._insert = payload
        return self

    def delete(self):
        self._delete = True
        return self

    def update(self, payload):
        self._update = payload
        return self

    def _match(self, row: dict) -> bool:
        for op, key, value in self.filters:
            current = row.get(key)
            if op == "eq" and current != value:
                return False
            if op == "neq" and current == value:
                return False
            if op == "in" and current not in value:
                return False
            if op == "ilike" and str(current or "").lower() != str(value or "").lower():
                return False
        return True

    def execute(self):
        rows = self.store.setdefault(self.table, [])
        if self._insert is not None:
            payload = self._insert if isinstance(self._insert, list) else [self._insert]
            inserted = []
            for item in payload:
                row = dict(item)
                row.setdefault("id", str(uuid4()))
                rows.append(row)
                inserted.append(row)
            return FakeResult(inserted)
        matched = [row for row in rows if self._match(row)]
        if self._delete:
            self.store[self.table] = [row for row in rows if not self._match(row)]
            return FakeResult(matched)
        if self._update is not None:
            updated = []
            for row in rows:
                if self._match(row):
                    row.update(self._update)
                    updated.append(row)
            return FakeResult(updated)
        if self._limit is not None:
            matched = matched[: self._limit]
        return FakeResult(deepcopy(matched))


class FakeSupabase:
    def __init__(self, store: dict):
        self.store = store

    def table(self, name: str) -> FakeQuery:
        return FakeQuery(self.store, name)


def _seed_store() -> dict:
    return {
        "patients": [
            {"id": PATIENT_A, "profile_id": PATIENT_USER_A, "full_name": "Raghavendra Rao", "patient_code": "SYN-A"},
            {"id": PATIENT_B, "profile_id": "22222222-2222-2222-2222-222222222222", "full_name": "Other Patient", "patient_code": "SYN-B"},
        ],
        "doctor_patient_access": [
            {
                "id": "acc-a",
                "doctor_id": DOCTOR_ID,
                "patient_id": PATIENT_A,
                "status": "active",
                "revoked_at": None,
                "expires_at": None,
            }
        ],
        "medical_documents": [
            {
                "id": DOC_A1,
                "patient_id": PATIENT_A,
                "filename": "rx_a.pdf",
                "hospital_name": "Hospital A",
                "document_date": "2023-05-10",
                "processing_status": "done",
                "created_at": "2023-05-10T00:00:00+00:00",
            },
            {
                "id": DOC_A2,
                "patient_id": PATIENT_A,
                "filename": "rx_b.pdf",
                "hospital_name": "Hospital B",
                "document_date": "2023-05-18",
                "processing_status": "done",
                "created_at": "2023-05-18T00:00:00+00:00",
            },
            {
                "id": DOC_B1,
                "patient_id": PATIENT_B,
                "filename": "other.pdf",
                "hospital_name": "Hospital Z",
                "document_date": "2024-01-01",
                "processing_status": "done",
                "created_at": "2024-01-01T00:00:00+00:00",
            },
        ],
        "medical_facts": [
            {
                "id": FACT_DM,
                "patient_id": PATIENT_A,
                "document_id": DOC_A1,
                "category": "diagnosis",
                "name": "Type 2 Diabetes Mellitus",
                "normalized_name": "type 2 diabetes mellitus",
                "event_date": "2016-01-01",
                "source_page": 1,
                "source_text": "Type 2 Diabetes Mellitus",
                "verification_status": "verified",
                "created_at": "2023-05-10T00:00:00+00:00",
                "document": {"filename": "rx_a.pdf", "hospital_name": "Hospital A", "document_date": "2023-05-10"},
            },
            {
                "id": FACT_MET_500,
                "patient_id": PATIENT_A,
                "document_id": DOC_A1,
                "category": "medication",
                "name": "Metformin",
                "normalized_name": "metformin",
                "dosage": "500 mg",
                "frequency": "twice daily",
                "event_date": "2023-05-10",
                "source_page": 1,
                "source_text": "Metformin 500 mg",
                "verification_status": "verified",
                "created_at": "2023-05-10T00:00:00+00:00",
                "document": {"filename": "rx_a.pdf", "hospital_name": "Hospital A", "document_date": "2023-05-10"},
            },
            {
                "id": FACT_MET_1000,
                "patient_id": PATIENT_A,
                "document_id": DOC_A2,
                "category": "medication",
                "name": "Glucophage",
                "normalized_name": "metformin",
                "dosage": "1000 mg",
                "frequency": "twice daily",
                "event_date": "2023-05-18",
                "source_page": 1,
                "source_text": "Glucophage 1000 mg",
                "verification_status": "unverified",
                "created_at": "2023-05-18T00:00:00+00:00",
                "document": {"filename": "rx_b.pdf", "hospital_name": "Hospital B", "document_date": "2023-05-18"},
            },
            {
                "id": FACT_ATORVA_A,
                "patient_id": PATIENT_A,
                "document_id": DOC_A1,
                "category": "medication",
                "name": "Atorvastatin",
                "normalized_name": "atorvastatin",
                "dosage": "20 mg",
                "frequency": "once nightly",
                "event_date": "2023-05-10",
                "source_page": 1,
                "source_text": "Atorvastatin 20 mg",
                "verification_status": "verified",
                "created_at": "2023-05-10T00:00:00+00:00",
                "document": {"filename": "rx_a.pdf", "hospital_name": "Hospital A", "document_date": "2023-05-10"},
            },
            {
                "id": FACT_ATORVA_B,
                "patient_id": PATIENT_A,
                "document_id": DOC_A2,
                "category": "medication",
                "name": "Atorvastatin",
                "normalized_name": "atorvastatin",
                "dosage": "20 mg",
                "frequency": "once nightly",
                "event_date": "2023-05-18",
                "source_page": 1,
                "source_text": "Atorvastatin 20 mg",
                "verification_status": "verified",
                "created_at": "2023-05-18T00:00:00+00:00",
                "document": {"filename": "rx_b.pdf", "hospital_name": "Hospital B", "document_date": "2023-05-18"},
            },
            {
                "id": FACT_B_ONLY,
                "patient_id": PATIENT_B,
                "document_id": DOC_B1,
                "category": "diagnosis",
                "name": "Hypertension",
                "normalized_name": "hypertension",
                "event_date": "2024-01-01",
                "source_page": 1,
                "source_text": "Hypertension",
                "verification_status": "verified",
                "created_at": "2024-01-01T00:00:00+00:00",
            },
        ],
        "medical_visits": [
            {
                "id": "visit-a",
                "patient_id": PATIENT_A,
                "document_id": DOC_A1,
                "hospital_name": "Hospital A",
                "visit_type": "outpatient",
                "visit_date": "2023-05-10",
                "created_at": "2023-05-10T00:00:00+00:00",
            }
        ],
        "discrepancies": [
            {
                "id": "disc-a",
                "patient_id": PATIENT_A,
                "type": "overlapping_medication_dose",
                "severity": "high",
                "fact_a_id": FACT_MET_500,
                "fact_b_id": FACT_MET_1000,
                "explanation": "Overlapping metformin dosage discrepancy.",
                "status": "open",
                "created_at": "2023-05-18T00:00:00+00:00",
            }
        ],
        "missing_items": [
            {
                "id": "miss-a",
                "patient_id": PATIENT_A,
                "type": "referenced_document_not_found",
                "description": "External lab report not found in uploaded records.",
                "priority": "medium",
                "status": "open",
                "created_at": "2023-05-18T00:00:00+00:00",
            }
        ],
        "patient_summaries": [],
        "audit_logs": [],
    }


@pytest.fixture()
def fake_sb(monkeypatch):
    store = _seed_store()
    fake = FakeSupabase(store)
    for target in (
        "app.core.auth.get_supabase_admin",
        "app.core.access.get_supabase_admin",
        "app.core.audit.get_supabase_admin",
        "app.services.voice_service.get_supabase_admin",
        "app.services.chat_service.get_supabase_admin",
    ):
        monkeypatch.setattr(target, lambda fake=fake: fake)
    clear_voice_brief_cache()
    from voice_pipeline.snapshot_pin import clear_snapshot_pins

    clear_snapshot_pins()
    get_settings.cache_clear()
    yield fake
    clear_voice_brief_cache()
    clear_snapshot_pins()
    app.dependency_overrides.clear()
    get_settings.cache_clear()


@pytest.fixture()
def doctor_user():
    return AuthenticatedUser(
        id=DOCTOR_ID,
        email="dr.meera@medistory-demo.org",
        role="doctor",
        full_name="Dr. Meera",
        specialty="Medicine",
        is_active=True,
    )


@pytest.fixture()
def patient_user():
    return AuthenticatedUser(
        id=PATIENT_USER_A,
        email="raghavendra@medistory-demo.org",
        role="patient",
        full_name="Raghavendra Rao",
        specialty=None,
        is_active=True,
    )


@pytest.fixture()
def client(fake_sb, doctor_user):
    app.dependency_overrides[get_current_user] = lambda: doctor_user
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def _patient_a_facts(fake_sb):
    return [f for f in fake_sb.store["medical_facts"] if f["patient_id"] == PATIENT_A]


def test_two_tier_condition_separation_never_treats_medication_as_diagnosis():
    facts = [
        {
            "id": FACT_DM,
            "category": "diagnosis",
            "name": "Type 2 Diabetes Mellitus",
            "normalized_name": "type 2 diabetes mellitus",
            "verification_status": "verified",
            "source_text": "Type 2 Diabetes Mellitus",
            "event_date": "2016-01-01",
        },
        {
            "id": FACT_MET_500,
            "category": "medication",
            "name": "Metformin",
            "normalized_name": "metformin",
            "dosage": "500 mg",
        },
        {
            "id": FACT_ATORVA_A,
            "category": "medication",
            "name": "Atorvastatin",
            "normalized_name": "atorvastatin",
            "dosage": "20 mg",
        },
    ]
    split = split_two_tier_conditions(facts)
    documented_names = [d["name"] for d in split["documented_conditions"]]
    indicated_meds = [d["medication"] for d in split["medication_indicated_context"]]
    assert documented_names == ["Type 2 Diabetes Mellitus"]
    assert "Metformin" in indicated_meds
    assert "Atorvastatin" in indicated_meds
    assert all(item["tier"] == "documented_condition" for item in split["documented_conditions"])
    assert all(item["tier"] == "medication_indicated_context" for item in split["medication_indicated_context"])
    assert all("not a confirmed diagnosis" in item["statement"] for item in split["medication_indicated_context"])
    assert "Hypertension" not in documented_names


def test_two_tier_medication_only_does_not_invent_documented_condition():
    facts = [
        {
            "id": FACT_MET_500,
            "category": "medication",
            "name": "Metformin",
            "normalized_name": "metformin",
        }
    ]
    split = split_two_tier_conditions(facts)
    assert split["documented_conditions"] == []
    assert split["medication_indicated_context"][0]["normalized_name"] == "metformin"
    assert split["medication_indicated_context"][0]["matching_documented_condition"] is False


def test_duplicate_same_salt_medication_detection():
    facts = [
        {
            "id": FACT_ATORVA_A,
            "category": "medication",
            "name": "Atorvastatin",
            "normalized_name": "atorvastatin",
            "dosage": "20 mg",
            "frequency": "once nightly",
            "event_date": "2023-05-10",
            "document_id": DOC_A1,
        },
        {
            "id": FACT_ATORVA_B,
            "category": "medication",
            "name": "Atorvastatin",
            "normalized_name": "atorvastatin",
            "dosage": "20 mg",
            "frequency": "once nightly",
            "event_date": "2023-05-18",
            "document_id": DOC_A2,
        },
        {
            "id": FACT_MET_500,
            "category": "medication",
            "name": "Metformin",
            "normalized_name": "metformin",
            "dosage": "500 mg",
            "frequency": "twice daily",
            "event_date": "2023-05-10",
            "document_id": DOC_A1,
        },
        {
            "id": FACT_MET_1000,
            "category": "medication",
            "name": "Glucophage",
            "normalized_name": "metformin",
            "dosage": "1000 mg",
            "frequency": "twice daily",
            "event_date": "2023-05-18",
            "document_id": DOC_A2,
        },
    ]
    discrepancies = [
        {
            "id": "disc-a",
            "type": "overlapping_medication_dose",
            "status": "open",
            "fact_a_id": FACT_MET_500,
            "fact_b_id": FACT_MET_1000,
            "explanation": "Overlapping metformin dosage discrepancy.",
            "severity": "high",
        }
    ]
    conflicts = detect_duplicate_medications(facts, discrepancies)
    types = {c["type"] for c in conflicts}
    assert "duplicate_active_medication" in types
    assert "same_salt_dose_conflict" in types
    assert "overlapping_medication_dose" in types
    salts = {c.get("normalized_name") for c in conflicts if c.get("normalized_name")}
    assert "atorvastatin" in salts
    assert "metformin" in salts


def test_citation_validation_drops_foreign_and_unknown_ids(fake_sb):
    facts = _patient_a_facts(fake_sb)
    valid = validate_citation_ids([FACT_DM, FACT_B_ONLY, "not-a-real-id", FACT_MET_500], facts)
    assert valid == [FACT_DM, FACT_MET_500]
    assert FACT_B_ONLY not in valid


def test_stt_fuzzy_corrector_uses_patient_medication_list(fake_sb):
    facts = _patient_a_facts(fake_sb)
    result = correct_stt_drug_names("what is the dose of metfromin", facts)
    assert "metformin" in result["corrected_query"].lower() or "Metformin" in result["corrected_query"]
    assert result["corrections"]
    foreign = correct_stt_drug_names("what about warfarinn", facts)
    assert foreign["corrections"] == []


def test_voice_action_router_zero_llm_navigation():
    assert route_voice_action("please open reports", "en-IN")["action"] == "open_reports"
    assert route_voice_action("how to upload a report", "en-IN")["action"] == "guide_upload"
    assert route_voice_action("read verified rx", "en-IN")["action"] == "read_verified_rx"
    assert route_voice_action("show timeline", "en-IN")["action"] == "ask_timeline"
    switched = route_voice_action("switch to hindi", "en-IN")
    assert switched["action"] == "switch_language"
    assert switched["target_language"] == "hi-IN"
    assert route_voice_action("what dose of metformin is documented?", "en-IN") is None


def test_brief_cache_keyed_by_patient_timestamp_language(fake_sb, monkeypatch):
    calls = {"n": 0}

    def boom(**_kwargs):
        calls["n"] += 1
        raise RuntimeError("gemini unavailable")

    monkeypatch.setattr("app.services.voice_service.generate_structured_json", boom)
    first = get_or_generate_voice_brief(PATIENT_A, "en-IN", use_gemini=True)
    second = get_or_generate_voice_brief(PATIENT_A, "en-IN", use_gemini=True)
    hindi = get_or_generate_voice_brief(PATIENT_A, "hi-IN", use_gemini=True)
    assert first["cached"] is False
    assert second["cached"] is True
    assert first["cache_key"]["patient_id"] == PATIENT_A
    assert first["cache_key"]["language"] == "en-IN"
    assert first["cache_key"]["latest_fact_timestamp"]
    assert hindi["cached"] is False
    assert hindi["language"] == "hi-IN"
    assert calls["n"] >= 1
    assert first["documented_conditions"]
    assert first["medication_indicated_context"]
    assert first["recent_dose_changes"]
    assert first["alerts"]


def test_query_falls_back_when_gemini_unavailable(fake_sb, monkeypatch):
    monkeypatch.setattr(
        "app.services.voice_service.generate_structured_json",
        lambda **_kwargs: (_ for _ in ()).throw(RuntimeError("rate limited")),
    )
    result = answer_voice_query(
        patient_id=PATIENT_A,
        query_text="what conditions are documented?",
        language="en-IN",
        caller_role="doctor",
        use_gemini=True,
    )
    assert result["fallback"] is True
    assert result["llm_used"] is False
    assert "Type 2 Diabetes Mellitus" in result["answer_text"]
    assert "not a diagnosis" in result["answer_text"].lower()
    assert FACT_B_ONLY not in result["cited_fact_ids"]


def test_query_citation_validation_rejects_invented_ids(fake_sb, monkeypatch):
    class Parsed:
        answer_text = "Metformin is documented."
        cited_fact_ids = [FACT_B_ONLY, "ffffffff-ffff-ffff-ffff-ffffffffffff"]
        uncertainty_statement = ""

    monkeypatch.setattr(
        "app.services.voice_service.generate_structured_json",
        lambda **_kwargs: (Parsed(), "gemini-test"),
    )
    result = answer_voice_query(
        patient_id=PATIENT_A,
        query_text="which glucose medicine is documented?",
        language="en-IN",
        caller_role="doctor",
        use_gemini=True,
    )
    assert FACT_B_ONLY not in result["cited_fact_ids"]
    assert result["fallback"] is True
    assert all(cid != FACT_B_ONLY for cid in result["cited_fact_ids"])


def test_openapi_lists_mounted_voice_routes():
    paths = app.openapi().get("paths") or {}
    assert "/api/voice/search/{patient_id}" in paths
    assert "/api/voice/query" in paths
    assert "/api/voice/query/stream" in paths
    assert "/api/voice/tts" in paths
    assert "/api/voice/brief/{patient_id}" in paths
    assert "/api/voice/snapshot/{patient_id}" in paths


def test_unauthenticated_voice_endpoints_return_401(fake_sb):
    app.dependency_overrides.clear()
    with TestClient(app) as bare:
        assert bare.get(f"/api/voice/brief/{PATIENT_A}").status_code == 401
        assert bare.post("/api/voice/query", json={"patient_id": PATIENT_A, "query_text": "hello", "language": "en-IN"}).status_code == 401
        assert bare.post("/api/voice/tts", json={"text": "hello", "language": "en-IN"}).status_code == 401
        assert bare.post("/api/voice/query/stream", json={"patient_id": PATIENT_A, "query_text": "hello", "language": "en-IN"}).status_code == 401
        assert bare.get(f"/api/voice/search/{PATIENT_A}?q=diabetes").status_code == 401


def test_doctor_cannot_access_unassigned_patient(client):
    denied = client.get(f"/api/voice/brief/{PATIENT_B}")
    assert denied.status_code == 403
    denied_q = client.post(
        "/api/voice/query",
        json={"patient_id": PATIENT_B, "query_text": "show documented conditions", "language": "en-IN"},
    )
    assert denied_q.status_code == 403


def test_patient_cannot_access_another_patients_voice_record(fake_sb, patient_user):
    app.dependency_overrides[get_current_user] = lambda: patient_user
    with TestClient(app) as patient_client:
        own = patient_client.get(f"/api/voice/brief/{PATIENT_A}?language=en-IN")
        other = patient_client.get(f"/api/voice/brief/{PATIENT_B}?language=en-IN")
        assert own.status_code == 200
        assert other.status_code == 403
        leaked = patient_client.post(
            "/api/voice/query",
            json={"patient_id": PATIENT_B, "query_text": "open reports", "language": "en-IN"},
        )
        assert leaked.status_code == 403


def test_voice_brief_and_query_endpoints_are_patient_scoped(client, monkeypatch):
    monkeypatch.setattr(
        "app.services.voice_service.generate_structured_json",
        lambda **_kwargs: (_ for _ in ()).throw(RuntimeError("offline")),
    )
    brief = client.get(f"/api/voice/brief/{PATIENT_A}?language=en-IN")
    assert brief.status_code == 200
    body = brief.json()
    assert body["patient_id"] == PATIENT_A
    documented = [d["name"] for d in body["documented_conditions"]]
    assert "Type 2 Diabetes Mellitus" in documented
    assert "Hypertension" not in documented
    assert body["medication_indicated_context"]
    cited = set(body["cited_fact_ids"])
    assert FACT_B_ONLY not in cited

    action = client.post(
        "/api/voice/query",
        json={"patient_id": PATIENT_A, "query_text": "open reports", "language": "en-IN"},
    )
    assert action.status_code == 200
    action_body = action.json()
    assert action_body["action"] == "open_reports"
    assert action_body["llm_used"] is False

    query = client.post(
        "/voice/query",
        json={"patient_id": PATIENT_A, "query_text": "what is the documented metformin dose timeline?", "language": "en-IN"},
    )
    assert query.status_code == 200
    qbody = query.json()
    assert qbody["patient_id"] == PATIENT_A
    assert FACT_B_ONLY not in qbody["cited_fact_ids"]
    assert qbody["duplicate_medications"]


def test_tts_fallback_json_when_providers_unavailable(client, monkeypatch):
    monkeypatch.setattr("app.services.voice_service._elevenlabs_tts", lambda *_args, **_kwargs: None)
    monkeypatch.setattr("app.services.voice_service._edge_tts_bytes", lambda *_args, **_kwargs: None)
    monkeypatch.setattr("app.services.voice_service._gtts_bytes", lambda *_args, **_kwargs: None)
    resp = client.post("/api/voice/tts", json={"text": "Documented conditions only.", "language": "te-IN"})
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("application/json")
    data = resp.json()
    assert data == {"fallback": "browser", "text": "Documented conditions only.", "language": "te-IN"}


def test_tts_streams_mpeg_when_provider_returns_audio(client, monkeypatch):
    monkeypatch.setattr("app.services.voice_service._elevenlabs_tts", lambda *_args, **_kwargs: b"ID3fake-mp3")
    resp = client.post("/api/voice/tts", json={"text": "Handoff text", "language": "en-IN"})
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("audio/mpeg")
    assert resp.content == b"ID3fake-mp3"


def test_engine_includes_alerts_and_dose_changes(fake_sb):
    snapshot = {
        "facts": _patient_a_facts(fake_sb),
        "visits": fake_sb.store["medical_visits"],
        "discrepancies": fake_sb.store["discrepancies"],
        "missing_items": fake_sb.store["missing_items"],
        "documents": [d for d in fake_sb.store["medical_documents"] if d["patient_id"] == PATIENT_A],
    }
    engine = build_deterministic_engine(snapshot)
    assert engine["dose_changes"]
    assert any(a["kind"] == "missing_history" for a in engine["alerts"])
    assert any(a["kind"] == "unverified_fact" for a in engine["alerts"])
    assert any(a["kind"] == "discrepancy" for a in engine["alerts"])
    assert engine["organ_hotspots"]


def test_disease_to_tablet_lookup_and_two_tier_search(client, fake_sb):
    diabetes = client.get(f"/api/voice/search/{PATIENT_A}?q=diabetes")
    assert diabetes.status_code == 200
    body = diabetes.json()
    assert body["patient_id"] == PATIENT_A
    assert body["llm_used"] is False
    documented = [item["name"] for item in body["documented_condition"]]
    assert any("Diabetes" in name for name in documented)
    tablets = [item["name"] for item in body["matching_tablets"]]
    assert any("Metformin" in name or "Glucophage" in name for name in tablets)
    assert FACT_B_ONLY not in [item.get("fact_id") for item in body["matching_records"]]

    thyroid = client.get(f"/api/voice/search/{PATIENT_A}?q=thyroid")
    assert thyroid.status_code == 200
    thyroid_body = thyroid.json()
    assert thyroid_body["documented_condition"] == []
    assert thyroid_body["matched_condition"]["organ"] == "thyroid"
    assert all(item.get("normalized_name") != "metformin" for item in thyroid_body.get("same_salt_duplicates") or [])
    assert "metformin" not in (thyroid_body.get("answer_text") or "").lower()

    fake_sb.store["medical_facts"].append(
        {
            "id": "10000000-0000-0000-0000-000000000099",
            "patient_id": PATIENT_A,
            "document_id": DOC_A1,
            "category": "medication",
            "name": "Thyronorm",
            "normalized_name": "levothyroxine",
            "dosage": "50 mcg",
            "event_date": "2023-05-10",
            "source_page": 1,
            "source_text": "Thyronorm 50 mcg",
            "verification_status": "verified",
            "created_at": "2023-05-10T00:00:00+00:00",
        }
    )
    fake_sb.store["patients"][0]["data_version"] = 2
    indicated = client.get(f"/api/voice/search/{PATIENT_A}?q=thyroid").json()
    assert indicated["documented_condition"] == []
    assert indicated["medication_indicated_context"]
    assert all(item["note"] == "no written diagnosis on file" for item in indicated["medication_indicated_context"])
    assert "no written diagnosis on file" in indicated["answer_text"]


def test_search_is_strictly_patient_scoped(client, fake_sb, patient_user):
    denied = client.get(f"/api/voice/search/{PATIENT_B}?q=hypertension")
    assert denied.status_code == 403
    app.dependency_overrides[get_current_user] = lambda: patient_user
    with TestClient(app) as patient_client:
        own = patient_client.get(f"/api/voice/search/{PATIENT_A}?q=diabetes")
        other = patient_client.get(f"/api/voice/search/{PATIENT_B}?q=hypertension")
        assert own.status_code == 200
        assert other.status_code == 403
        leaked_ids = [item.get("fact_id") for item in own.json()["matching_records"]]
        assert FACT_B_ONLY not in leaked_ids


def test_query_wires_deterministic_search(client, monkeypatch):
    monkeypatch.setattr(
        "app.services.voice_service.generate_structured_json",
        lambda **_kwargs: (_ for _ in ()).throw(RuntimeError("gemini should not run")),
    )
    resp = client.post(
        "/api/voice/query",
        json={"patient_id": PATIENT_A, "query_text": "diabetes", "language": "en-IN"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["llm_used"] is False
    assert body["search"]["matching_tablets"]
    assert "Documented Condition" in body["answer_text"] or "Diabetes" in body["answer_text"]


def test_female_tts_voice_selection_plan():
    from app.services.voice_service import EDGE_VOICES, select_tts_voice_plan

    plan = select_tts_voice_plan("en-IN")
    assert plan["elevenlabs_voice_name"] == "Rachel"
    assert plan["elevenlabs_voice_id"] == "21m00Tcm4TlvDq8ikWAM"
    assert plan["elevenlabs_model"] == "eleven_flash_v2_5"
    assert plan["gender"] == "female"
    assert EDGE_VOICES["en-IN"] == "en-IN-NeerjaNeural"
    assert EDGE_VOICES["hi-IN"] == "hi-IN-SwaraNeural"
    assert EDGE_VOICES["te-IN"] == "te-IN-ShrutiNeural"
    assert "neerja" in plan["browser_prefer_female"]
    assert "david" in plan["browser_deprioritize_male"]


def _sample_prescription_pdf() -> bytes:
    import pymupdf

    doc = pymupdf.open()
    page = doc.new_page()
    text = (
        "SYNTHETIC REPORT\n"
        "Patient: Raghavendra Rao\n"
        "Hospital A\n"
        "Document Date: 2024-03-12\n"
        "Diagnosis: Hypothyroidism\n"
        "Rx:\n"
        "Thyronorm 50 mcg\n"
        "Telma 40 mg\n"
        "Glycomet 500 mg\n"
        "TSH 8.2 mIU/L\n"
        "Creatinine 1.1 mg/dL\n"
    )
    page.insert_text((72, 72), text)
    payload = doc.tobytes()
    doc.close()
    return payload


class FakeStorageBucket:
    def __init__(self, files: dict):
        self.files = files

    def download(self, path):
        return self.files[path]


class FakeStorage:
    def __init__(self, files: dict):
        self.files = files

    def from_(self, _bucket):
        return FakeStorageBucket(self.files)


def test_end_to_end_sample_pdf_extraction_timeline_and_organs(fake_sb, monkeypatch):
    from app.services.organ_mapping import map_organ_hotspots
    from app.services.pdf_pipeline import process_document_sync

    pdf_bytes = _sample_prescription_pdf()
    doc_id = "30000000-0000-0000-0000-000000000077"
    storage_path = f"{PATIENT_A}/{doc_id}.pdf"
    fake_sb.storage = FakeStorage({storage_path: pdf_bytes})
    fake_sb.store.setdefault("document_pages", [])
    fake_sb.store["medical_documents"].append(
        {
            "id": doc_id,
            "patient_id": PATIENT_A,
            "filename": "sample_rx_2024.pdf",
            "storage_path": storage_path,
            "hospital_name": None,
            "document_date": None,
            "processing_status": "uploaded",
            "created_at": "2024-03-12T00:00:00+00:00",
        }
    )

    monkeypatch.setattr("app.services.pdf_pipeline.get_supabase_admin", lambda: fake_sb)
    monkeypatch.setattr("app.services.analyzers.get_supabase_admin", lambda: fake_sb)
    monkeypatch.setattr(
        "app.services.pdf_pipeline.run_deterministic_analyzers",
        lambda *_args, **_kwargs: {"discrepancies_detected": 0, "missing_detected": 0},
    )
    monkeypatch.setattr(
        "app.services.pdf_pipeline.build_and_store_patient_dossier",
        lambda *_args, **_kwargs: None,
    )
    monkeypatch.setattr("app.services.pdf_pipeline.write_audit_log", lambda **_kwargs: None)
    monkeypatch.setattr(
        "app.services.pdf_pipeline.generate_structured_json",
        lambda **_kwargs: (_ for _ in ()).throw(RuntimeError("gemini unavailable")),
    )

    result = process_document_sync(document_id=doc_id, actor_id=DOCTOR_ID, confirm_identity=True)
    assert result["facts_count"] >= 3
    stored_doc = next(d for d in fake_sb.store["medical_documents"] if d["id"] == doc_id)
    assert stored_doc["document_date"] == "2024-03-12"
    extracted = [f for f in fake_sb.store["medical_facts"] if f.get("document_id") == doc_id]
    assert extracted
    assert all(f.get("event_date") == "2024-03-12" for f in extracted)
    names = " ".join((f.get("name") or "").lower() for f in extracted)
    assert "hypothyroid" in names
    assert "thyronorm" in names or "levothyroxine" in names
    diagnoses = [f for f in extracted if f.get("category") == "diagnosis"]
    meds = [f for f in extracted if f.get("category") == "medication"]
    assert diagnoses
    assert meds
    hotspots = {row["organ"]: row for row in map_organ_hotspots(extracted, [])}
    assert hotspots["thyroid"]["tier"] == "documented"
    assert hotspots["thyroid"]["ring"] == "solid_cobalt"
    assert hotspots["pancreas"]["tier"] in {"indicated", "documented"}
    assert hotspots["heart"]["tier"] in {"indicated", "documented"}


def test_query_stream_sse_sequence_and_citation_verification(client, monkeypatch):
    monkeypatch.setattr(
        "app.services.voice_service.generate_structured_json",
        lambda **_kwargs: (_ for _ in ()).throw(RuntimeError("offline")),
    )
    response = client.post(
        "/api/voice/query/stream",
        json={"patient_id": PATIENT_A, "query_text": "what is the documented metformin dose timeline?", "language": "en-IN"},
    )
    assert response.status_code == 200
    assert "text/event-stream" in response.headers.get("content-type", "")
    body = response.text
    assert "event: sentence" in body
    assert "event: done" in body
    assert FACT_B_ONLY not in body
    assert "cited_fact_ids" in body


def test_image_upload_coerces_to_pdf():
    import pymupdf

    from app.routers.documents import coerce_upload_to_pdf

    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 40, 40), 1)
    png = pix.tobytes("png")
    pdf = coerce_upload_to_pdf(png)
    assert pdf[:4] == b"%PDF"

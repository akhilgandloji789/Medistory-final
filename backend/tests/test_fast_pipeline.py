from copy import deepcopy
from uuid import uuid4

import pytest

from app.routers.documents import store_patient_pdf
from app.services.pdf_pipeline import process_document_sync
from app.services.voice_service import (
    clear_voice_brief_cache,
    get_or_generate_voice_brief,
    load_patient_clinical_snapshot,
)

PATIENT_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
DOC_EXISTING = "30000000-0000-0000-0000-000000000001"
FACT_KEEP = "10000000-0000-0000-0000-000000000001"


class FakeResult:
    def __init__(self, data):
        self.data = data


class FakeQuery:
    def __init__(self, store, table):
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

    def limit(self, n):
        self._limit = n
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

    def _match(self, row):
        for op, key, value in self.filters:
            current = row.get(key)
            if op == "eq" and current != value:
                return False
            if op == "neq" and current == value:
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


class FakeRpc:
    def __init__(self, parent, name, params):
        self.parent = parent
        self.name = name
        self.params = params

    def execute(self):
        self.parent.rpc_calls.append((self.name, self.params))
        if self.name == "get_patient_snapshot" and self.parent.snapshot_payload is not None:
            return FakeResult(self.parent.snapshot_payload)
        raise RuntimeError(f"RPC {self.name} unavailable")


class FakeSupabase:
    def __init__(self, store, snapshot_payload=None):
        self.store = store
        self.snapshot_payload = snapshot_payload
        self.rpc_calls = []
        self.storage = self

    def table(self, name):
        return FakeQuery(self.store, name)

    def rpc(self, name, params):
        return FakeRpc(self, name, params)

    def from_(self, _bucket):
        return self

    def download(self, _path):
        raise RuntimeError("download failed")

    def upload(self, **_kwargs):
        return {"path": "ok"}


def _store():
    return {
        "patients": [
            {
                "id": PATIENT_A,
                "full_name": "Raghavendra Rao",
                "patient_code": "SYN-A",
                "data_version": 3,
            }
        ],
        "medical_documents": [
            {
                "id": DOC_EXISTING,
                "patient_id": PATIENT_A,
                "filename": "rx.pdf",
                "file_hash": "abc",
                "storage_path": f"{PATIENT_A}/{DOC_EXISTING}.pdf",
                "processing_status": "done",
                "created_at": "2023-05-10T00:00:00+00:00",
            }
        ],
        "medical_facts": [
            {
                "id": FACT_KEEP,
                "patient_id": PATIENT_A,
                "document_id": DOC_EXISTING,
                "category": "diagnosis",
                "name": "Type 2 Diabetes Mellitus",
                "normalized_name": "type 2 diabetes mellitus",
                "event_date": "2016-01-01",
                "verification_status": "verified",
                "source_text": "Type 2 Diabetes Mellitus",
                "created_at": "2023-05-10T00:00:00+00:00",
            }
        ],
        "medical_visits": [],
        "document_pages": [],
        "discrepancies": [],
        "missing_items": [],
        "patient_summaries": [],
    }


@pytest.fixture()
def fake_sb(monkeypatch):
    store = _store()
    fake = FakeSupabase(store)
    monkeypatch.setattr("app.core.auth.get_supabase_admin", lambda: fake)
    monkeypatch.setattr("app.services.voice_service.get_supabase_admin", lambda: fake)
    monkeypatch.setattr("app.services.pdf_pipeline.get_supabase_admin", lambda: fake)
    clear_voice_brief_cache()
    from voice_pipeline.snapshot_pin import clear_snapshot_pins

    clear_snapshot_pins()
    yield fake
    clear_voice_brief_cache()
    clear_snapshot_pins()


def test_duplicate_upload_returns_existing_document(fake_sb, monkeypatch):
    pdf_bytes = b"%PDF-1.4 duplicate-bytes"
    import hashlib

    digest = hashlib.sha256(pdf_bytes).hexdigest()
    fake_sb.store["medical_documents"][0]["file_hash"] = digest

    monkeypatch.setattr("app.routers.documents.coerce_upload_to_pdf", lambda raw: raw)
    monkeypatch.setattr("app.routers.documents.get_supabase_admin", lambda: fake_sb)

    class DummyPdf:
        page_count = 1

        def close(self):
            return None

    monkeypatch.setattr("app.routers.documents.pymupdf.open", lambda **_kwargs: DummyPdf())

    class Req:
        pass

    result = store_patient_pdf(
        patient_id=PATIENT_A,
        actor_id="doctor",
        raw_bytes=pdf_bytes,
        filename="rx.pdf",
        request=Req(),
    )
    assert result["id"] == DOC_EXISTING
    assert result["duplicate"] is True
    assert len(fake_sb.store["medical_documents"]) == 1


def test_extraction_failure_does_not_delete_existing_facts(fake_sb, monkeypatch):
    monkeypatch.setattr("app.services.pdf_pipeline.write_audit_log", lambda **_kwargs: None)
    with pytest.raises(Exception):
        process_document_sync(document_id=DOC_EXISTING, actor_id="doctor", confirm_identity=True)
    remaining = [row for row in fake_sb.store["medical_facts"] if row["id"] == FACT_KEEP]
    assert remaining, "existing facts must survive a failed extraction"
    assert fake_sb.store["medical_documents"][0]["processing_status"] == "failed"


def test_snapshot_rpc_and_fallback(fake_sb):
    fallback = load_patient_clinical_snapshot(PATIENT_A)
    assert fallback["facts"][0]["id"] == FACT_KEEP
    assert fake_sb.rpc_calls and fake_sb.rpc_calls[0][0] == "get_patient_snapshot"

    fake_sb.store["patients"][0]["data_version"] = 9
    fake_sb.snapshot_payload = {
        "patient": {"id": PATIENT_A, "full_name": "Raghavendra Rao", "data_version": 9},
        "facts": [{"id": "rpc-fact", "patient_id": PATIENT_A, "name": "RPC Fact"}],
        "visits": [],
        "discrepancies": [],
        "missing_items": [],
        "documents": [],
        "data_version": 9,
    }
    rpc_snapshot = load_patient_clinical_snapshot(PATIENT_A)
    assert rpc_snapshot["facts"][0]["id"] == "rpc-fact"
    assert rpc_snapshot["data_version"] == 9


def test_pinned_snapshot_reused_until_data_version_changes(fake_sb):
    from voice_pipeline.snapshot_pin import get_pinned_snapshot

    first = load_patient_clinical_snapshot(PATIENT_A)
    assert first["data_version"] == 3
    fake_sb.store["medical_facts"].append(
        {
            "id": "late-fact",
            "patient_id": PATIENT_A,
            "document_id": DOC_EXISTING,
            "category": "lab",
            "name": "HbA1c",
            "verification_status": "verified",
        }
    )
    reused = load_patient_clinical_snapshot(PATIENT_A)
    assert all(row["id"] != "late-fact" for row in reused["facts"])
    assert get_pinned_snapshot(PATIENT_A, 3) is not None

    fake_sb.store["patients"][0]["data_version"] = 4
    refreshed = load_patient_clinical_snapshot(PATIENT_A)
    assert refreshed["data_version"] == 4
    assert any(row["id"] == "late-fact" for row in refreshed["facts"])


def test_data_version_invalidates_voice_brief_cache(fake_sb, monkeypatch):
    monkeypatch.setattr(
        "app.services.voice_service.generate_structured_json",
        lambda **_kwargs: (_ for _ in ()).throw(RuntimeError("offline")),
    )
    first = get_or_generate_voice_brief(PATIENT_A, "en-IN", use_gemini=False)
    second = get_or_generate_voice_brief(PATIENT_A, "en-IN", use_gemini=False)
    assert first["cached"] is False
    assert second["cached"] is True

    fake_sb.store["patients"][0]["data_version"] = 4
    third = get_or_generate_voice_brief(PATIENT_A, "en-IN", use_gemini=False)
    assert third["cached"] is False
    assert "v4" in (third.get("cache_key") or {}).get("latest_fact_timestamp", "")

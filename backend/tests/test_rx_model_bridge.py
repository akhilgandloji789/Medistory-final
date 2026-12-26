"""GPU-less tests for the optional prescription-model bridge."""

from __future__ import annotations

import io
from copy import deepcopy
from uuid import uuid4

import pymupdf
import pytest
from PIL import Image

from app.core.config import get_settings
from app.services.pdf_pipeline import process_document_sync
from app.services.rx_fact_mapper import map_medications_to_fact_rows, normalize_strength
from app.services.rx_model_client import predict_prescription_image, rx_model_configured

PATIENT_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
PATIENT_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
DOC_A = "30000000-0000-0000-0000-0000000000aa"
DOC_B = "30000000-0000-0000-0000-0000000000bb"
FACT_B = "20000000-0000-0000-0000-0000000000bb"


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
    def execute(self):
        raise RuntimeError("RPC unavailable")


class FakeSupabase:
    def __init__(self, store, files):
        self.store = store
        self.files = files
        self.storage = self

    def table(self, name):
        return FakeQuery(self.store, name)

    def rpc(self, _name, _params):
        return FakeRpc()

    def from_(self, _bucket):
        return self

    def download(self, path):
        return self.files[path]


def _png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (240, 120), "white").save(buf, format="PNG")
    return buf.getvalue()


def _image_pdf_bytes() -> bytes:
    image_doc = pymupdf.open(stream=_png_bytes(), filetype="png")
    pdf_bytes = image_doc.convert_to_pdf()
    image_doc.close()
    return pdf_bytes


def _typed_pdf_bytes() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text(
        (72, 72),
        "Discharge summary. Patient Name: Raghavendra Rao. "
        "Known case of hypertension. Tab Telma 40mg once daily. "
        "HbA1c 7.2 %. Follow up after 2 weeks at City Hospital.",
    )
    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


def _store(image_pdf: bytes, typed_pdf: bytes):
    return {
        "patients": [
            {"id": PATIENT_A, "full_name": "Raghavendra Rao", "date_of_birth": "1958-01-01"},
            {"id": PATIENT_B, "full_name": "Patient Beta", "date_of_birth": "1970-01-01"},
        ],
        "medical_documents": [
            {
                "id": DOC_A,
                "patient_id": PATIENT_A,
                "filename": "rx.png.pdf",
                "storage_path": f"{PATIENT_A}/{DOC_A}.pdf",
                "processing_status": "uploaded",
                "page_count": 1,
            },
            {
                "id": DOC_B,
                "patient_id": PATIENT_B,
                "filename": "other.pdf",
                "storage_path": f"{PATIENT_B}/{DOC_B}.pdf",
                "processing_status": "done",
                "page_count": 1,
            },
        ],
        "medical_facts": [
            {
                "id": FACT_B,
                "patient_id": PATIENT_B,
                "document_id": DOC_B,
                "category": "medication",
                "name": "Existing Beta Med",
                "dosage": "10mg",
                "verification_status": "verified",
            }
        ],
        "medical_visits": [],
        "document_pages": [],
        "discrepancies": [],
        "missing_items": [],
        "patient_summaries": [],
        "audit_logs": [],
        "_typed_pdf": typed_pdf,
        "_image_pdf": image_pdf,
    }


@pytest.fixture()
def fake_sb(monkeypatch):
    image_pdf = _image_pdf_bytes()
    typed_pdf = _typed_pdf_bytes()
    store = _store(image_pdf, typed_pdf)
    files = {
        f"{PATIENT_A}/{DOC_A}.pdf": image_pdf,
        f"{PATIENT_B}/{DOC_B}.pdf": typed_pdf,
    }
    fake = FakeSupabase(store, files)
    monkeypatch.setattr("app.core.auth.get_supabase_admin", lambda: fake)
    monkeypatch.setattr("app.services.pdf_pipeline.get_supabase_admin", lambda: fake)
    monkeypatch.setattr("app.services.analyzers.get_supabase_admin", lambda: fake)
    monkeypatch.setattr("app.services.summary_dossier_service.get_supabase_admin", lambda: fake)
    monkeypatch.setattr("app.services.pdf_pipeline.write_audit_log", lambda **_kwargs: None)
    monkeypatch.setattr("app.services.pdf_pipeline.run_deterministic_analyzers", lambda *_a, **_k: None)
    monkeypatch.setattr("app.services.pdf_pipeline.build_and_store_patient_dossier", lambda *_a, **_k: {})
    get_settings.cache_clear()
    yield fake
    get_settings.cache_clear()
    monkeypatch.delenv("RX_MODEL_URL", raising=False)
    get_settings.cache_clear()


def test_mapper_keeps_null_strength_and_flags_verification():
    rows = map_medications_to_fact_rows(
        [
            {
                "drug_name": "Glycomet",
                "strength": None,
                "frequency": "BD",
                "drug_name_confidence": 0.93,
                "needs_verification": True,
                "verification_reason": "missing_strength",
            },
            {
                "drug_name": "maybe dolo",
                "strength": "650mg",
                "drug_name_confidence": 0.4,
                "needs_verification": False,
            },
        ],
        patient_id=PATIENT_A,
        document_id=DOC_A,
        filename="rx.png.pdf",
        page_number=1,
    )
    assert rows[0]["dosage"] is None
    assert rows[0]["verification_status"] == "uncertain"
    assert rows[0]["patient_id"] == PATIENT_A
    assert "rx.png.pdf" in rows[0]["source_text"]
    assert "650mg" not in (rows[0]["source_text"] or "")
    assert rows[1]["verification_status"] == "uncertain"
    assert rows[1]["confidence"] == "low"
    assert normalize_strength("illegible") is None
    assert normalize_strength("500mg") == "500mg"


def test_client_skips_call_when_url_unset(monkeypatch):
    monkeypatch.delenv("RX_MODEL_URL", raising=False)
    get_settings.cache_clear()
    called = {"n": 0}

    def boom(*_a, **_k):
        called["n"] += 1
        raise AssertionError("HTTP must not run when RX_MODEL_URL is unset")

    monkeypatch.setattr("app.services.rx_model_client.httpx.post", boom)
    assert rx_model_configured() is False
    assert predict_prescription_image(b"png-bytes") is None
    assert called["n"] == 0
    get_settings.cache_clear()


def test_client_posts_image_when_configured(monkeypatch):
    monkeypatch.setenv("RX_MODEL_URL", "http://gpu.test:8090")
    get_settings.cache_clear()
    captured = {}

    class FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {"medications": [{"drug_name": "Dolo", "strength": None}]}

    def fake_post(url, files=None, headers=None, timeout=None):
        captured["url"] = url
        captured["files"] = files
        captured["timeout"] = timeout
        return FakeResponse()

    monkeypatch.setattr("app.services.rx_model_client.httpx.post", fake_post)
    payload = predict_prescription_image(b"fake-png", filename="rx.png")
    assert captured["url"] == "http://gpu.test:8090/predict"
    assert payload["medications"][0]["strength"] is None
    get_settings.cache_clear()


def test_backend_calls_model_service_for_prescription_image(fake_sb, monkeypatch):
    monkeypatch.setenv("RX_MODEL_URL", "http://gpu.test:8090")
    get_settings.cache_clear()
    calls = []

    def fake_predict(image_bytes, filename="prescription.png", content_type="image/png"):
        calls.append({"bytes": image_bytes, "filename": filename, "content_type": content_type})
        return {
            "medications": [
                {
                    "drug_name": "Glycomet",
                    "generic_salt": "metformin",
                    "strength": None,
                    "frequency": "BD",
                    "duration": None,
                    "drug_name_confidence": 0.91,
                    "needs_verification": True,
                    "verification_reason": "missing_strength",
                }
            ]
        }

    monkeypatch.setattr("app.services.pdf_pipeline.predict_prescription_image", fake_predict)
    result = process_document_sync(document_id=DOC_A, actor_id="doctor", confirm_identity=True)
    assert calls, "configured GPU service should be called for a prescription image"
    assert result["facts_count"] == 1
    facts = [row for row in fake_sb.store["medical_facts"] if row["document_id"] == DOC_A]
    assert len(facts) == 1
    assert facts[0]["patient_id"] == PATIENT_A
    assert facts[0]["dosage"] is None
    assert facts[0]["verification_status"] == "uncertain"
    assert facts[0]["name"] == "Glycomet"
    assert "rx.png.pdf" in facts[0]["source_text"]
    beta = [row for row in fake_sb.store["medical_facts"] if row["patient_id"] == PATIENT_B]
    assert beta == [row for row in beta if row["id"] == FACT_B]
    assert fake_sb.store["medical_documents"][0]["processing_status"] == "done"


def test_backend_falls_back_when_url_unset(fake_sb, monkeypatch):
    monkeypatch.delenv("RX_MODEL_URL", raising=False)
    get_settings.cache_clear()
    fake_sb.files[f"{PATIENT_A}/{DOC_A}.pdf"] = fake_sb.store["_typed_pdf"]
    fake_sb.store["medical_documents"][0]["filename"] = "discharge.pdf"

    def boom(*_a, **_k):
        raise AssertionError("GPU service must not be called when RX_MODEL_URL is unset")

    monkeypatch.setattr("app.services.pdf_pipeline.predict_prescription_image", boom)
    result = process_document_sync(document_id=DOC_A, actor_id="doctor", confirm_identity=True)
    assert result["document"]["processing_status"] == "done"
    facts = [row for row in fake_sb.store["medical_facts"] if row["document_id"] == DOC_A]
    assert facts, "Gemini/deterministic fallback should still extract facts from a typed PDF"
    assert all(row["patient_id"] == PATIENT_A for row in facts)


def test_backend_falls_back_when_model_service_fails(fake_sb, monkeypatch):
    monkeypatch.setenv("RX_MODEL_URL", "http://gpu.test:8090")
    get_settings.cache_clear()
    fake_sb.files[f"{PATIENT_A}/{DOC_A}.pdf"] = fake_sb.store["_typed_pdf"]
    fake_sb.store["medical_documents"][0]["filename"] = "scan.png.pdf"

    monkeypatch.setattr("app.services.pdf_pipeline.predict_prescription_image", lambda *_a, **_k: None)
    result = process_document_sync(document_id=DOC_A, actor_id="doctor", confirm_identity=True)
    assert result["document"]["processing_status"] == "done"
    facts = [row for row in fake_sb.store["medical_facts"] if row["document_id"] == DOC_A]
    assert facts
    assert all(row["patient_id"] == PATIENT_A for row in facts)


def test_typed_pdf_does_not_call_model_service(fake_sb, monkeypatch):
    monkeypatch.setenv("RX_MODEL_URL", "http://gpu.test:8090")
    get_settings.cache_clear()
    fake_sb.files[f"{PATIENT_A}/{DOC_A}.pdf"] = fake_sb.store["_typed_pdf"]
    fake_sb.store["medical_documents"][0]["filename"] = "discharge.pdf"

    def boom(*_a, **_k):
        raise AssertionError("Typed PDFs must stay on the Gemini path")

    monkeypatch.setattr("app.services.pdf_pipeline.predict_prescription_image", boom)
    result = process_document_sync(document_id=DOC_A, actor_id="doctor", confirm_identity=True)
    assert result["document"]["processing_status"] == "done"

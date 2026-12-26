"""GPU-less tests for the optional prescription-model ensemble bridge."""

from __future__ import annotations

import io
from copy import deepcopy
from uuid import uuid4

import pymupdf
import pytest
from PIL import Image

from app.core.config import get_settings
from app.services.pdf_pipeline import process_document_sync
from app.services.rx_ensemble import is_prescription_document, load_ensemble_merge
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


def _pdf_with_text(text: str) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


def _typed_pdf_bytes() -> bytes:
    return _pdf_with_text(
        "Discharge summary. Patient Name: Raghavendra Rao. "
        "Known case of hypertension. Tab Telma 40mg once daily. "
        "HbA1c 7.2 %. Follow up after 2 weeks at City Hospital."
    )


def _prescription_pdf_bytes() -> bytes:
    return _pdf_with_text(
        "Prescription. Patient Name: Raghavendra Rao. "
        "Diagnosis: Type 2 Diabetes Mellitus. "
        "Glycomet 500mg BD. Review after 2 weeks."
    )


def _lab_pdf_bytes() -> bytes:
    return _pdf_with_text(
        "Laboratory report. Specimen: blood. HbA1c 7.2 %. Reference range 4.0-5.6. "
        "No medicines are listed on this page."
    )


def _store(image_pdf: bytes, typed_pdf: bytes, prescription_pdf: bytes, lab_pdf: bytes):
    return {
        "patients": [
            {"id": PATIENT_A, "full_name": "Raghavendra Rao", "date_of_birth": "1958-01-01"},
            {"id": PATIENT_B, "full_name": "Patient Beta", "date_of_birth": "1970-01-01"},
        ],
        "medical_documents": [
            {
                "id": DOC_A,
                "patient_id": PATIENT_A,
                "filename": "rx.pdf",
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
        "_prescription_pdf": prescription_pdf,
        "_lab_pdf": lab_pdf,
    }


@pytest.fixture()
def fake_sb(monkeypatch):
    image_pdf = _image_pdf_bytes()
    typed_pdf = _typed_pdf_bytes()
    prescription_pdf = _prescription_pdf_bytes()
    lab_pdf = _lab_pdf_bytes()
    store = _store(image_pdf, typed_pdf, prescription_pdf, lab_pdf)
    files = {
        f"{PATIENT_A}/{DOC_A}.pdf": prescription_pdf,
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


def _glycomet(**overrides):
    med = {
        "drug_name": "Glycomet",
        "generic_salt": "metformin",
        "strength": "500mg",
        "frequency": None,
        "duration": None,
        "drug_name_confidence": 0.91,
        "confidence": 0.91,
        "needs_verification": False,
    }
    med.update(overrides)
    return med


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
        filename="rx.pdf",
        page_number=1,
    )
    assert rows[0]["dosage"] is None
    assert rows[0]["verification_status"] == "uncertain"
    assert rows[0]["patient_id"] == PATIENT_A
    assert "rx.pdf" in rows[0]["source_text"]
    assert "650mg" not in (rows[0]["source_text"] or "")
    assert rows[1]["verification_status"] == "uncertain"
    assert rows[1]["confidence"] == "low"
    assert normalize_strength("illegible") is None
    assert normalize_strength("500mg") == "500mg"


def test_prescription_gate_rejects_lab_and_discharge_text():
    assert is_prescription_document(
        doc_type="prescription",
        pages_text={1: "Prescription Rx Glycomet 500mg"},
    )
    assert not is_prescription_document(
        doc_type="lab_report",
        pages_text={1: "Laboratory report HbA1c 7.2"},
    )
    assert not is_prescription_document(
        doc_type="prescription",
        pages_text={1: "Discharge summary. Tab Telma 40mg"},
    )
    assert not is_prescription_document(
        doc_type="report",
        pages_text={1: ""},
    )
    assert not is_prescription_document(
        doc_type=None,
        pages_text={1: "scan.png"},
    )


def test_ensemble_merge_marks_disagreement_and_single_model_lines():
    ensemble_merge = load_ensemble_merge()
    assert ensemble_merge is not None
    merged = ensemble_merge(
        {"medications": [_glycomet(strength=None), _glycomet(drug_name="Dolo", strength="650mg")]},
        {"medications": [_glycomet(), _glycomet(drug_name="Telma", strength="40mg")]},
    )
    by_name = {item["drug_name"]: item for item in merged["medications"]}
    assert by_name["Glycomet"]["needs_verification"] is True
    assert by_name["Glycomet"]["verification_reason"] in {"model_disagreement", "missing_strength"}
    assert by_name["Glycomet"]["strength"] is None
    assert by_name["Dolo"]["verification_reason"] == "single_model_only"
    assert by_name["Telma"]["verification_reason"] == "single_model_only"
    agreed = ensemble_merge(
        {"medications": [_glycomet()]},
        {"medications": [_glycomet()]},
    )
    assert agreed["medications"][0]["ensemble_agreement"] == "full"
    assert agreed["medications"][0]["needs_verification"] is False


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

    def fake_post(url, files=None, headers=None, timeout=None, follow_redirects=None):
        captured["url"] = url
        captured["files"] = files
        captured["headers"] = headers
        captured["timeout"] = timeout
        captured["follow_redirects"] = follow_redirects
        return FakeResponse()

    monkeypatch.setattr("app.services.rx_model_client.httpx.post", fake_post)
    payload = predict_prescription_image(b"fake-png", filename="rx.png")
    assert captured["url"] == "http://gpu.test:8090/predict"
    assert "file" in captured["files"]
    assert captured["follow_redirects"] is True
    assert payload["medications"][0]["strength"] is None
    get_settings.cache_clear()


def test_gemini_is_not_replaced_and_agreement_can_be_accepted(fake_sb, monkeypatch):
    monkeypatch.setenv("RX_MODEL_URL", "http://gpu.test:8090")
    get_settings.cache_clear()
    calls = []

    def fake_predict(image_bytes, filename="prescription.png", content_type="image/png"):
        calls.append(filename)
        return {"medications": [_glycomet()]}

    monkeypatch.setattr("app.services.rx_ensemble.predict_prescription_image", fake_predict)
    result = process_document_sync(document_id=DOC_A, actor_id="doctor", confirm_identity=True)
    assert calls, "configured GPU service should be called for a classified prescription"
    facts = [row for row in fake_sb.store["medical_facts"] if row["document_id"] == DOC_A]
    categories = {row["category"] for row in facts}
    assert "diagnosis" in categories, "Gemini/deterministic diagnosis facts must be kept"
    meds = [row for row in facts if row["category"] == "medication"]
    assert meds
    assert meds[0]["patient_id"] == PATIENT_A
    assert meds[0]["dosage"] == "500mg"
    assert meds[0]["verification_status"] == "unverified"
    assert "rx.pdf" in (meds[0]["source_text"] or "")
    assert result["document"]["processing_status"] == "done"
    beta = [row for row in fake_sb.store["medical_facts"] if row["patient_id"] == PATIENT_B]
    assert beta == [row for row in beta if row["id"] == FACT_B]


def test_ensemble_disagreement_and_null_strength_go_to_tray(fake_sb, monkeypatch):
    monkeypatch.setenv("RX_MODEL_URL", "http://gpu.test:8090")
    get_settings.cache_clear()

    def fake_predict(*_a, **_k):
        return {"medications": [_glycomet(strength=None), _glycomet(drug_name="Dolo", strength="650mg")]}

    monkeypatch.setattr("app.services.rx_ensemble.predict_prescription_image", fake_predict)
    process_document_sync(document_id=DOC_A, actor_id="doctor", confirm_identity=True)
    meds = [
        row
        for row in fake_sb.store["medical_facts"]
        if row["document_id"] == DOC_A and row["category"] == "medication"
    ]
    glycomet = next(row for row in meds if "glycomet" in row["name"].lower() or "metformin" in row["normalized_name"])
    assert glycomet["dosage"] is None
    assert glycomet["verification_status"] == "uncertain"
    dolo = next(row for row in meds if "dolo" in row["name"].lower())
    assert dolo["verification_status"] == "uncertain"
    assert all(row["patient_id"] == PATIENT_A for row in meds)


def test_non_prescription_scans_are_not_sent_to_prescription_model(fake_sb, monkeypatch):
    monkeypatch.setenv("RX_MODEL_URL", "http://gpu.test:8090")
    get_settings.cache_clear()
    fake_sb.files[f"{PATIENT_A}/{DOC_A}.pdf"] = fake_sb.store["_image_pdf"]
    fake_sb.store["medical_documents"][0]["filename"] = "lab-scan.png.pdf"

    def boom(*_a, **_k):
        raise AssertionError("A one-page image scan is not automatically a prescription")

    monkeypatch.setattr("app.services.rx_ensemble.predict_prescription_image", boom)
    result = process_document_sync(document_id=DOC_A, actor_id="doctor", confirm_identity=True)
    assert result["document"]["processing_status"] == "done"

    fake_sb.store["medical_documents"][0]["processing_status"] = "uploaded"
    fake_sb.files[f"{PATIENT_A}/{DOC_A}.pdf"] = fake_sb.store["_lab_pdf"]
    fake_sb.store["medical_documents"][0]["filename"] = "lab-report.pdf"
    result = process_document_sync(document_id=DOC_A, actor_id="doctor", confirm_identity=True)
    assert result["document"]["processing_status"] == "done"


def test_backend_falls_back_when_url_unset(fake_sb, monkeypatch):
    monkeypatch.delenv("RX_MODEL_URL", raising=False)
    get_settings.cache_clear()

    def boom(*_a, **_k):
        raise AssertionError("GPU service must not be called when RX_MODEL_URL is unset")

    monkeypatch.setattr("app.services.rx_ensemble.predict_prescription_image", boom)
    result = process_document_sync(document_id=DOC_A, actor_id="doctor", confirm_identity=True)
    assert result["document"]["processing_status"] == "done"
    facts = [row for row in fake_sb.store["medical_facts"] if row["document_id"] == DOC_A]
    assert facts, "Gemini/deterministic path should still extract prescription facts"
    assert all(row["patient_id"] == PATIENT_A for row in facts)


def test_backend_falls_back_when_model_service_fails(fake_sb, monkeypatch):
    monkeypatch.setenv("RX_MODEL_URL", "http://gpu.test:8090")
    get_settings.cache_clear()
    monkeypatch.setattr("app.services.rx_ensemble.predict_prescription_image", lambda *_a, **_k: None)
    result = process_document_sync(document_id=DOC_A, actor_id="doctor", confirm_identity=True)
    assert result["document"]["processing_status"] == "done"
    facts = [row for row in fake_sb.store["medical_facts"] if row["document_id"] == DOC_A]
    assert facts
    meds = [row for row in facts if row["category"] == "medication"]
    assert meds
    assert meds[0]["dosage"] == "500mg"
    assert all(row["patient_id"] == PATIENT_A for row in facts)


def test_typed_discharge_pdf_does_not_call_model_service(fake_sb, monkeypatch):
    monkeypatch.setenv("RX_MODEL_URL", "http://gpu.test:8090")
    get_settings.cache_clear()
    fake_sb.files[f"{PATIENT_A}/{DOC_A}.pdf"] = fake_sb.store["_typed_pdf"]
    fake_sb.store["medical_documents"][0]["filename"] = "discharge.pdf"

    def boom(*_a, **_k):
        raise AssertionError("Discharge summaries must stay on the Gemini path")

    monkeypatch.setattr("app.services.rx_ensemble.predict_prescription_image", boom)
    result = process_document_sync(document_id=DOC_A, actor_id="doctor", confirm_identity=True)
    assert result["document"]["processing_status"] == "done"

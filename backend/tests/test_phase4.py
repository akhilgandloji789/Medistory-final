from uuid import uuid4

from fastapi.testclient import TestClient
import pytest
from supabase import create_client

from app.core.auth import get_supabase_admin
from app.core.config import get_settings
from app.main import app
from app.services.analyzers import run_deterministic_analyzers

client = TestClient(app)


def _sign_in_token(email: str, password: str) -> str:
    settings = get_settings()
    anon_sb = create_client(settings.SUPABASE_URL, settings.SUPABASE_ANON_KEY)
    return anon_sb.auth.sign_in_with_password({"email": email, "password": password}).session.access_token


@pytest.fixture()
def planted_patient():
    """Create a synthetic patient populated with all 7 planted issue archetypes (zero LLM wait)."""
    sb = get_supabase_admin()
    tag = uuid4().hex[:8]
    pw = "TestPass#2026!"
    doc_email = f"p4doc-{tag}@medistory-demo.org"
    doc_uid = sb.auth.admin.create_user(
        {"email": doc_email, "password": pw, "email_confirm": True, "user_metadata": {"full_name": "Dr. Phase4"}}
    ).user.id
    sb.table("profiles").upsert(
        {"id": doc_uid, "role": "doctor", "full_name": "Dr. Phase4", "email": doc_email, "is_active": True}
    ).execute()

    pat = (
        sb.table("patients")
        .insert({"patient_code": f"SYN-P4-{tag}", "full_name": "Raghavendra Rao", "is_synthetic": True})
        .execute()
        .data[0]
    )
    pid = pat["id"]
    sb.table("doctor_patient_access").insert(
        {"doctor_id": doc_uid, "patient_id": pid, "status": "active", "consent_given_at": "2026-01-01T00:00:00+00:00"}
    ).execute()

    # Insert 6 documents representing the planted demo scenarios
    docs_in = [
        {"patient_id": pid, "filename": "01_outpatient_2016.pdf", "storage_path": f"{pid}/d1.pdf", "file_hash": f"h1-{tag}", "doc_type": "outpatient_history", "hospital_name": "Hospital A", "document_date": "2016-01-01", "processing_status": "done"},
        {"patient_id": pid, "filename": "02_rx_hosp_a.pdf", "storage_path": f"{pid}/d2.pdf", "file_hash": f"h2-{tag}", "doc_type": "prescription", "hospital_name": "Hospital A", "document_date": "2023-05-10", "processing_status": "done"},
        {"patient_id": pid, "filename": "03_rx_hosp_b.pdf", "storage_path": f"{pid}/d3.pdf", "file_hash": f"h3-{tag}", "doc_type": "prescription", "hospital_name": "Hospital B", "document_date": "2023-05-18", "processing_status": "done"},
        {"patient_id": pid, "filename": "04_lab_c.pdf", "storage_path": f"{pid}/d4.pdf", "file_hash": f"h4-{tag}", "doc_type": "lab_report", "hospital_name": "Hospital C", "document_date": "2024-03-14", "processing_status": "done"},
        {"patient_id": pid, "filename": "05_lab_d.pdf", "storage_path": f"{pid}/d5.pdf", "file_hash": f"h5-{tag}", "doc_type": "lab_report", "hospital_name": "Hospital D", "document_date": "2024-03-14", "processing_status": "done"},
        {"patient_id": pid, "filename": "06_adm_d.pdf", "storage_path": f"{pid}/d6.pdf", "file_hash": f"h6-{tag}", "doc_type": "admission_record", "hospital_name": "Hospital D", "document_date": "2024-08-10", "processing_status": "done"},
        {"patient_id": pid, "filename": "07_dis_e.pdf", "storage_path": f"{pid}/d7.pdf", "file_hash": f"h7-{tag}", "doc_type": "discharge_summary", "hospital_name": "Hospital E", "document_date": "2025-01-12", "processing_status": "done"},
        {"patient_id": pid, "filename": "09_rx_dup.pdf", "storage_path": f"{pid}/d9.pdf", "file_hash": f"h9-{tag}", "doc_type": "prescription", "hospital_name": "Hospital A", "document_date": "2023-05-10", "processing_status": "done"},
    ]
    docs = sb.table("medical_documents").insert(docs_in).execute().data
    d_by_name = {d["filename"]: d["id"] for d in docs}

    # Document pages (including referenced external lab report not uploaded)
    sb.table("document_pages").insert(
        [
            {"document_id": d_by_name["07_dis_e.pdf"], "page_number": 2, "text": "See external Troponin-I and Renal Panel Lab Report dated 2025-01-11 (not attached).", "extraction_method": "text"},
        ]
    ).execute()

    # Visits (admission without discharge for Hospital D 2024-08-10)
    sb.table("medical_visits").insert(
        [
            {"patient_id": pid, "document_id": d_by_name["01_outpatient_2016.pdf"], "hospital_name": "Hospital A", "visit_type": "outpatient", "visit_date": "2016-01-01", "date_precision": "year"},
            {"patient_id": pid, "document_id": d_by_name["06_adm_d.pdf"], "hospital_name": "Hospital D", "visit_type": "admission", "visit_date": "2024-08-10", "date_precision": "day"},
            {"patient_id": pid, "document_id": d_by_name["07_dis_e.pdf"], "hospital_name": "Hospital E", "visit_type": "discharge", "visit_date": "2025-01-12", "date_precision": "day"},
        ]
    ).execute()

    # Facts covering all 7 planted issues
    sb.table("medical_facts").insert(
        [
            # Issue 5: year-only date
            {"patient_id": pid, "document_id": d_by_name["01_outpatient_2016.pdf"], "category": "diagnosis", "name": "Type 2 Diabetes Mellitus", "normalized_name": "type 2 diabetes mellitus", "event_date": "2016-01-01", "date_precision": "year", "source_page": 1, "source_text": "Type 2 Diabetes Mellitus", "source_text_matched": True, "confidence": "high"},
            # Issue 1 & 2 & 7: Metformin 500 vs 1000, Penicillin allergy, Atorvastatin duplicate
            {"patient_id": pid, "document_id": d_by_name["02_rx_hosp_a.pdf"], "category": "allergy", "name": "Penicillin", "normalized_name": "penicillin", "event_date": "2023-05-10", "date_precision": "day", "source_page": 1, "source_text": "Penicillin", "source_text_matched": True, "confidence": "high"},
            {"patient_id": pid, "document_id": d_by_name["02_rx_hosp_a.pdf"], "category": "medication", "name": "Metformin", "normalized_name": "metformin", "dosage": "500 mg", "frequency": "twice daily", "event_date": "2023-05-10", "date_precision": "day", "source_page": 1, "source_text": "Metformin 500 mg", "source_text_matched": True, "confidence": "high"},
            {"patient_id": pid, "document_id": d_by_name["02_rx_hosp_a.pdf"], "category": "medication", "name": "Atorvastatin", "normalized_name": "atorvastatin", "dosage": "20 mg", "frequency": "once nightly", "event_date": "2023-05-10", "date_precision": "day", "source_page": 1, "source_text": "Atorvastatin 20 mg", "source_text_matched": True, "confidence": "high"},
            {"patient_id": pid, "document_id": d_by_name["03_rx_hosp_b.pdf"], "category": "medication", "name": "Glucophage", "normalized_name": "metformin", "dosage": "1000 mg", "frequency": "twice daily", "event_date": "2023-05-18", "date_precision": "day", "source_page": 1, "source_text": "Glucophage 1000 mg", "source_text_matched": True, "confidence": "high"},
            {"patient_id": pid, "document_id": d_by_name["09_rx_dup.pdf"], "category": "medication", "name": "Atorvastatin", "normalized_name": "atorvastatin", "dosage": "20 mg", "frequency": "once nightly", "event_date": "2023-05-10", "date_precision": "day", "source_page": 1, "source_text": "Atorvastatin 20 mg", "source_text_matched": True, "confidence": "high"},
            # Issue 3: Same-date HbA1c conflict
            {"patient_id": pid, "document_id": d_by_name["04_lab_c.pdf"], "category": "lab", "name": "HbA1c", "normalized_name": "hba1c", "value": "8.1", "unit": "%", "event_date": "2024-03-14", "date_precision": "day", "source_page": 1, "source_text": "HbA1c = 8.1 %", "source_text_matched": True, "confidence": "high"},
            {"patient_id": pid, "document_id": d_by_name["05_lab_d.pdf"], "category": "lab", "name": "Hemoglobin A1c", "normalized_name": "hba1c", "value": "7.4", "unit": "%", "event_date": "2024-03-14", "date_precision": "day", "source_page": 1, "source_text": "Hemoglobin A1c = 7.4 %", "source_text_matched": True, "confidence": "high"},
            # Issue 2: NKDA at Hospital D
            {"patient_id": pid, "document_id": d_by_name["06_adm_d.pdf"], "category": "allergy", "name": "No known drug allergies", "normalized_name": "no known allergies", "event_date": "2024-08-10", "date_precision": "day", "source_page": 1, "source_text": "No known drug allergies (NKDA)", "source_text_matched": True, "confidence": "high"},
            # Follow-up with no later document
            {"patient_id": pid, "document_id": d_by_name["07_dis_e.pdf"], "category": "followup", "name": "Repeat stress test", "normalized_name": "repeat stress test", "event_date": "2025-01-12", "date_precision": "day", "source_page": 2, "source_text": "repeat stress test recommended", "source_text_matched": True, "confidence": "high"},
        ]
    ).execute()

    yield {"patient_id": pid, "doc_token": _sign_in_token(doc_email, pw)}

    sb.table("patients").delete().eq("id", pid).execute()
    sb.auth.admin.delete_user(doc_uid)


def test_phase4_all_7_planted_issues_compare_and_brief(planted_patient):
    pid = planted_patient["patient_id"]
    hdr = {"Authorization": f"Bearer {planted_patient['doc_token']}"}
    sb = get_supabase_admin()

    run_deterministic_analyzers(pid, use_gemini_explanations=True)

    # 1. Radar detects overlapping dose, allergy contradiction, same-date lab, admission w/o discharge, duplicate
    disc_res = client.get(f"/patients/{pid}/discrepancies", headers=hdr).json()["items"]
    disc_types = {d["type"] for d in disc_res}
    assert "overlapping_medication_dose" in disc_types   # Issue 1
    assert "allergy_contradiction" in disc_types         # Issue 2
    assert "same_date_lab_conflict" in disc_types        # Issue 3
    assert "admission_without_discharge" in disc_types   # Issue 4
    assert "exact_duplicate_record" in disc_types        # Issue 7

    # Missing History detects partial date, referenced external lab, discharge missing, follow-up missing
    miss_res = client.get(f"/patients/{pid}/missing", headers=hdr).json()["items"]
    miss_types = {m["type"] for m in miss_res}
    assert "partial_or_unknown_date" in miss_types       # Issue 5
    assert "referenced_document_not_found" in miss_types # Issue 6
    assert "discharge_summary_not_found" in miss_types
    for m in miss_res:
        assert "not found in uploaded records" in m["description"].lower()

    # Resolve one discrepancy & verify overview dashboard counters update (plus reopen flow)
    d_id = disc_res[0]["id"]
    assert client.patch(f"/discrepancies/{d_id}", headers=hdr, json={"status": "resolved", "resolution_note": "Confirmed"}).json()["discrepancy"]["status"] == "resolved"
    ov_after_resolve = client.get(f"/patients/{pid}/overview", headers=hdr).json()
    assert ov_after_resolve["counts"]["resolved_discrepancies"] == 1
    assert ov_after_resolve["counts"]["open_discrepancies"] == len(disc_res) - 1
    assert client.patch(f"/discrepancies/{d_id}", headers=hdr, json={"status": "open"}).json()["discrepancy"]["status"] == "open"
    assert client.patch(f"/discrepancies/{d_id}", headers=hdr, json={"status": "resolved", "resolution_note": "Confirmed"}).json()["discrepancy"]["status"] == "resolved"
    m_id = miss_res[0]["id"]
    assert client.patch(f"/missing/{m_id}", headers=hdr, json={"status": "reviewed"}).json()["missing_item"]["status"] == "reviewed"

    # 2. Compare engine works for year, visit, and last-visit
    c_year = client.post(f"/patients/{pid}/compare", headers=hdr, json={"mode": "year", "year": 2023}).json()
    assert len(c_year["lab_changes"]) >= 2
    assert "improved" not in c_year["neutral_narrative"].lower()
    assert "worsened" not in c_year["neutral_narrative"].lower()

    c_visit = client.post(f"/patients/{pid}/compare", headers=hdr, json={"mode": "visit"}).json()
    assert "snapshot_a_label" in c_visit

    c_last = client.post(f"/patients/{pid}/compare", headers=hdr, json={"mode": "last-visit"}).json()
    assert "snapshot_b_label" in c_last

    # 3. 5-Minute Brief renders, caches, and regenerates after a new fact
    b1 = client.get(f"/patients/{pid}/brief", headers=hdr).json()
    assert b1["cached"] is False
    assert b1["date_of_latest_record"] == "2025-01-12"
    assert any("documented in" in m["label"] for m in b1["latest_documented_medications"])

    b2 = client.get(f"/patients/{pid}/brief", headers=hdr).json()
    assert b2["cached"] is True

    # Add a new fact -> brief invalidates & regenerates
    doc_id = b1["key_source_links"][0]["document_id"]
    sb.table("medical_facts").insert(
        {
            "patient_id": pid,
            "document_id": doc_id,
            "category": "procedure",
            "name": "Coronary Angiogram",
            "normalized_name": "coronary angiogram",
            "event_date": "2025-01-10",
            "date_precision": "day",
            "source_page": 1,
            "source_text": "Coronary Angiogram",
            "source_text_matched": True,
            "confidence": "high",
        }
    ).execute()
    b3 = client.post(f"/patients/{pid}/brief/regenerate", headers=hdr).json()
    assert b3["cached"] is False
    assert any(p["name"] == "Coronary Angiogram" for p in b3["procedures"])

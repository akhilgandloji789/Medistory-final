import io
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest
import reportlab.pdfgen.canvas as rl_canvas
from supabase import create_client

from app.core.auth import get_supabase_admin
from app.core.config import get_settings
from app.main import app
from app.services.summary_dossier_service import BUCKET_NAME, DOSSIER_KIND, dossier_storage_path

client = TestClient(app)


def _sign_in_token(email: str, password: str) -> str:
    settings = get_settings()
    anon_sb = create_client(settings.SUPABASE_URL, settings.SUPABASE_ANON_KEY)
    return anon_sb.auth.sign_in_with_password({"email": email, "password": password}).session.access_token


@pytest.fixture()
def dossier_ctx():
    sb = get_supabase_admin()
    tag = uuid4().hex[:8]
    pw = "TestPass#2026!"

    doc_email = f"dosdoc-{tag}@medistory-demo.org"
    pat_email = f"dospat-{tag}@medistory-demo.org"
    other_email = f"dosoth-{tag}@medistory-demo.org"

    doc_uid = sb.auth.admin.create_user(
        {"email": doc_email, "password": pw, "email_confirm": True, "user_metadata": {"full_name": "Dr. Dossier"}}
    ).user.id
    pat_uid = sb.auth.admin.create_user(
        {"email": pat_email, "password": pw, "email_confirm": True, "user_metadata": {"full_name": "Dossier Patient"}}
    ).user.id
    other_uid = sb.auth.admin.create_user(
        {"email": other_email, "password": pw, "email_confirm": True, "user_metadata": {"full_name": "Other Patient"}}
    ).user.id

    sb.table("profiles").upsert(
        [
            {"id": doc_uid, "role": "doctor", "full_name": "Dr. Dossier", "email": doc_email, "is_active": True},
            {"id": pat_uid, "role": "patient", "full_name": "Dossier Patient", "email": pat_email, "is_active": True},
            {"id": other_uid, "role": "patient", "full_name": "Other Patient", "email": other_email, "is_active": True},
        ]
    ).execute()

    pat = (
        sb.table("patients")
        .insert(
            {
                "profile_id": pat_uid,
                "patient_code": f"SYN-DOS-{tag}",
                "full_name": "Dossier Patient",
                "date_of_birth": "1972-05-14",
                "sex": "Female",
                "is_synthetic": True,
            }
        )
        .execute()
        .data[0]
    )
    other_pat = (
        sb.table("patients")
        .insert({"profile_id": other_uid, "patient_code": f"SYN-OTH-{tag}", "full_name": "Other Patient", "is_synthetic": True})
        .execute()
        .data[0]
    )
    pid = pat["id"]
    sb.table("doctor_patient_access").insert(
        {"doctor_id": doc_uid, "patient_id": pid, "status": "active", "consent_given_at": "2026-01-01T00:00:00+00:00"}
    ).execute()

    doc = (
        sb.table("medical_documents")
        .insert(
            {
                "patient_id": pid,
                "filename": "dossier_lab.pdf",
                "storage_path": f"{pid}/d1.pdf",
                "file_hash": f"dos-{tag}",
                "hospital_name": "Metro Care Hospital",
                "document_date": "2025-06-01",
                "processing_status": "done",
            }
        )
        .execute()
        .data[0]
    )
    sb.table("medical_facts").insert(
        {
            "patient_id": pid,
            "document_id": doc["id"],
            "category": "lab",
            "name": "HbA1c",
            "normalized_name": "hba1c",
            "value": "7.2",
            "unit": "%",
            "event_date": "2025-06-01",
            "date_precision": "day",
            "source_page": 1,
            "source_text": "HbA1c 7.2 %",
            "source_text_matched": True,
            "confidence": "high",
        }
    ).execute()

    yield {
        "patient_id": pid,
        "doc_token": _sign_in_token(doc_email, pw),
        "pat_token": _sign_in_token(pat_email, pw),
        "other_token": _sign_in_token(other_email, pw),
    }

    try:
        sb.storage.from_(BUCKET_NAME).remove([dossier_storage_path(pid)])
    except Exception:
        pass
    sb.table("patients").delete().eq("id", pid).execute()
    sb.table("patients").delete().eq("id", other_pat["id"]).execute()
    sb.auth.admin.delete_user(doc_uid)
    sb.auth.admin.delete_user(pat_uid)
    sb.auth.admin.delete_user(other_uid)


def test_consolidated_dossier_stored_in_db_and_supabase_storage(dossier_ctx):
    pid = dossier_ctx["patient_id"]
    doc_hdr = {"Authorization": f"Bearer {dossier_ctx['doc_token']}"}
    pat_hdr = {"Authorization": f"Bearer {dossier_ctx['pat_token']}"}
    other_hdr = {"Authorization": f"Bearer {dossier_ctx['other_token']}"}
    sb = get_supabase_admin()

    # Doctor retrieves stored dossier -> creates DB cache row + detailed_summary.txt in Supabase Storage
    res = client.get(f"/patients/{pid}/dossier", headers=doc_hdr)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["storage_path"] == dossier_storage_path(pid)
    assert "Dossier Patient" in body["detailed_text"]
    assert "HbA1c" in body["detailed_text"]
    assert body["signed_url"]

    # Confirm DB patient_summaries row and Storage file both exist
    rows = (
        sb.table("patient_summaries")
        .select("kind, content")
        .eq("patient_id", pid)
        .eq("kind", DOSSIER_KIND)
        .execute()
        .data
    )
    assert len(rows) == 1
    assert "HbA1c" in rows[0]["content"]["detailed_text"]

    stored_bytes = sb.storage.from_(BUCKET_NAME).download(dossier_storage_path(pid))
    stored_text = stored_bytes.decode("utf-8")
    assert "MEDISTORY AI — CONSOLIDATED PATIENT CLINICAL SUMMARY DOSSIER" in stored_text
    assert "Metro Care Hospital" in stored_text

    # Patient reads own /me/dossier
    me_res = client.get("/me/dossier", headers=pat_hdr)
    assert me_res.status_code == 200, me_res.text
    assert me_res.json()["cached"] is True

    # Unauthorized other patient is blocked (403)
    assert client.get(f"/patients/{pid}/dossier", headers=other_hdr).status_code == 403


def _make_report_pdf(lines: list[str]) -> bytes:
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf)
    y = 760
    for line in lines:
        c.drawString(64, y, line)
        y -= 22
    c.showPage()
    c.save()
    return buf.getvalue()


def test_incremental_second_report_updates_detailed_summary(dossier_ctx):
    pid = dossier_ctx["patient_id"]
    doc_hdr = {"Authorization": f"Bearer {dossier_ctx['doc_token']}"}
    sb = get_supabase_admin()
    uploaded_paths: list[str] = []

    try:
        # Upload & process Report 1
        pdf1 = _make_report_pdf(
            [
                "Patient: Dossier Patient | DOB: 1972-05-14 | Code: SYN-DOS",
                "Hospital: City Heart Clinic | Date: 2024-02-10",
                "Diagnosis: Essential Hypertension.",
                "Medication: Amlodipine 5 mg once daily.",
            ]
        )
        up1 = client.post(
            f"/patients/{pid}/documents",
            headers=doc_hdr,
            files={"file": ("report1_clinic.pdf", pdf1, "application/pdf")},
        )
        assert up1.status_code == 201, up1.text
        d1 = up1.json()["document"]
        uploaded_paths.append(d1["storage_path"])
        p1 = client.post(f"/documents/{d1['id']}/process", headers=doc_hdr)
        assert p1.status_code == 200, p1.text
        assert p1.json()["summary_updated"] is True

        text1 = sb.storage.from_(BUCKET_NAME).download(dossier_storage_path(pid)).decode("utf-8")
        assert "Amlodipine" in text1
        assert "Hypertension" in text1

        # Upload & process Report 2 -> summary must keep Report 1 AND detail Report 2
        pdf2 = _make_report_pdf(
            [
                "Patient: Dossier Patient | DOB: 1972-05-14 | Code: SYN-DOS",
                "Hospital: Apex Diagnostics | Date: 2025-09-18",
                "Laboratory Panel: Fasting Glucose = 152 mg/dL, Hemoglobin = 10.8 g/dL.",
                "Clinical Note: Mild anemia noted; repeat Hemoglobin in 3 months.",
            ]
        )
        up2 = client.post(
            f"/patients/{pid}/documents",
            headers=doc_hdr,
            files={"file": ("report2_labs.pdf", pdf2, "application/pdf")},
        )
        assert up2.status_code == 201, up2.text
        d2 = up2.json()["document"]
        uploaded_paths.append(d2["storage_path"])
        p2 = client.post(f"/documents/{d2['id']}/process", headers=doc_hdr)
        assert p2.status_code == 200, p2.text
        assert p2.json()["summary_updated"] is True

        dos_res = client.get(f"/patients/{pid}/dossier", headers=doc_hdr)
        assert dos_res.status_code == 200
        dos_json = dos_res.json()
        assert dos_json["documents_count"] >= 3  # baseline fixture doc + report1 + report2

        text2 = sb.storage.from_(BUCKET_NAME).download(dossier_storage_path(pid)).decode("utf-8")
        assert "report1_clinic.pdf" in text2
        assert "report2_labs.pdf" in text2
        assert "Amlodipine" in text2
        assert "152" in text2
        assert "10.8" in text2 or "Hemoglobin" in text2
    finally:
        if uploaded_paths:
            try:
                sb.storage.from_(BUCKET_NAME).remove(uploaded_paths)
            except Exception:
                pass

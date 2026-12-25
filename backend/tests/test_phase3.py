import io
import json
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest
import reportlab.pdfgen.canvas as rl_canvas
from supabase import create_client

from app.core.auth import get_supabase_admin
from app.core.config import get_settings
from app.main import app
from scripts.generate_demo_pdfs import generate_all_demo_pdfs

client = TestClient(app)


def _sign_in_token(email: str, password: str) -> str:
    settings = get_settings()
    anon_sb = create_client(settings.SUPABASE_URL, settings.SUPABASE_ANON_KEY)
    return anon_sb.auth.sign_in_with_password({"email": email, "password": password}).session.access_token


def _make_wrong_patient_pdf() -> bytes:
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf)
    c.drawString(72, 720, "Patient: Completely Different Person | DOB: 1991-09-09")
    c.drawString(72, 700, "Diagnosis: Seasonal Allergic Rhinitis (2025-04-01)")
    c.showPage()
    c.save()
    return buf.getvalue()


@pytest.fixture()
def phase3_context():
    sb = get_supabase_admin()
    tag = uuid4().hex[:8]
    pw = "TestPass#2026!"
    doc_email = f"p3doc-{tag}@medistory-demo.org"
    pat_email = f"p3pat-{tag}@medistory-demo.org"

    doc_user = sb.auth.admin.create_user(
        {"email": doc_email, "password": pw, "email_confirm": True, "user_metadata": {"full_name": "Dr. Phase3"}}
    )
    doc_uid = doc_user.user.id
    pat_user = sb.auth.admin.create_user(
        {"email": pat_email, "password": pw, "email_confirm": True, "user_metadata": {"full_name": "Raghavendra Rao"}}
    )
    pat_uid = pat_user.user.id

    sb.table("profiles").upsert(
        [
            {"id": doc_uid, "role": "doctor", "full_name": "Dr. Phase3", "email": doc_email, "is_active": True},
            {"id": pat_uid, "role": "patient", "full_name": "Raghavendra Rao", "email": pat_email, "is_active": True},
        ]
    ).execute()

    pat_row = (
        sb.table("patients")
        .insert(
            {
                "profile_id": pat_uid,
                "patient_code": f"SYN-P3-{tag}",
                "full_name": "Raghavendra Rao",
                "date_of_birth": "1958-04-18",
                "sex": "Male",
                "is_synthetic": True,
            }
        )
        .execute()
        .data[0]
    )
    patient_id = pat_row["id"]
    sb.table("doctor_patient_access").insert(
        {
            "doctor_id": doc_uid,
            "patient_id": patient_id,
            "status": "active",
            "consent_given_at": "2026-01-01T00:00:00+00:00",
        }
    ).execute()

    storage_paths: list[str] = []
    yield {
        "patient_id": patient_id,
        "doc_token": _sign_in_token(doc_email, pw),
        "storage_paths": storage_paths,
    }

    if storage_paths:
        try:
            sb.storage.from_("medical-documents").remove(storage_paths)
        except Exception:
            pass
    sb.table("patients").delete().eq("id", patient_id).execute()
    sb.auth.admin.delete_user(doc_uid)
    sb.auth.admin.delete_user(pat_uid)


def test_phase3_demo_extraction_recall_timeline_and_retry(phase3_context):
    sb = get_supabase_admin()
    pid = phase3_context["patient_id"]
    hdr = {"Authorization": f"Bearer {phase3_context['doc_token']}"}
    pdf_paths = generate_all_demo_pdfs()
    assert len(pdf_paths) == 10

    doc_ids_by_name: dict[str, str] = {}
    for p in pdf_paths:
        up = client.post(
            f"/patients/{pid}/documents",
            headers=hdr,
            files={"file": (p.name, p.read_bytes(), "application/pdf")},
        )
        assert up.status_code == 201, up.text
        doc_row = up.json()["document"]
        doc_ids_by_name[p.name] = doc_row["id"]
        phase3_context["storage_paths"].append(doc_row["storage_path"])

        proc = client.post(f"/documents/{doc_row['id']}/process", headers=hdr)
        print(f"Processed {p.name}: status={proc.status_code}")
        assert proc.status_code == 200, proc.text
        assert proc.json()["document"]["processing_status"] == "done"

    # Verify scanned PDF took vision path
    scanned_doc_id = doc_ids_by_name["10_followup_scanned_2026_hospital_e.pdf"]
    pages = sb.table("document_pages").select("*").eq("document_id", scanned_doc_id).execute().data
    assert pages and pages[0]["extraction_method"] == "vision"

    # Verify all extracted facts have source_page and source_text
    facts = client.get(f"/patients/{pid}/facts", headers=hdr).json()["items"]
    assert len(facts) >= 15
    for f in facts:
        assert f["source_page"] >= 1
        assert f["source_text"]

    # Gold-standard recall >= 80% on 2 benchmark PDFs
    gold_path = Path(__file__).resolve().parent / "gold_standard.json"
    gold = json.loads(gold_path.read_text(encoding="utf-8"))
    total_expected = 0
    total_matched = 0
    for fname, expected_list in gold.items():
        did = doc_ids_by_name[fname]
        doc_facts = [f for f in facts if f["document_id"] == did]
        for exp in expected_list:
            total_expected += 1
            hit = False
            for df in doc_facts:
                if df["category"] != exp["category"]:
                    continue
                if exp["normalized_name"] not in df["normalized_name"]:
                    continue
                if "dosage_contains" in exp and exp["dosage_contains"] not in (df.get("dosage") or ""):
                    continue
                if "value_contains" in exp and exp["value_contains"] not in (df.get("value") or ""):
                    continue
                hit = True
                break
            if hit:
                total_matched += 1
    recall = total_matched / total_expected
    assert recall >= 0.80, f"Recall too low: {recall:.2f} ({total_matched}/{total_expected})"

    # Timeline filters work
    tl_all = client.get(f"/patients/{pid}/timeline", headers=hdr).json()
    assert tl_all["total"] >= 15
    tl_meds = client.get(f"/patients/{pid}/timeline?category=medication", headers=hdr).json()
    assert len(tl_meds["dated"]) >= 3

    # Verify, edit (preserving history), and reject a fact
    sample_fact = facts[0]
    fid = sample_fact["id"]
    assert client.patch(f"/facts/{fid}", headers=hdr, json={"action": "verify"}).json()["fact"]["verification_status"] == "verified"
    edited = client.patch(
        f"/facts/{fid}", headers=hdr, json={"action": "edit", "note": "Clinician check"}
    ).json()["fact"]
    assert len(edited["edit_history"]) == 1
    assert client.patch(f"/facts/{fid}", headers=hdr, json={"action": "reject"}).json()["fact"]["verification_status"] == "rejected"

    # Rejected fact hidden from timeline by default
    tl_after = client.get(f"/patients/{pid}/timeline", headers=hdr).json()
    visible_fact_ids = {row["id"] for row in tl_after["dated"] + tl_after["date_unknown"] if row["entry_type"] == "fact"}
    assert fid not in visible_fact_ids

    # Failed identity check & retryable error
    wrong_up = client.post(
        f"/patients/{pid}/documents",
        headers=hdr,
        files={"file": ("wrong_patient.pdf", _make_wrong_patient_pdf(), "application/pdf")},
    )
    assert wrong_up.status_code == 201
    wrong_doc = wrong_up.json()["document"]
    phase3_context["storage_paths"].append(wrong_doc["storage_path"])

    fail_proc = client.post(f"/documents/{wrong_doc['id']}/process", headers=hdr)
    assert fail_proc.status_code == 200
    assert fail_proc.json()["document"]["processing_status"] == "failed"
    assert "identity" in fail_proc.json()["document"]["error_message"].lower()

    retry_proc = client.post(f"/documents/{wrong_doc['id']}/process?confirm_identity=true", headers=hdr)
    assert retry_proc.status_code == 200
    assert retry_proc.json()["document"]["processing_status"] == "done"

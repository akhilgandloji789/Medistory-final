"""Phase 7 acceptance & security verification test covering Section 10 & Section 16 (steps 1-20)."""
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest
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


@pytest.fixture()
def acceptance_actors():
    sb = get_supabase_admin()
    tag = uuid4().hex[:8]
    pw = "AcceptPass#2026!"

    adm_email = f"p7adm-{tag}@medistory-demo.org"
    adm_uid = sb.auth.admin.create_user(
        {"email": adm_email, "password": pw, "email_confirm": True, "user_metadata": {"full_name": "P7 Admin"}}
    ).user.id
    sb.table("profiles").upsert(
        {"id": adm_uid, "role": "admin", "full_name": "P7 Admin", "email": adm_email, "is_active": True}
    ).execute()

    other_pat_email = f"p7otherpat-{tag}@medistory-demo.org"
    other_pat_uid = sb.auth.admin.create_user(
        {"email": other_pat_email, "password": pw, "email_confirm": True, "user_metadata": {"full_name": "Other Patient"}}
    ).user.id
    sb.table("profiles").upsert(
        {"id": other_pat_uid, "role": "patient", "full_name": "Other Patient", "email": other_pat_email, "is_active": True}
    ).execute()
    other_pat = (
        sb.table("patients")
        .insert({"profile_id": other_pat_uid, "patient_code": f"SYN-P7O-{tag}", "full_name": "Other Patient", "is_synthetic": True})
        .execute()
        .data[0]
    )

    unassigned_doc_email = f"p7undoc-{tag}@medistory-demo.org"
    unassigned_doc_uid = sb.auth.admin.create_user(
        {"email": unassigned_doc_email, "password": pw, "email_confirm": True, "user_metadata": {"full_name": "Dr. Unassigned"}}
    ).user.id
    sb.table("profiles").upsert(
        {"id": unassigned_doc_uid, "role": "doctor", "full_name": "Dr. Unassigned", "email": unassigned_doc_email, "is_active": True}
    ).execute()

    created_user_ids = [adm_uid, other_pat_uid, unassigned_doc_uid]
    created_patient_ids = [other_pat["id"]]
    storage_paths: list[str] = []

    yield {
        "tag": tag,
        "pw": pw,
        "adm_token": _sign_in_token(adm_email, pw),
        "other_pat_token": _sign_in_token(other_pat_email, pw),
        "unassigned_doc_token": _sign_in_token(unassigned_doc_email, pw),
        "doc_email": f"p7doc-{tag}@medistory-demo.org",
        "pat_email": f"p7pat-{tag}@medistory-demo.org",
        "created_user_ids": created_user_ids,
        "created_patient_ids": created_patient_ids,
        "storage_paths": storage_paths,
    }

    if storage_paths:
        try:
            sb.storage.from_("medical-documents").remove(storage_paths)
        except Exception:
            pass
    for pid in created_patient_ids:
        try:
            sb.table("patients").delete().eq("id", pid).execute()
        except Exception:
            pass
    for uid in created_user_ids:
        try:
            sb.auth.admin.delete_user(uid)
        except Exception:
            pass


def test_section16_20_step_acceptance_and_security_headers(acceptance_actors):
    sb = get_supabase_admin()
    tag = acceptance_actors["tag"]
    pw = acceptance_actors["pw"]
    adm_hdr = {"Authorization": f"Bearer {acceptance_actors['adm_token']}"}

    # Security headers check on /health
    h = client.get("/health")
    assert h.status_code == 200
    assert h.headers.get("X-Content-Type-Options") == "nosniff"
    assert h.headers.get("X-Frame-Options") == "DENY"

    # Step 1-2: Admin logs in & creates Doctor and Patient
    doc_res = client.post(
        "/admin/doctors",
        headers=adm_hdr,
        json={"email": acceptance_actors["doc_email"], "full_name": "Dr. Meera Nair", "specialty": "Internal Medicine"},
    )
    assert doc_res.status_code == 201
    doc_id = doc_res.json()["doctor"]["id"]
    acceptance_actors["created_user_ids"].append(doc_id)
    sb.auth.admin.update_user_by_id(doc_id, {"password": pw, "email_confirm": True})

    pat_res = client.post(
        "/admin/patients",
        headers=adm_hdr,
        json={
            "email": acceptance_actors["pat_email"],
            "full_name": "Raghavendra Rao",
            "patient_code": f"SYN-P7-{tag}",
            "date_of_birth": "1958-04-18",
            "sex": "Male",
            "blood_group": "B+",
        },
    )
    assert pat_res.status_code == 201
    pat = pat_res.json()["patient"]
    pid = pat["id"]
    acceptance_actors["created_patient_ids"].append(pid)
    acceptance_actors["created_user_ids"].append(pat["profile_id"])
    sb.auth.admin.update_user_by_id(pat["profile_id"], {"password": pw, "email_confirm": True})

    # Step 3-4: Admin assigns patient; Patient logs in & approves access
    assign = client.post("/admin/access", headers=adm_hdr, json={"doctor_id": doc_id, "patient_id": pid})
    assert assign.status_code == 201
    access_id = assign.json()["access"]["id"]

    pat_hdr = {"Authorization": f"Bearer {_sign_in_token(acceptance_actors['pat_email'], pw)}"}
    assert client.patch(f"/me/access/{access_id}", headers=pat_hdr, json={"action": "approve"}).status_code == 200

    # Step 5-8: Doctor opens patient, uploads & processes key demo PDFs (covering conflicts + missing)
    doc_hdr = {"Authorization": f"Bearer {_sign_in_token(acceptance_actors['doc_email'], pw)}"}
    assert client.get(f"/patients/{pid}", headers=doc_hdr).status_code == 200

    pdf_paths = {p.name: p for p in generate_all_demo_pdfs()}
    selected_pdfs = [
        "02_prescription_2023_hospital_a.pdf",
        "03_prescription_2023_hospital_b.pdf",
        "04_lab_report_2024_03_hospital_c.pdf",
        "05_lab_report_2024_03_hospital_d.pdf",
        "06_admission_record_2024_08_hospital_d.pdf",
        "07_discharge_summary_2025_01_hospital_e.pdf",
    ]
    for fname in selected_pdfs:
        up = client.post(
            f"/patients/{pid}/documents",
            headers=doc_hdr,
            files={"file": (fname, pdf_paths[fname].read_bytes(), "application/pdf")},
        )
        assert up.status_code == 201, up.text
        doc_row = up.json()["document"]
        acceptance_actors["storage_paths"].append(doc_row["storage_path"])
        proc = client.post(f"/documents/{doc_row['id']}/process", headers=doc_hdr)
        assert proc.status_code == 200, proc.text
        assert proc.json()["document"]["processing_status"] == "done"

    # Step 9-13: Timeline, Radar, Missing, Brief, Compare
    tl = client.get(f"/patients/{pid}/timeline", headers=doc_hdr).json()
    assert tl["total"] >= 8
    radar = client.get(f"/patients/{pid}/discrepancies", headers=doc_hdr).json()["items"]
    assert len(radar) >= 3
    missing = client.get(f"/patients/{pid}/missing", headers=doc_hdr).json()["items"]
    assert len(missing) >= 2
    brief = client.get(f"/patients/{pid}/brief", headers=doc_hdr).json()
    assert brief["overview"]
    cmp_res = client.post(f"/patients/{pid}/compare", headers=doc_hdr, json={"mode": "last-visit"}).json()
    assert "neutral_narrative" in cmp_res

    # Step 14: Verify one fact & resolve one discrepancy
    facts = client.get(f"/patients/{pid}/facts", headers=doc_hdr).json()["items"]
    assert client.patch(f"/facts/{facts[0]['id']}", headers=doc_hdr, json={"action": "verify"}).status_code == 200
    assert client.patch(f"/discrepancies/{radar[0]['id']}", headers=doc_hdr, json={"status": "resolved", "resolution_note": "Verified"}).status_code == 200

    # Step 15-18: Chatbot answers using retrieved records, server-verified citations, signed URL opens page
    chat = client.post(
        f"/patients/{pid}/chat",
        headers=doc_hdr,
        json={"question": "What HbA1c values and Metformin dosages are documented?"},
    ).json()
    assert len(chat["citations"]) >= 1
    cited_doc_id = chat["citations"][0]["document_id"]
    assert client.get(f"/documents/{cited_doc_id}/signed-url", headers=doc_hdr).status_code == 200

    # Step 19: Patient sees own record & creates QR share
    assert client.get("/me/record", headers=pat_hdr).json()["patient"]["id"] == pid
    share_tok = client.post("/me/share", headers=pat_hdr, json={"ttl_minutes": 15}).json()["token"]
    assert client.get(f"/share/{share_tok}").status_code == 200

    # Step 20: Unassigned doctor and different patient blocked with 403
    un_hdr = {"Authorization": f"Bearer {acceptance_actors['unassigned_doc_token']}"}
    other_pat_hdr = {"Authorization": f"Bearer {acceptance_actors['other_pat_token']}"}
    assert client.get(f"/patients/{pid}", headers=un_hdr).status_code == 403
    assert client.get(f"/patients/{pid}", headers=other_pat_hdr).status_code == 403
    assert client.post(f"/patients/{pid}/chat", headers=un_hdr, json={"question": "Hello"}).status_code == 403
    assert client.post(f"/patients/{pid}/chat", headers=other_pat_hdr, json={"question": "Hello"}).status_code == 403


def test_frontend_bundle_contains_no_backend_secrets():
    import re

    dist_assets = Path(__file__).resolve().parents[2] / "frontend" / "dist" / "assets"
    assert dist_assets.exists(), "Run npm run build in frontend/ first"
    forbidden = ["service_role", "GEMINI_API_KEY", "SUPABASE_SERVICE_ROLE_KEY", "DATABASE_URL"]
    for js_file in dist_assets.glob("*.js"):
        content = js_file.read_text(encoding="utf-8", errors="ignore")
        for token in forbidden:
            assert token not in content, f"Secret token '{token}' leaked in {js_file.name}"
        assert not re.search(r"AQ\.[A-Za-z0-9_-]{25,}", content), f"Gemini key leaked in {js_file.name}"

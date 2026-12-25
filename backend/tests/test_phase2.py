from datetime import datetime, timedelta, timezone
import io
from uuid import uuid4

from fastapi.testclient import TestClient
import httpx
import pytest
import reportlab.pdfgen.canvas as rl_canvas
from supabase import create_client

from app.core.auth import get_supabase_admin
from app.core.config import get_settings
from app.main import app

client = TestClient(app)


def _make_pdf_bytes(text: str = "Synthetic Clinical Record") -> bytes:
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf)
    c.drawString(72, 720, text)
    c.showPage()
    c.save()
    return buf.getvalue()


def _sign_in_token(email: str, password: str) -> str:
    settings = get_settings()
    anon_sb = create_client(settings.SUPABASE_URL, settings.SUPABASE_ANON_KEY)
    res = anon_sb.auth.sign_in_with_password({"email": email, "password": password})
    return res.session.access_token


@pytest.fixture()
def test_actors():
    sb = get_supabase_admin()
    tag = uuid4().hex[:8]
    pw = "TestPass#2026!"
    created_user_ids: list[str] = []
    created_patient_ids: list[str] = []
    created_storage_paths: list[str] = []

    def _create_auth_user(email: str, full_name: str, role: str, specialty: str | None = None) -> str:
        u = sb.auth.admin.create_user(
            {"email": email, "password": pw, "email_confirm": True, "user_metadata": {"full_name": full_name}}
        )
        uid = u.user.id
        created_user_ids.append(uid)
        sb.table("profiles").upsert(
            {"id": uid, "role": role, "full_name": full_name, "email": email, "specialty": specialty, "is_active": True}
        ).execute()
        return uid

    admin_email = f"admin-{tag}@medistory-demo.org"
    doc_email = f"doc-{tag}@medistory-demo.org"
    doc2_email = f"doc2-{tag}@medistory-demo.org"
    pat_a_email = f"pata-{tag}@medistory-demo.org"
    pat_b_email = f"patb-{tag}@medistory-demo.org"

    admin_id = _create_auth_user(admin_email, "Test Admin", "admin")
    doc_id = _create_auth_user(doc_email, "Dr. Test One", "doctor", "Internal Medicine")
    doc2_id = _create_auth_user(doc2_email, "Dr. Unassigned", "doctor", "Cardiology")
    pat_b_user_id = _create_auth_user(pat_b_email, "Patient Beta", "patient")

    pat_b_row = (
        sb.table("patients")
        .insert(
            {
                "profile_id": pat_b_user_id,
                "patient_code": f"PAT-B-{tag}",
                "full_name": "Patient Beta",
                "is_synthetic": True,
            }
        )
        .execute()
        .data[0]
    )
    created_patient_ids.append(pat_b_row["id"])

    yield {
        "tag": tag,
        "pw": pw,
        "admin_token": _sign_in_token(admin_email, pw),
        "doc_id": doc_id,
        "doc_token": _sign_in_token(doc_email, pw),
        "doc2_token": _sign_in_token(doc2_email, pw),
        "pat_a_email": pat_a_email,
        "pat_b_id": pat_b_row["id"],
        "pat_b_token": _sign_in_token(pat_b_email, pw),
        "created_user_ids": created_user_ids,
        "created_patient_ids": created_patient_ids,
        "created_storage_paths": created_storage_paths,
        "admin_id": admin_id,
    }

    # Cleanup
    for path in created_storage_paths:
        try:
            sb.storage.from_("medical-documents").remove([path])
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


def test_phase2_end_to_end_access_and_storage(test_actors):
    sb = get_supabase_admin()
    tag = test_actors["tag"]
    admin_hdr = {"Authorization": f"Bearer {test_actors['admin_token']}"}
    doc_hdr = {"Authorization": f"Bearer {test_actors['doc_token']}"}
    doc2_hdr = {"Authorization": f"Bearer {test_actors['doc2_token']}"}
    pat_b_hdr = {"Authorization": f"Bearer {test_actors['pat_b_token']}"}

    # 1. Verify /me returns exact backend roles for Admin, Doctor, Patient
    assert client.get("/me", headers=admin_hdr).json()["role"] == "admin"
    assert client.get("/me", headers=doc_hdr).json()["role"] == "doctor"
    assert client.get("/me", headers=pat_b_hdr).json()["role"] == "patient"

    # 2. Admin creates Patient A (invitation-only) + sets password so Patient A can sign in
    create_pat_resp = client.post(
        "/admin/patients",
        headers=admin_hdr,
        json={
            "email": test_actors["pat_a_email"],
            "full_name": "Patient Alpha",
            "patient_code": f"PAT-A-{tag}",
            "date_of_birth": "1958-05-12",
            "sex": "Female",
            "blood_group": "O+",
        },
    )
    assert create_pat_resp.status_code == 201
    pat_a_data = create_pat_resp.json()["patient"]
    pat_a_id = pat_a_data["id"]
    pat_a_uid = pat_a_data["profile_id"]
    test_actors["created_patient_ids"].append(pat_a_id)
    test_actors["created_user_ids"].append(pat_a_uid)
    assert "token=" in create_pat_resp.json()["invite_link"]

    sb.auth.admin.update_user_by_id(pat_a_uid, {"password": test_actors["pw"], "email_confirm": True})
    pat_a_token = _sign_in_token(test_actors["pat_a_email"], test_actors["pw"])
    pat_a_hdr = {"Authorization": f"Bearer {pat_a_token}"}

    # 3. Admin cannot read clinical patient records
    assert client.get("/patients", headers=admin_hdr).status_code == 403
    assert client.get(f"/patients/{pat_a_id}", headers=admin_hdr).status_code == 403

    # 4. Admin assigns Doctor 1 to Patient A -> status pending -> Doctor 1 still blocked (403)
    assign_resp = client.post(
        "/admin/access",
        headers=admin_hdr,
        json={"doctor_id": test_actors["doc_id"], "patient_id": pat_a_id},
    )
    assert assign_resp.status_code == 201
    access_id = assign_resp.json()["access"]["id"]
    assert assign_resp.json()["access"]["status"] == "pending"

    assert client.get(f"/patients/{pat_a_id}", headers=doc_hdr).status_code == 403
    assert client.patch(f"/me/access/{access_id}", headers=doc_hdr, json={"action": "approve"}).status_code == 403

    # 5. Patient A approves access -> Doctor 1 sees ONLY Patient A, NOT Patient B
    approve_resp = client.patch(f"/me/access/{access_id}", headers=pat_a_hdr, json={"action": "approve"})
    assert approve_resp.status_code == 200
    assert approve_resp.json()["access"]["status"] == "active"

    doc_patients = client.get("/patients", headers=doc_hdr).json()["items"]
    assert [p["id"] for p in doc_patients] == [pat_a_id]
    assert client.get(f"/patients/{test_actors['pat_b_id']}", headers=doc_hdr).status_code == 403
    assert client.get(f"/patients/{pat_a_id}", headers=doc2_hdr).status_code == 403
    assert client.get(f"/patients/{test_actors['pat_b_id']}", headers=pat_a_hdr).status_code == 403

    # 6. Upload validation & private storage signed URL
    bad_upload = client.post(
        f"/patients/{pat_a_id}/documents",
        headers=doc_hdr,
        files={"file": ("evil.pdf", b"NOT_A_PDF", "application/pdf")},
    )
    assert bad_upload.status_code == 422

    pdf_bytes = _make_pdf_bytes("Metformin 500 mg daily")
    good_upload = client.post(
        f"/patients/{pat_a_id}/documents",
        headers=doc_hdr,
        files={"file": ("lab_report.pdf", pdf_bytes, "application/pdf")},
    )
    assert good_upload.status_code == 201
    doc_row = good_upload.json()["document"]
    doc_id = doc_row["id"]
    test_actors["created_storage_paths"].append(doc_row["storage_path"])

    # Duplicate upload blocked with 409
    dup_upload = client.post(
        f"/patients/{pat_a_id}/documents",
        headers=doc_hdr,
        files={"file": ("lab_report_copy.pdf", pdf_bytes, "application/pdf")},
    )
    assert dup_upload.status_code == 409

    # Signed URL works and fetches PDF bytes
    signed_resp = client.get(f"/documents/{doc_id}/signed-url", headers=doc_hdr)
    assert signed_resp.status_code == 200
    signed_data = signed_resp.json()
    assert signed_data["expires_in"] <= 300
    fetched = httpx.get(signed_data["signed_url"], timeout=10)
    assert fetched.status_code == 200
    assert fetched.content[:4] == b"%PDF"

    # 7. Patient revokes access -> Doctor blocked immediately on next call
    revoke_resp = client.patch(f"/me/access/{access_id}", headers=pat_a_hdr, json={"action": "revoke"})
    assert revoke_resp.status_code == 200
    assert client.get(f"/patients/{pat_a_id}", headers=doc_hdr).status_code == 403
    assert client.get(f"/documents/{doc_id}/signed-url", headers=doc_hdr).status_code == 403

    # 8. Expired access blocked immediately
    past_iso = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
    sb.table("doctor_patient_access").update(
        {"status": "active", "revoked_at": None, "expires_at": past_iso}
    ).eq("id", access_id).execute()
    assert client.get(f"/patients/{pat_a_id}", headers=doc_hdr).status_code == 403

from datetime import datetime, timedelta, timezone
import hashlib
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest
from supabase import create_client

from app.core.auth import get_supabase_admin
from app.core.config import get_settings
from app.main import app

client = TestClient(app)


def _sign_in_token(email: str, password: str) -> str:
    settings = get_settings()
    anon_sb = create_client(settings.SUPABASE_URL, settings.SUPABASE_ANON_KEY)
    return anon_sb.auth.sign_in_with_password({"email": email, "password": password}).session.access_token


@pytest.fixture()
def phase6_context():
    sb = get_supabase_admin()
    tag = uuid4().hex[:8]
    pw = "TestPass#2026!"
    admin_email = f"p6adm-{tag}@medistory-demo.org"
    pat_a_email = f"p6pata-{tag}@medistory-demo.org"
    pat_b_email = f"p6patb-{tag}@medistory-demo.org"

    adm_uid = sb.auth.admin.create_user(
        {"email": admin_email, "password": pw, "email_confirm": True, "user_metadata": {"full_name": "P6 Admin"}}
    ).user.id
    pat_a_uid = sb.auth.admin.create_user(
        {"email": pat_a_email, "password": pw, "email_confirm": True, "user_metadata": {"full_name": "Patient A"}}
    ).user.id
    pat_b_uid = sb.auth.admin.create_user(
        {"email": pat_b_email, "password": pw, "email_confirm": True, "user_metadata": {"full_name": "Patient B"}}
    ).user.id

    sb.table("profiles").upsert(
        [
            {"id": adm_uid, "role": "admin", "full_name": "P6 Admin", "email": admin_email, "is_active": True},
            {"id": pat_a_uid, "role": "patient", "full_name": "Patient A", "email": pat_a_email, "is_active": True},
            {"id": pat_b_uid, "role": "patient", "full_name": "Patient B", "email": pat_b_email, "is_active": True},
        ]
    ).execute()

    pat_a = (
        sb.table("patients")
        .insert(
            {
                "profile_id": pat_a_uid,
                "patient_code": f"SYN-P6A-{tag}",
                "full_name": "Patient A",
                "emergency_contact_name": "Ananya Rao",
                "emergency_contact_phone": "+91-90000-00001",
                "is_synthetic": True,
            }
        )
        .execute()
        .data[0]
    )
    pat_b = (
        sb.table("patients")
        .insert({"profile_id": pat_b_uid, "patient_code": f"SYN-P6B-{tag}", "full_name": "Patient B", "is_synthetic": True})
        .execute()
        .data[0]
    )

    doc_a = (
        sb.table("medical_documents")
        .insert({"patient_id": pat_a["id"], "filename": "a_rx.pdf", "storage_path": f"{pat_a['id']}/a.pdf", "file_hash": f"p6a-{tag}", "processing_status": "done"})
        .execute()
        .data[0]
    )
    sb.table("medical_facts").insert(
        [
            {"patient_id": pat_a["id"], "document_id": doc_a["id"], "category": "allergy", "name": "Penicillin", "normalized_name": "penicillin", "source_page": 1, "source_text": "Penicillin", "source_text_matched": True, "confidence": "high"},
            {"patient_id": pat_a["id"], "document_id": doc_a["id"], "category": "medication", "name": "Metformin", "normalized_name": "metformin", "dosage": "500 mg", "source_page": 1, "source_text": "Metformin 500 mg", "source_text_matched": True, "confidence": "high"},
        ]
    ).execute()

    yield {
        "adm_token": _sign_in_token(admin_email, pw),
        "pat_a_token": _sign_in_token(pat_a_email, pw),
        "pat_a_id": pat_a["id"],
        "pat_b_id": pat_b["id"],
    }

    sb.table("patients").delete().eq("id", pat_a["id"]).execute()
    sb.table("patients").delete().eq("id", pat_b["id"]).execute()
    for uid in (adm_uid, pat_a_uid, pat_b_uid):
        sb.auth.admin.delete_user(uid)


def test_phase6_patient_portal_qr_passport_and_audit(phase6_context):
    sb = get_supabase_admin()
    adm_hdr = {"Authorization": f"Bearer {phase6_context['adm_token']}"}
    pat_hdr = {"Authorization": f"Bearer {phase6_context['pat_a_token']}"}

    # 1. Patient sees ONLY own record; blocked from Patient B and Admin audit
    own_rec = client.get("/me/record", headers=pat_hdr)
    assert own_rec.status_code == 200
    assert own_rec.json()["patient"]["id"] == phase6_context["pat_a_id"]
    assert client.get(f"/patients/{phase6_context['pat_b_id']}", headers=pat_hdr).status_code == 403
    assert client.get("/admin/audit", headers=pat_hdr).status_code == 403

    # 2. QR Share creates SHA-256 hashed session; public /share/{token} returns emergency-only view
    share_res = client.post("/me/share", headers=pat_hdr, json={"ttl_minutes": 15})
    assert share_res.status_code == 201
    share_data = share_res.json()
    token = share_data["token"]
    session_id = share_data["session_id"]

    # Confirm only SHA-256 hash stored
    db_sess = sb.table("patient_sharing_sessions").select("*").eq("id", session_id).execute().data[0]
    assert db_sess["token_hash"] == hashlib.sha256(token.encode()).hexdigest()

    pub = client.get(f"/share/{token}")
    assert pub.status_code == 200
    pub_json = pub.json()
    assert pub_json["allergies"][0]["name"] == "Penicillin"
    assert "documents" not in pub_json
    assert pub_json["access_count"] == 1

    # 3. Revoke QR share -> immediately blocked (403)
    rev = client.delete(f"/me/share/{session_id}", headers=pat_hdr)
    assert rev.status_code == 200
    assert client.get(f"/share/{token}").status_code == 403

    # 4. Expired QR share -> blocked (403)
    past = (datetime.now(timezone.utc) - timedelta(minutes=2)).isoformat()
    sb.table("patient_sharing_sessions").update({"revoked_at": None, "expires_at": past}).eq("id", session_id).execute()
    assert client.get(f"/share/{token}").status_code == 403

    # 5. Audit logs capture sensitive actions without clinical content
    audit_res = client.get("/admin/audit?limit=50", headers=adm_hdr)
    assert audit_res.status_code == 200
    actions = {row["action"] for row in audit_res.json()["items"]}
    assert "patient.view_own_record" in actions
    assert "passport.share_create" in actions
    assert "passport.public_view" in actions
    assert "passport.share_revoke" in actions

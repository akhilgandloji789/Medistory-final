from datetime import datetime, timezone
import hashlib
import hmac
from urllib.parse import unquote

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from app.core.audit import extract_client_ip, write_audit_log
from app.core.auth import AuthenticatedUser, get_supabase_admin, require_role
from app.core.config import get_settings
from app.core.rate_limit import enforce_share_rate_limit
from app.core.security import AppError

router = APIRouter(tags=["passport-share"])


def _medistory_hmac_key() -> bytes:
    settings = get_settings()
    raw = (settings.SUPABASE_SERVICE_ROLE_KEY or settings.GEMINI_API_KEY or "medistory-id-key").encode("utf-8")
    return hashlib.sha256(b"medistory-permanent-id-v1:" + raw).digest()


def format_medistory_number(patient: dict) -> str:
    """Derive a permanent Aadhaar-style 12-digit MedistoryID number from patient identity."""
    digest = hashlib.sha256(f"{patient['id']}:{patient['patient_code']}".encode("utf-8")).digest()
    digits = "".join(str(b % 10) for b in digest[:12])
    return f"{digits[:4]} {digits[4:8]} {digits[8:12]}"


def make_medistory_token(patient: dict) -> str:
    """Return the single permanent HMAC-authenticated MedistoryID QR token for a patient."""
    msg = f"{patient['id']}:{patient['patient_code']}".encode("utf-8")
    sig = hmac.new(_medistory_hmac_key(), msg, hashlib.sha256).hexdigest()[:20]
    return f"{patient['patient_code']}.{sig}"


def _extract_token_from_scan(raw_value: str) -> str:
    text = unquote((raw_value or "").strip())
    if "/medistory-id/" in text:
        text = text.split("/medistory-id/", 1)[1]
    text = text.split("?", 1)[0].split("#", 1)[0].strip().strip("/")
    return text


def verify_medistory_token(raw_input: str) -> dict:
    """Verify a permanent MedistoryID token or scanned QR URL and return the matching patient row."""
    token = _extract_token_from_scan(raw_input)
    if "." not in token:
        raise AppError(403, "INVALID_MEDISTORY_ID", "Invalid or unauthenticated MedistoryID QR code")

    code_part, sig_part = token.rsplit(".", 1)
    code_clean = code_part.strip()
    sig_clean = sig_part.strip().lower()
    if not code_clean or not sig_clean:
        raise AppError(403, "INVALID_MEDISTORY_ID", "Invalid or unauthenticated MedistoryID QR code")

    sb = get_supabase_admin()
    rows = (
        sb.table("patients")
        .select("*")
        .eq("patient_code", code_clean)
        .limit(1)
        .execute()
        .data
        or []
    )
    if not rows:
        raise AppError(404, "PATIENT_NOT_FOUND", "No MedistoryID record matches this QR code")

    patient = rows[0]
    expected_token = make_medistory_token(patient)
    expected_sig = expected_token.rsplit(".", 1)[1]
    if not hmac.compare_digest(sig_clean, expected_sig):
        raise AppError(403, "INVALID_MEDISTORY_ID", "MedistoryID QR signature could not be authenticated")

    return patient


def build_emergency_passport_data(patient: dict) -> dict:
    """Build MedistoryID summary data for a patient (no raw PDFs or full document pages)."""
    sb = get_supabase_admin()
    pid = patient["id"]
    facts = (
        sb.table("medical_facts")
        .select("category, name, normalized_name, dosage, frequency, event_date")
        .eq("patient_id", pid)
        .neq("verification_status", "rejected")
        .order("event_date", desc=True)
        .execute()
        .data
        or []
    )

    conditions = []
    seen_cond = set()
    allergies = []
    seen_all = set()
    meds = {}
    procs = []
    seen_proc = set()

    for f in facts:
        cat = f["category"]
        if cat in ("diagnosis", "condition") and f["normalized_name"] not in seen_cond:
            seen_cond.add(f["normalized_name"])
            conditions.append({"name": f["name"], "date": f.get("event_date")})
        elif cat == "allergy" and f["normalized_name"] not in seen_all:
            seen_all.add(f["normalized_name"])
            allergies.append({"name": f["name"], "date": f.get("event_date")})
        elif cat == "medication" and f["normalized_name"] not in meds:
            meds[f["normalized_name"]] = {
                "name": f["name"],
                "dosage": f.get("dosage"),
                "frequency": f.get("frequency"),
                "documented_date": f.get("event_date"),
            }
        elif cat == "procedure" and f["normalized_name"] not in seen_proc:
            seen_proc.add(f["normalized_name"])
            procs.append({"name": f["name"], "date": f.get("event_date")})

    dated = [f["event_date"] for f in facts if f.get("event_date")]
    token = make_medistory_token(patient)
    return {
        "patient_id": patient["id"],
        "patient_code": patient["patient_code"],
        "full_name": patient.get("full_name"),
        "date_of_birth": patient.get("date_of_birth"),
        "sex": patient.get("sex"),
        "blood_group": patient.get("blood_group"),
        "medistory_number": format_medistory_number(patient),
        "medistory_token": token,
        "permanent": True,
        "documented_conditions": conditions,
        "allergies": allergies,
        "latest_documented_medications": list(meds.values()),
        "procedures": procs,
        "emergency_contact": {
            "name": patient.get("emergency_contact_name"),
            "phone": patient.get("emergency_contact_phone"),
        },
        "last_updated": max(dated) if dated else patient.get("created_at"),
        "disclaimer": "Authenticated MedistoryID. AI-assisted clinical overview, for clinician review, not a diagnosis.",
    }


class ScanMedistoryIDRequest(BaseModel):
    token_or_url: str = Field(min_length=4, max_length=600)


@router.get("/medistory-id/{token}")
def view_permanent_medistory_id(token: str, request: Request):
    """Verify and return the public/authenticated MedistoryID card overview for a permanent QR scan."""
    client_ip = extract_client_ip(request) or "unknown"
    enforce_share_rate_limit(client_ip, token[:12])

    patient = verify_medistory_token(token)
    write_audit_log(
        actor_id=None,
        action="medistory_id.public_view",
        resource_type="patient",
        resource_id=patient["id"],
        patient_id=patient["id"],
        request=request,
    )
    data = build_emergency_passport_data(patient)
    return {
        **data,
        "authenticated": True,
        "expires_at": None,
    }


@router.post("/medistory-id/scan")
def doctor_scan_medistory_id(
    body: ScanMedistoryIDRequest,
    request: Request,
    user: AuthenticatedUser = Depends(require_role("doctor")),
):
    """
    Doctor scans a patient's permanent MedistoryID QR.
    1. Authenticates the HMAC-signed MedistoryID token.
    2. Saves/links the patient in this doctor's account (active doctor_patient_access) even for new doctors.
    3. Returns patient profile, all uploaded reports, weaknesses/discrepancies, and facts for immediate review + AI chat.
    """
    patient = verify_medistory_token(body.token_or_url)
    pid = patient["id"]
    sb = get_supabase_admin()
    now_iso = datetime.now(timezone.utc).isoformat()

    existing_access = (
        sb.table("doctor_patient_access")
        .select("*")
        .eq("doctor_id", user.id)
        .eq("patient_id", pid)
        .limit(1)
        .execute()
        .data
        or []
    )
    if existing_access:
        access_row = (
            sb.table("doctor_patient_access")
            .update(
                {
                    "status": "active",
                    "consent_given_at": now_iso,
                    "revoked_at": None,
                    "expires_at": None,
                }
            )
            .eq("id", existing_access[0]["id"])
            .execute()
            .data[0]
        )
    else:
        access_row = (
            sb.table("doctor_patient_access")
            .insert(
                {
                    "doctor_id": user.id,
                    "patient_id": pid,
                    "status": "active",
                    "granted_by": patient.get("profile_id") or user.id,
                    "consent_given_at": now_iso,
                }
            )
            .execute()
            .data[0]
        )

    docs = (
        sb.table("medical_documents")
        .select("id, filename, doc_type, hospital_name, document_date, page_count, processing_status, error_message, created_at")
        .eq("patient_id", pid)
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    facts = (
        sb.table("medical_facts")
        .select("id, category, name, normalized_name, value, unit, dosage, frequency, event_date, verification_status, source_page, source_text, document_id")
        .eq("patient_id", pid)
        .neq("verification_status", "rejected")
        .order("event_date", desc=True)
        .execute()
        .data
        or []
    )
    discrepancies = (
        sb.table("discrepancies")
        .select("id, type, severity, explanation, status")
        .eq("patient_id", pid)
        .eq("status", "open")
        .execute()
        .data
        or []
    )
    missing = (
        sb.table("missing_items")
        .select("id, type, description, priority, status")
        .eq("patient_id", pid)
        .eq("status", "open")
        .execute()
        .data
        or []
    )

    write_audit_log(
        actor_id=user.id,
        action="medistory_id.doctor_scan",
        resource_type="patient",
        resource_id=pid,
        patient_id=pid,
        request=request,
        metadata={"doctor_email": user.email, "access_id": access_row.get("id")},
    )

    medistory_card = build_emergency_passport_data(patient)
    return {
        "authenticated": True,
        "linked_to_doctor": True,
        "access": access_row,
        "patient": patient,
        "medistory_id": medistory_card,
        "documents": docs,
        "facts": facts,
        "allergies": [f for f in facts if f["category"] == "allergy"],
        "medications": [f for f in facts if f["category"] == "medication"],
        "conditions": [f for f in facts if f["category"] in ("diagnosis", "condition")],
        "labs": [f for f in facts if f["category"] == "lab"],
        "open_discrepancies": discrepancies,
        "open_missing": missing,
        "counts": {
            "documents": len(docs),
            "facts": len(facts),
            "open_discrepancies": len(discrepancies),
            "open_missing": len(missing),
        },
    }


@router.get("/share/{token}")
def view_public_emergency_passport(token: str, request: Request):
    """Public short-lived emergency passport view via SHA-256 hashed 32-byte token."""
    client_ip = extract_client_ip(request) or "unknown"
    enforce_share_rate_limit(client_ip, token[:8])

    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    sb = get_supabase_admin()

    session_resp = (
        sb.table("patient_sharing_sessions")
        .select("*")
        .eq("token_hash", token_hash)
        .limit(1)
        .execute()
    )
    if not session_resp.data:
        raise AppError(404, "SHARE_NOT_FOUND", "Emergency passport link is invalid or expired")

    sess = session_resp.data[0]
    if sess.get("revoked_at") is not None:
        raise AppError(403, "SHARE_REVOKED", "This emergency passport link has been revoked by the patient")

    exp_dt = datetime.fromisoformat(sess["expires_at"].replace("Z", "+00:00"))
    if exp_dt <= datetime.now(timezone.utc):
        raise AppError(403, "SHARE_EXPIRED", "This emergency passport link has expired")

    patient_resp = sb.table("patients").select("*").eq("id", sess["patient_id"]).limit(1).execute()
    if not patient_resp.data:
        raise AppError(404, "PATIENT_NOT_FOUND", "Patient record not found")
    patient = patient_resp.data[0]

    new_count = (sess.get("access_count") or 0) + 1
    sb.table("patient_sharing_sessions").update({"access_count": new_count}).eq("id", sess["id"]).execute()

    write_audit_log(
        actor_id=None,
        action="passport.public_view",
        resource_type="patient_sharing_session",
        resource_id=sess["id"],
        patient_id=patient["id"],
        request=request,
        metadata={"access_count": new_count},
    )

    passport = build_emergency_passport_data(patient)
    return {
        **passport,
        "expires_at": sess["expires_at"],
        "access_count": new_count,
    }

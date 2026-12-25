from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, EmailStr, Field

from app.core.access import validate_uuid
from app.core.audit import write_audit_log
from app.core.auth import AuthenticatedUser, get_supabase_admin, require_role
from app.core.config import get_settings
from app.core.security import AppError

router = APIRouter(prefix="/admin", tags=["admin"])


class CreateDoctorRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=120)
    specialty: Optional[str] = Field(default=None, max_length=120)
    redirect_to: Optional[str] = None


class CreatePatientRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=120)
    patient_code: str = Field(min_length=2, max_length=40)
    date_of_birth: Optional[str] = None
    sex: Optional[str] = Field(default=None, max_length=20)
    blood_group: Optional[str] = Field(default=None, max_length=10)
    emergency_contact_name: Optional[str] = Field(default=None, max_length=120)
    emergency_contact_phone: Optional[str] = Field(default=None, max_length=40)
    redirect_to: Optional[str] = None


class AssignAccessRequest(BaseModel):
    doctor_id: str
    patient_id: str
    expires_at: Optional[str] = None


class UpdateAdminAccessRequest(BaseModel):
    action: str = Field(pattern="^(revoke)$")


def _invite_user(email: str, full_name: str, redirect_to: Optional[str]) -> tuple[str, str]:
    """Create invitation-only Supabase Auth user and return (user_id, action_link)."""
    sb = get_supabase_admin()
    settings = get_settings()
    target_redirect = redirect_to or f"{settings.cors_origin_list[0].rstrip('/')}/accept-invitation"
    try:
        res = sb.auth.admin.generate_link(
            {
                "type": "invite",
                "email": email,
                "options": {
                    "data": {"full_name": full_name},
                    "redirect_to": target_redirect,
                },
            }
        )
        user_id = res.user.id
        action_link = res.properties.action_link
        return user_id, action_link
    except Exception as exc:
        msg = str(exc).lower()
        if "already" in msg or "exists" in msg or "duplicate" in msg:
            raise AppError(409, "USER_EXISTS", "A user with this email already exists") from exc
        raise AppError(400, "INVITE_FAILED", "Could not create invited user account") from exc


@router.get("/doctors")
def list_doctors(_admin: AuthenticatedUser = Depends(require_role("admin"))):
    sb = get_supabase_admin()
    resp = (
        sb.table("profiles")
        .select("id, full_name, email, specialty, is_active, created_at")
        .eq("role", "doctor")
        .order("created_at", desc=True)
        .execute()
    )
    return {"items": resp.data or []}


@router.post("/doctors", status_code=201)
def create_doctor(
    body: CreateDoctorRequest,
    request: Request,
    admin: AuthenticatedUser = Depends(require_role("admin")),
):
    sb = get_supabase_admin()
    user_id, invite_link = _invite_user(body.email, body.full_name, body.redirect_to)

    profile_resp = (
        sb.table("profiles")
        .upsert(
            {
                "id": user_id,
                "role": "doctor",
                "full_name": body.full_name,
                "email": body.email,
                "specialty": body.specialty,
                "is_active": True,
            }
        )
        .execute()
    )
    write_audit_log(
        actor_id=admin.id,
        action="admin.create_doctor",
        resource_type="profile",
        resource_id=user_id,
        request=request,
        metadata={"role": "doctor"},
    )
    profile = (profile_resp.data or [{}])[0]
    return {"doctor": profile, "invite_link": invite_link}


@router.get("/patients")
def list_patients_admin(_admin: AuthenticatedUser = Depends(require_role("admin"))):
    sb = get_supabase_admin()
    resp = (
        sb.table("patients")
        .select(
            "id, profile_id, patient_code, full_name, date_of_birth, sex, blood_group, "
            "emergency_contact_name, emergency_contact_phone, is_synthetic, created_at"
        )
        .order("created_at", desc=True)
        .execute()
    )
    return {"items": resp.data or []}


@router.post("/patients", status_code=201)
def create_patient(
    body: CreatePatientRequest,
    request: Request,
    admin: AuthenticatedUser = Depends(require_role("admin")),
):
    sb = get_supabase_admin()
    existing_code = (
        sb.table("patients").select("id").eq("patient_code", body.patient_code).limit(1).execute()
    )
    if existing_code.data:
        raise AppError(409, "DUPLICATE_PATIENT_CODE", "Patient code already exists")

    user_id, invite_link = _invite_user(body.email, body.full_name, body.redirect_to)
    sb.table("profiles").upsert(
        {
            "id": user_id,
            "role": "patient",
            "full_name": body.full_name,
            "email": body.email,
            "is_active": True,
        }
    ).execute()

    patient_resp = (
        sb.table("patients")
        .insert(
            {
                "profile_id": user_id,
                "patient_code": body.patient_code,
                "full_name": body.full_name,
                "date_of_birth": body.date_of_birth,
                "sex": body.sex,
                "blood_group": body.blood_group,
                "emergency_contact_name": body.emergency_contact_name,
                "emergency_contact_phone": body.emergency_contact_phone,
                "is_synthetic": True,
            }
        )
        .execute()
    )
    patient = (patient_resp.data or [{}])[0]
    write_audit_log(
        actor_id=admin.id,
        action="admin.create_patient",
        resource_type="patient",
        resource_id=patient.get("id"),
        patient_id=patient.get("id"),
        request=request,
        metadata={"patient_code": body.patient_code},
    )
    return {"patient": patient, "invite_link": invite_link}


@router.get("/access")
def list_access_admin(_admin: AuthenticatedUser = Depends(require_role("admin"))):
    sb = get_supabase_admin()
    resp = (
        sb.table("doctor_patient_access")
        .select(
            "id, doctor_id, patient_id, status, granted_by, consent_given_at, expires_at, revoked_at, created_at, "
            "doctor:profiles!doctor_patient_access_doctor_id_fkey(id, full_name, email, specialty), "
            "patient:patients(id, patient_code, full_name)"
        )
        .order("created_at", desc=True)
        .execute()
    )
    return {"items": resp.data or []}


@router.post("/access", status_code=201)
def assign_doctor_to_patient(
    body: AssignAccessRequest,
    request: Request,
    admin: AuthenticatedUser = Depends(require_role("admin")),
):
    doctor_id = validate_uuid(body.doctor_id, "doctor_id")
    patient_id = validate_uuid(body.patient_id, "patient_id")
    sb = get_supabase_admin()

    doc_check = (
        sb.table("profiles")
        .select("id, role")
        .eq("id", doctor_id)
        .eq("role", "doctor")
        .limit(1)
        .execute()
    )
    if not doc_check.data:
        raise AppError(404, "DOCTOR_NOT_FOUND", "Doctor account not found")

    pat_check = sb.table("patients").select("id").eq("id", patient_id).limit(1).execute()
    if not pat_check.data:
        raise AppError(404, "PATIENT_NOT_FOUND", "Patient record not found")

    existing = (
        sb.table("doctor_patient_access")
        .select("id, status")
        .eq("doctor_id", doctor_id)
        .eq("patient_id", patient_id)
        .limit(1)
        .execute()
    )
    payload = {
        "doctor_id": doctor_id,
        "patient_id": patient_id,
        "status": "pending",
        "granted_by": admin.id,
        "consent_given_at": None,
        "expires_at": body.expires_at,
        "revoked_at": None,
    }
    if existing.data:
        resp = (
            sb.table("doctor_patient_access")
            .update(payload)
            .eq("id", existing.data[0]["id"])
            .execute()
        )
    else:
        resp = sb.table("doctor_patient_access").insert(payload).execute()

    row = (resp.data or [{}])[0]
    write_audit_log(
        actor_id=admin.id,
        action="admin.assign_access",
        resource_type="doctor_patient_access",
        resource_id=row.get("id"),
        patient_id=patient_id,
        request=request,
        metadata={"doctor_id": doctor_id, "status": "pending"},
    )
    return {"access": row}


@router.patch("/access/{access_id}")
def admin_update_access(
    access_id: str,
    body: UpdateAdminAccessRequest,
    request: Request,
    admin: AuthenticatedUser = Depends(require_role("admin")),
):
    aid = validate_uuid(access_id, "access_id")
    sb = get_supabase_admin()
    existing = sb.table("doctor_patient_access").select("*").eq("id", aid).limit(1).execute()
    if not existing.data:
        raise AppError(404, "ACCESS_NOT_FOUND", "Access assignment not found")

    now_iso = datetime.now(timezone.utc).isoformat()
    resp = (
        sb.table("doctor_patient_access")
        .update({"status": "revoked", "revoked_at": now_iso})
        .eq("id", aid)
        .execute()
    )
    row = (resp.data or [{}])[0]
    write_audit_log(
        actor_id=admin.id,
        action="admin.revoke_access",
        resource_type="doctor_patient_access",
        resource_id=aid,
        patient_id=row.get("patient_id"),
        request=request,
        metadata={"action": body.action},
    )
    return {"access": row}


@router.get("/stats")
def admin_stats(_admin: AuthenticatedUser = Depends(require_role("admin"))):
    sb = get_supabase_admin()
    doctors = sb.table("profiles").select("id", count="exact").eq("role", "doctor").execute()
    patients = sb.table("patients").select("id", count="exact").execute()
    active_access = (
        sb.table("doctor_patient_access").select("id", count="exact").eq("status", "active").execute()
    )
    documents = sb.table("medical_documents").select("id, processing_status", count="exact").execute()
    discrepancies = (
        sb.table("discrepancies").select("id", count="exact").eq("status", "open").execute()
    )

    doc_rows = documents.data or []
    status_counts: dict[str, int] = {}
    for row in doc_rows:
        st = row.get("processing_status", "unknown")
        status_counts[st] = status_counts.get(st, 0) + 1

    chart_series = [
        {"status": key, "count": status_counts.get(key, 0)}
        for key in ["uploaded", "extracting", "analysing", "done", "failed"]
    ]

    return {
        "cards": {
            "doctors": doctors.count or 0,
            "patients": patients.count or 0,
            "active_consents": active_access.count or 0,
            "documents": documents.count or 0,
            "open_discrepancies": discrepancies.count or 0,
        },
        "chart": chart_series,
    }


@router.get("/audit")
def admin_audit_logs(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    action: Optional[str] = None,
    _admin: AuthenticatedUser = Depends(require_role("admin")),
):
    sb = get_supabase_admin()
    query = (
        sb.table("audit_logs")
        .select(
            "id, actor_id, action, patient_id, resource_type, resource_id, ip, created_at, metadata, "
            "actor:profiles!audit_logs_actor_id_fkey(full_name, email, role)",
            count="exact",
        )
        .order("created_at", desc=True)
    )
    if action:
        query = query.ilike("action", f"%{action}%")
    resp = query.range(offset, offset + limit - 1).execute()
    return {"items": resp.data or [], "total": resp.count or 0}

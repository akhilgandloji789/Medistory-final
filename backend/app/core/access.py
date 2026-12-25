from datetime import datetime, timezone
from uuid import UUID

from fastapi import Depends

from app.core.auth import AuthenticatedUser, get_current_user, get_supabase_admin
from app.core.security import AppError


def validate_uuid(value: str, label: str = "id") -> str:
    try:
        return str(UUID(value))
    except ValueError as exc:
        raise AppError(422, "INVALID_ID", f"Invalid UUID for {label}") from exc


def verify_patient_access(patient_id: str, user: AuthenticatedUser) -> dict:
    """
    Central authorization gate for every patient-scoped endpoint.
    - Admin: denied (stats and audit only).
    - Patient: own record only (patients.profile_id == user.id).
    - Doctor: active, unrevoked, unexpired doctor_patient_access row required.
    """
    pid = validate_uuid(patient_id, "patient_id")
    sb = get_supabase_admin()

    if user.role == "admin":
        raise AppError(403, "FORBIDDEN", "Admins do not have access to clinical patient records")

    if user.role == "patient":
        resp = sb.table("patients").select("*").eq("id", pid).limit(1).execute()
        rows = resp.data or []
        if not rows or rows[0].get("profile_id") != user.id:
            raise AppError(403, "FORBIDDEN", "You can only access your own clinical record")
        return rows[0]

    if user.role == "doctor":
        access_resp = (
            sb.table("doctor_patient_access")
            .select("*")
            .eq("doctor_id", user.id)
            .eq("patient_id", pid)
            .limit(1)
            .execute()
        )
        access_rows = access_resp.data or []
        if not access_rows:
            raise AppError(403, "ACCESS_DENIED", "You are not assigned to this patient")

        row = access_rows[0]
        if row.get("revoked_at") is not None or row.get("status") != "active":
            raise AppError(403, "ACCESS_DENIED", "Patient consent is not active for this record")

        expires_at = row.get("expires_at")
        if expires_at:
            exp_dt = datetime.fromisoformat(expires_at.replace("Z", "+00:00"))
            if exp_dt <= datetime.now(timezone.utc):
                sb.table("doctor_patient_access").update({"status": "expired"}).eq("id", row["id"]).execute()
                raise AppError(403, "ACCESS_EXPIRED", "Doctor access to this patient has expired")

        patient_resp = sb.table("patients").select("*").eq("id", pid).limit(1).execute()
        patient_rows = patient_resp.data or []
        if not patient_rows:
            raise AppError(404, "PATIENT_NOT_FOUND", "Patient record not found")
        return patient_rows[0]

    raise AppError(403, "FORBIDDEN", "Unauthorized role")


def require_patient_access(
    patient_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
) -> tuple[AuthenticatedUser, dict]:
    """FastAPI dependency returning (user, patient_row) after enforcing access."""
    patient = verify_patient_access(patient_id, user)
    return user, patient


def resolve_self_patient(user: AuthenticatedUser) -> dict:
    """Resolve the patient row linked to an authenticated patient user."""
    if user.role != "patient":
        raise AppError(403, "FORBIDDEN", "Only patients can access self-service endpoints")
    sb = get_supabase_admin()
    resp = sb.table("patients").select("*").eq("profile_id", user.id).limit(1).execute()
    rows = resp.data or []
    if not rows:
        raise AppError(404, "PATIENT_NOT_FOUND", "No patient record is linked to your account")
    return rows[0]

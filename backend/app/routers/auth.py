from typing import Literal, Optional

from fastapi import APIRouter, Depends, Request
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field

from app.core.audit import write_audit_log
from app.core.auth import (
    AuthenticatedUser,
    bearer_scheme,
    ensure_supabase_auth_uuid,
    get_current_user,
    get_supabase_admin,
    verify_auth_token,
)
from app.core.config import Settings, get_settings
from app.core.security import AppError

router = APIRouter(tags=["auth"])


class OnboardRequest(BaseModel):
    role: Literal["patient", "doctor"]
    full_name: Optional[str] = Field(default=None, max_length=120)
    specialty: Optional[str] = Field(default=None, max_length=120)


@router.get("/me")
def read_current_user(user: AuthenticatedUser = Depends(get_current_user)):
    """Return the authenticated user's profile and authoritative backend role."""
    return {
        "id": user.id,
        "email": user.email,
        "role": user.role,
        "full_name": user.full_name,
        "specialty": user.specialty,
        "is_active": user.is_active,
    }


@router.post("/auth/onboard")
def onboard_authenticated_user(
    body: OnboardRequest,
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    settings: Settings = Depends(get_settings),
):
    """Provision profile & patient chart for a newly registered Email or Google OAuth user."""
    if not credentials or not credentials.credentials:
        raise AppError(401, "UNAUTHORIZED", "Authentication credentials required")

    claims = verify_auth_token(credentials.credentials, settings)
    sb = get_supabase_admin()

    if claims.get("provider") == "firebase":
        email = (claims.get("email") or "").strip().lower()
        if not email:
            raise AppError(401, "UNAUTHORIZED", "Firebase token missing email")
        display_name = (body.full_name or claims.get("name") or email.split("@")[0]).strip()
        user_id = ensure_supabase_auth_uuid(email, display_name)
    else:
        user_id = claims.get("sub")
        if not user_id:
            raise AppError(401, "UNAUTHORIZED", "Invalid authentication subject")
        email = claims.get("email") or ""
        if not email:
            try:
                u = sb.auth.admin.get_user_by_id(user_id)
                email = getattr(getattr(u, "user", None), "email", "") or ""
            except Exception:
                email = ""

    existing_resp = sb.table("profiles").select("*").eq("id", user_id).limit(1).execute()
    existing = existing_resp.data[0] if existing_resp.data else None

    if existing:
        if not existing.get("is_active", True):
            raise AppError(403, "ACCOUNT_DISABLED", "Account is disabled")
        existing_role = existing.get("role")
        # Never overwrite admin or already-provisioned non-default role; only allow upgrading
        # fresh trigger-created 'patient' profile to 'doctor' when no patient chart exists yet.
        if existing_role != body.role:
            has_patient_chart = bool(
                sb.table("patients").select("id").eq("profile_id", user_id).limit(1).execute().data
            )
            if existing_role == "patient" and body.role == "doctor" and not has_patient_chart:
                upd = (
                    sb.table("profiles")
                    .update(
                        {
                            "role": "doctor",
                            "full_name": (body.full_name or existing.get("full_name") or email.split("@")[0]).strip(),
                            "specialty": (body.specialty or existing.get("specialty") or "General Medicine").strip(),
                        }
                    )
                    .eq("id", user_id)
                    .execute()
                )
                existing = upd.data[0]
            else:
                raise AppError(
                    409,
                    "ROLE_MISMATCH",
                    f"This account is already registered as '{existing_role}'. Please select '{existing_role}' to continue.",
                )
        elif body.full_name and not existing.get("full_name"):
            upd = (
                sb.table("profiles")
                .update({"full_name": body.full_name.strip()})
                .eq("id", user_id)
                .execute()
            )
            existing = upd.data[0]
        profile_row = existing
    else:
        display_name = (body.full_name or email.split("@")[0] or "Medistory User").strip()
        inserted = (
            sb.table("profiles")
            .upsert(
                {
                    "id": user_id,
                    "role": body.role,
                    "full_name": display_name,
                    "email": email,
                    "specialty": body.specialty.strip() if (body.role == "doctor" and body.specialty) else None,
                    "is_active": True,
                }
            )
            .execute()
        )
        profile_row = inserted.data[0]

    if profile_row["role"] == "patient":
        pat_existing = sb.table("patients").select("id").eq("profile_id", user_id).limit(1).execute().data
        if not pat_existing:
            display_name = profile_row.get("full_name") or email.split("@")[0] or "Patient"
            sb.table("patients").insert(
                {
                    "profile_id": user_id,
                    "patient_code": f"SYN-{user_id[:8].upper()}",
                    "full_name": display_name,
                    "is_synthetic": True,
                }
            ).execute()

    write_audit_log(
        actor_id=user_id,
        action="auth.onboard",
        resource_type="profile",
        resource_id=user_id,
        request=request,
        metadata={"role": profile_row["role"]},
    )
    return {
        "id": profile_row["id"],
        "email": profile_row.get("email") or email,
        "role": profile_row["role"],
        "full_name": profile_row.get("full_name") or "",
        "specialty": profile_row.get("specialty"),
        "is_active": bool(profile_row.get("is_active", True)),
    }

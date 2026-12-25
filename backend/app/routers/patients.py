from datetime import datetime, timezone
from typing import Optional
from uuid import uuid4
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from app.core.access import require_patient_access
from app.core.audit import write_audit_log
from app.core.auth import AuthenticatedUser, get_current_user, get_supabase_admin
from app.core.security import AppError

router = APIRouter(prefix="/patients", tags=["patients"])


class DoctorCreatePatientRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    date_of_birth: Optional[str] = Field(default=None, max_length=20)
    sex: Optional[str] = Field(default=None, max_length=20)
    blood_group: Optional[str] = Field(default=None, max_length=12)
    patient_code: Optional[str] = Field(default=None, max_length=32)


@router.post("", status_code=201)
def create_walkin_patient(
    body: DoctorCreatePatientRequest,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Allow an authenticated doctor to create a synthetic walk-in patient record and link active access for uploading PDFs."""
    if user.role != "doctor":
        raise AppError(403, "FORBIDDEN", "Only clinicians can register walk-in patient charts for upload")

    sb = get_supabase_admin()
    code = (body.patient_code or "").strip().upper() or f"SYN-DOC-{uuid4().hex[:6].upper()}"
    now_iso = datetime.now(timezone.utc).isoformat()

    existing_code = sb.table("patients").select("id").eq("patient_code", code).limit(1).execute().data
    if existing_code:
        code = f"{code[:16]}-{uuid4().hex[:4].upper()}"

    patient = (
        sb.table("patients")
        .insert(
            {
                "patient_code": code,
                "full_name": body.full_name.strip(),
                "date_of_birth": (body.date_of_birth or "").strip() or None,
                "sex": (body.sex or "").strip() or None,
                "blood_group": (body.blood_group or "").strip() or None,
                "is_synthetic": True,
            }
        )
        .execute()
        .data[0]
    )

    access = (
        sb.table("doctor_patient_access")
        .insert(
            {
                "doctor_id": user.id,
                "patient_id": patient["id"],
                "status": "active",
                "granted_by": user.id,
                "consent_given_at": now_iso,
            }
        )
        .execute()
        .data[0]
    )

    write_audit_log(
        actor_id=user.id,
        action="patient.doctor_create",
        resource_type="patient",
        resource_id=patient["id"],
        patient_id=patient["id"],
        request=request,
        metadata={"patient_code": code},
    )
    patient["access"] = access
    return {"patient": patient}


@router.get("")
def list_accessible_patients(user: AuthenticatedUser = Depends(get_current_user)):
    """List patients accessible to the authenticated doctor or patient."""
    sb = get_supabase_admin()

    if user.role == "admin":
        raise AppError(403, "FORBIDDEN", "Admins cannot access patient clinical lists")

    if user.role == "patient":
        resp = sb.table("patients").select("*").eq("profile_id", user.id).execute()
        return {"items": resp.data or []}

    if user.role == "doctor":
        access_resp = (
            sb.table("doctor_patient_access")
            .select("id, patient_id, status, expires_at, revoked_at, consent_given_at")
            .eq("doctor_id", user.id)
            .eq("status", "active")
            .is_("revoked_at", "null")
            .execute()
        )
        now = datetime.now(timezone.utc)
        valid_ids: list[str] = []
        access_by_pid: dict[str, dict] = {}
        for row in access_resp.data or []:
            exp = row.get("expires_at")
            if exp:
                exp_dt = datetime.fromisoformat(exp.replace("Z", "+00:00"))
                if exp_dt <= now:
                    sb.table("doctor_patient_access").update({"status": "expired"}).eq("id", row["id"]).execute()
                    continue
            pid = row["patient_id"]
            valid_ids.append(pid)
            access_by_pid[pid] = row

        if not valid_ids:
            return {"items": []}

        patients_resp = (
            sb.table("patients")
            .select("*")
            .in_("id", valid_ids)
            .order("created_at", desc=True)
            .execute()
        )
        items = []
        for p in patients_resp.data or []:
            p["access"] = access_by_pid.get(p["id"])
            items.append(p)
        return {"items": items}

    raise AppError(403, "FORBIDDEN", "Unauthorized role")


@router.get("/{patient_id}")
def get_patient_detail(
    request: Request,
    ctx: tuple[AuthenticatedUser, dict] = Depends(require_patient_access),
):
    user, patient = ctx
    write_audit_log(
        actor_id=user.id,
        action="record.view",
        resource_type="patient",
        resource_id=patient["id"],
        patient_id=patient["id"],
        request=request,
    )
    return {"patient": patient}


@router.get("/{patient_id}/overview")
def get_patient_overview(
    request: Request,
    ctx: tuple[AuthenticatedUser, dict] = Depends(require_patient_access),
):
    user, patient = ctx
    pid = patient["id"]
    sb = get_supabase_admin()

    docs = (
        sb.table("medical_documents")
        .select("id, filename, doc_type, hospital_name, document_date, page_count, processing_status, created_at")
        .eq("patient_id", pid)
        .order("created_at", desc=True)
        .execute()
    )
    facts = (
        sb.table("medical_facts")
        .select("id, category, name, normalized_name, value, unit, dosage, frequency, event_date, verification_status, source_page, document_id")
        .eq("patient_id", pid)
        .neq("verification_status", "rejected")
        .order("event_date", desc=True)
        .execute()
    )
    all_discrepancies = (
        sb.table("discrepancies")
        .select("id, type, severity, explanation, status, resolution_note")
        .eq("patient_id", pid)
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    open_discrepancies = [d for d in all_discrepancies if d.get("status") == "open"]
    resolved_discrepancies = [d for d in all_discrepancies if d.get("status") in ("reviewed", "resolved")]
    missing = (
        sb.table("missing_items")
        .select("id, type, description, priority, status")
        .eq("patient_id", pid)
        .eq("status", "open")
        .execute()
    )

    fact_rows = facts.data or []
    meds = [f for f in fact_rows if f["category"] == "medication"][:10]
    allergies = [f for f in fact_rows if f["category"] == "allergy"][:10]
    unverified_count = sum(1 for f in fact_rows if f["verification_status"] in ("unverified", "uncertain"))

    write_audit_log(
        actor_id=user.id,
        action="record.overview",
        resource_type="patient",
        resource_id=pid,
        patient_id=pid,
        request=request,
    )

    return {
        "patient": patient,
        "counts": {
            "documents": len(docs.data or []),
            "facts": len(fact_rows),
            "unverified_facts": unverified_count,
            "open_discrepancies": len(open_discrepancies),
            "resolved_discrepancies": len(resolved_discrepancies),
            "total_discrepancies": len(all_discrepancies),
            "open_missing": len(missing.data or []),
        },
        "recent_documents": (docs.data or [])[:5],
        "medications": meds,
        "allergies": allergies,
        "open_discrepancies": open_discrepancies,
        "resolved_discrepancies": resolved_discrepancies,
    }

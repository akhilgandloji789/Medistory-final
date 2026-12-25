from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel

from app.core.access import require_patient_access, validate_uuid, verify_patient_access
from app.core.audit import write_audit_log
from app.core.auth import AuthenticatedUser, get_current_user, get_supabase_admin
from app.core.security import AppError
from app.services.analyzers import run_deterministic_analyzers
from app.services.normalizer import normalize_date_and_precision, normalize_fact_name, normalize_unit
from app.services.summary_dossier_service import build_and_store_patient_dossier

router = APIRouter(tags=["facts"])


class UpdateFactRequest(BaseModel):
    action: Literal["verify", "reject", "edit"]
    name: Optional[str] = None
    value: Optional[str] = None
    unit: Optional[str] = None
    dosage: Optional[str] = None
    frequency: Optional[str] = None
    event_date: Optional[str] = None
    date_precision: Optional[str] = None
    note: Optional[str] = None


@router.get("/patients/{patient_id}/facts")
def list_patient_facts(
    category: Optional[str] = Query(default=None),
    verification_status: Optional[str] = Query(default=None),
    document_id: Optional[str] = Query(default=None),
    ctx: tuple[AuthenticatedUser, dict] = Depends(require_patient_access),
):
    _user, patient = ctx
    sb = get_supabase_admin()
    query = (
        sb.table("medical_facts")
        .select("*, document:medical_documents(id, filename, hospital_name, document_date)")
        .eq("patient_id", patient["id"])
        .order("event_date", desc=True)
    )
    if category:
        query = query.eq("category", category)
    if verification_status:
        query = query.eq("verification_status", verification_status)
    if document_id:
        query = query.eq("document_id", validate_uuid(document_id, "document_id"))

    resp = query.execute()
    return {"items": resp.data or []}


@router.patch("/facts/{fact_id}")
def update_fact_verification(
    fact_id: str,
    body: UpdateFactRequest,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
):
    if user.role != "doctor":
        raise AppError(403, "FORBIDDEN", "Only clinicians can verify, reject, or edit facts")

    fid = validate_uuid(fact_id, "fact_id")
    sb = get_supabase_admin()
    existing = sb.table("medical_facts").select("*").eq("id", fid).limit(1).execute()
    if not existing.data:
        raise AppError(404, "FACT_NOT_FOUND", "Medical fact not found")

    fact = existing.data[0]
    verify_patient_access(fact["patient_id"], user)

    now_iso = datetime.now(timezone.utc).isoformat()
    update_payload: dict = {}

    if body.action == "verify":
        update_payload["verification_status"] = "verified"
        update_payload["verified_by"] = user.id
        update_payload["verified_at"] = now_iso
        audit_action = "fact.verify"
    elif body.action == "reject":
        update_payload["verification_status"] = "rejected"
        update_payload["verified_by"] = user.id
        update_payload["verified_at"] = now_iso
        audit_action = "fact.reject"
    else:
        # Preserve original values in edit_history
        history = list(fact.get("edit_history") or [])
        history.append(
            {
                "edited_by": user.id,
                "edited_at": now_iso,
                "note": body.note,
                "previous": {
                    "name": fact.get("name"),
                    "value": fact.get("value"),
                    "unit": fact.get("unit"),
                    "dosage": fact.get("dosage"),
                    "frequency": fact.get("frequency"),
                    "event_date": fact.get("event_date"),
                    "date_precision": fact.get("date_precision"),
                },
            }
        )
        new_name = body.name.strip() if body.name else fact["name"]
        update_payload["name"] = new_name
        update_payload["normalized_name"] = normalize_fact_name(fact["category"], new_name)
        if body.value is not None:
            update_payload["value"] = body.value.strip() or None
        if body.unit is not None:
            update_payload["unit"] = normalize_unit(body.unit)
        if body.dosage is not None:
            update_payload["dosage"] = body.dosage.strip() or None
        if body.frequency is not None:
            update_payload["frequency"] = body.frequency.strip() or None
        if body.event_date is not None:
            iso_date, prec = normalize_date_and_precision(body.event_date, body.date_precision)
            update_payload["event_date"] = iso_date
            update_payload["date_precision"] = prec
        update_payload["verification_status"] = "verified"
        update_payload["verified_by"] = user.id
        update_payload["verified_at"] = now_iso
        update_payload["edit_history"] = history
        audit_action = "fact.edit"

    updated = sb.table("medical_facts").update(update_payload).eq("id", fid).execute()
    run_deterministic_analyzers(fact["patient_id"], use_gemini_explanations=False)
    sb.table("patient_summaries").delete().eq("patient_id", fact["patient_id"]).execute()
    try:
        build_and_store_patient_dossier(fact["patient_id"], use_gemini=False, force=True)
    except Exception:
        pass

    write_audit_log(
        actor_id=user.id,
        action=audit_action,
        resource_type="medical_fact",
        resource_id=fid,
        patient_id=fact["patient_id"],
        request=request,
        metadata={"status": update_payload.get("verification_status")},
    )
    return {"fact": (updated.data or [{}])[0]}

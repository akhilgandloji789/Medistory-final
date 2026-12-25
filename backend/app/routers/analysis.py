from typing import Literal, Optional

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from app.core.access import require_patient_access, validate_uuid, verify_patient_access
from app.core.audit import write_audit_log
from app.core.auth import AuthenticatedUser, get_current_user, get_supabase_admin
from app.core.rate_limit import enforce_ai_user_limit
from app.core.security import AppError
from app.services.brief_service import get_or_generate_patient_brief
from app.services.compare_service import compute_compare_diff
from app.services.summary_dossier_service import (
    build_and_store_patient_dossier,
    get_dossier_signed_url,
    get_or_build_detailed_dossier,
)

router = APIRouter(tags=["analysis"])


class CompareRequest(BaseModel):
    mode: Literal["year", "visit", "last-visit"] = "last-visit"
    year: Optional[int] = Field(default=None, ge=1900, le=2100)
    visit_id: Optional[str] = None
    include_narrative: bool = True


class ResolveItemRequest(BaseModel):
    status: Literal["reviewed", "resolved", "open"]
    resolution_note: Optional[str] = Field(default=None, max_length=500)


@router.post("/patients/{patient_id}/compare")
def compare_patient_snapshots(
    body: CompareRequest,
    request: Request,
    ctx: tuple[AuthenticatedUser, dict] = Depends(require_patient_access),
):
    user, patient = ctx
    if body.include_narrative:
        enforce_ai_user_limit(user.id)

    diff = compute_compare_diff(
        patient_id=patient["id"],
        mode=body.mode,
        target_year=body.year,
        visit_id=validate_uuid(body.visit_id, "visit_id") if body.visit_id else None,
        include_narrative=body.include_narrative,
    )
    write_audit_log(
        actor_id=user.id,
        action="analysis.compare",
        resource_type="patient",
        resource_id=patient["id"],
        patient_id=patient["id"],
        request=request,
        metadata={"mode": body.mode},
    )
    return diff


@router.get("/patients/{patient_id}/discrepancies")
def list_discrepancies(ctx: tuple[AuthenticatedUser, dict] = Depends(require_patient_access)):
    _user, patient = ctx
    sb = get_supabase_admin()
    rows = (
        sb.table("discrepancies")
        .select("*")
        .eq("patient_id", patient["id"])
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    fact_ids = list({fid for r in rows for fid in (r.get("fact_a_id"), r.get("fact_b_id")) if fid})
    facts_by_id: dict[str, dict] = {}
    if fact_ids:
        facts = (
            sb.table("medical_facts")
            .select(
                "id, category, name, value, unit, dosage, frequency, event_date, source_page, source_text, document_id, "
                "document:medical_documents(id, filename, hospital_name, document_date)"
            )
            .in_("id", fact_ids)
            .execute()
            .data
            or []
        )
        facts_by_id = {f["id"]: f for f in facts}

    enriched = []
    for r in rows:
        item = dict(r)
        item["fact_a"] = facts_by_id.get(r.get("fact_a_id"))
        item["fact_b"] = facts_by_id.get(r.get("fact_b_id"))
        # Color signal mapping: red = unresolved high, yellow = uncertain/medium/low open, green = reviewed/resolved
        if r["status"] in ("reviewed", "resolved"):
            item["ui_signal"] = "green"
        elif r["severity"] == "high":
            item["ui_signal"] = "red"
        else:
            item["ui_signal"] = "yellow"
        enriched.append(item)
    return {"items": enriched}


@router.patch("/discrepancies/{discrepancy_id}")
def resolve_discrepancy(
    discrepancy_id: str,
    body: ResolveItemRequest,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
):
    if user.role != "doctor":
        raise AppError(403, "FORBIDDEN", "Only clinicians can review or resolve discrepancies")
    did = validate_uuid(discrepancy_id, "discrepancy_id")
    sb = get_supabase_admin()
    existing = sb.table("discrepancies").select("*").eq("id", did).limit(1).execute()
    if not existing.data:
        raise AppError(404, "DISCREPANCY_NOT_FOUND", "Discrepancy not found")

    row = existing.data[0]
    verify_patient_access(row["patient_id"], user)

    updated = (
        sb.table("discrepancies")
        .update(
            {
                "status": body.status,
                "resolved_by": user.id if body.status != "open" else None,
                "resolution_note": body.resolution_note if body.status != "open" else None,
            }
        )
        .eq("id", did)
        .execute()
        .data[0]
    )
    sb.table("patient_summaries").delete().eq("patient_id", row["patient_id"]).execute()
    try:
        build_and_store_patient_dossier(row["patient_id"], use_gemini=False, force=True)
    except Exception:
        pass
    write_audit_log(
        actor_id=user.id,
        action="discrepancy.resolve",
        resource_type="discrepancy",
        resource_id=did,
        patient_id=row["patient_id"],
        request=request,
        metadata={"status": body.status},
    )
    return {"discrepancy": updated}


@router.get("/patients/{patient_id}/missing")
def list_missing_items(ctx: tuple[AuthenticatedUser, dict] = Depends(require_patient_access)):
    _user, patient = ctx
    sb = get_supabase_admin()
    rows = (
        sb.table("missing_items")
        .select("*, document:medical_documents(id, filename, hospital_name, document_date)")
        .eq("patient_id", patient["id"])
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    return {"items": rows}


@router.patch("/missing/{missing_id}")
def resolve_missing_item(
    missing_id: str,
    body: ResolveItemRequest,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
):
    if user.role != "doctor":
        raise AppError(403, "FORBIDDEN", "Only clinicians can update missing history items")
    mid = validate_uuid(missing_id, "missing_id")
    sb = get_supabase_admin()
    existing = sb.table("missing_items").select("*").eq("id", mid).limit(1).execute()
    if not existing.data:
        raise AppError(404, "MISSING_ITEM_NOT_FOUND", "Missing item not found")

    row = existing.data[0]
    verify_patient_access(row["patient_id"], user)

    updated = (
        sb.table("missing_items")
        .update(
            {
                "status": body.status,
                "resolved_by": user.id,
                "resolution_note": body.resolution_note,
            }
        )
        .eq("id", mid)
        .execute()
        .data[0]
    )
    sb.table("patient_summaries").delete().eq("patient_id", row["patient_id"]).execute()
    try:
        build_and_store_patient_dossier(row["patient_id"], use_gemini=False, force=True)
    except Exception:
        pass
    write_audit_log(
        actor_id=user.id,
        action="missing_item.resolve",
        resource_type="missing_item",
        resource_id=mid,
        patient_id=row["patient_id"],
        request=request,
        metadata={"status": body.status},
    )
    return {"missing_item": updated}


@router.get("/patients/{patient_id}/brief")
def get_patient_brief(
    request: Request,
    ctx: tuple[AuthenticatedUser, dict] = Depends(require_patient_access),
):
    user, patient = ctx
    brief = get_or_generate_patient_brief(patient["id"], force_regenerate=False)
    write_audit_log(
        actor_id=user.id,
        action="brief.view",
        resource_type="patient",
        resource_id=patient["id"],
        patient_id=patient["id"],
        request=request,
    )
    return brief


@router.post("/patients/{patient_id}/brief/regenerate")
def regenerate_patient_brief(
    request: Request,
    ctx: tuple[AuthenticatedUser, dict] = Depends(require_patient_access),
):
    user, patient = ctx
    if user.role != "doctor":
        raise AppError(403, "FORBIDDEN", "Only clinicians can regenerate a patient brief")
    enforce_ai_user_limit(user.id)
    brief = get_or_generate_patient_brief(patient["id"], force_regenerate=True)
    write_audit_log(
        actor_id=user.id,
        action="brief.regenerate",
        resource_type="patient",
        resource_id=patient["id"],
        patient_id=patient["id"],
        request=request,
    )
    return brief


@router.get("/patients/{patient_id}/dossier")
def get_patient_detailed_dossier(
    request: Request,
    ctx: tuple[AuthenticatedUser, dict] = Depends(require_patient_access),
):
    """Return the pre-computed consolidated patient dossier stored in DB & Supabase Storage."""
    user, patient = ctx
    dossier = get_or_build_detailed_dossier(patient["id"], use_gemini=False)
    signed_url = get_dossier_signed_url(patient["id"])
    write_audit_log(
        actor_id=user.id,
        action="dossier.view",
        resource_type="patient",
        resource_id=patient["id"],
        patient_id=patient["id"],
        request=request,
    )
    return {**dossier, "signed_url": signed_url}


@router.post("/patients/{patient_id}/dossier/regenerate")
def regenerate_patient_detailed_dossier(
    request: Request,
    ctx: tuple[AuthenticatedUser, dict] = Depends(require_patient_access),
):
    """Regenerate the patient's detailed AI summary dossier in DB & Supabase Storage."""
    user, patient = ctx
    if user.role != "doctor":
        raise AppError(403, "FORBIDDEN", "Only clinicians can trigger AI dossier regeneration")
    enforce_ai_user_limit(user.id)
    dossier = build_and_store_patient_dossier(patient["id"], use_gemini=True, force=True)
    signed_url = get_dossier_signed_url(patient["id"])
    write_audit_log(
        actor_id=user.id,
        action="dossier.regenerate",
        resource_type="patient",
        resource_id=patient["id"],
        patient_id=patient["id"],
        request=request,
    )
    return {**dossier, "signed_url": signed_url}

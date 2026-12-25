from datetime import datetime, timedelta, timezone
import hashlib
import secrets
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Query, Request, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.core.access import resolve_self_patient, validate_uuid
from app.core.audit import write_audit_log
from app.core.auth import AuthenticatedUser, get_supabase_admin, require_role
from app.core.rate_limit import enforce_ai_user_limit
from app.core.security import AppError
from app.routers.chat import ChatQueryRequest, get_conversation_history
from app.routers.documents import store_patient_pdf
from app.routers.share import build_emergency_passport_data
from app.services.chat_service import ask_patient_chat
from app.services.pdf_pipeline import process_document_sync
from app.services.summary_dossier_service import (
    build_and_store_patient_dossier,
    get_dossier_signed_url,
    get_or_build_detailed_dossier,
)

router = APIRouter(prefix="/me", tags=["patient-self"])


class UpdateConsentRequest(BaseModel):
    action: str = Field(pattern="^(approve|revoke)$")
    expires_at: Optional[str] = None


class CreateShareRequest(BaseModel):
    ttl_minutes: int = Field(default=15, ge=1, le=60)


class GrantDoctorByEmailRequest(BaseModel):
    doctor_email: str = Field(min_length=3, max_length=160)
    expires_at: Optional[str] = None


@router.get("/record")
def get_my_record(
    request: Request,
    user: AuthenticatedUser = Depends(require_role("patient")),
):
    patient = resolve_self_patient(user)
    pid = patient["id"]
    sb = get_supabase_admin()

    docs = (
        sb.table("medical_documents")
        .select(
            "id, filename, doc_type, hospital_name, document_date, page_count, "
            "processing_status, error_message, created_at"
        )
        .eq("patient_id", pid)
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    facts = (
        sb.table("medical_facts")
        .select("*")
        .eq("patient_id", pid)
        .neq("verification_status", "rejected")
        .order("event_date", desc=True)
        .execute()
        .data
        or []
    )
    visits = (
        sb.table("medical_visits")
        .select("*")
        .eq("patient_id", pid)
        .order("visit_date", desc=True)
        .execute()
        .data
        or []
    )
    audit = (
        sb.table("audit_logs")
        .select("id, action, resource_type, created_at")
        .eq("patient_id", pid)
        .order("created_at", desc=True)
        .limit(30)
        .execute()
        .data
        or []
    )

    write_audit_log(
        actor_id=user.id,
        action="patient.view_own_record",
        resource_type="patient",
        resource_id=pid,
        patient_id=pid,
        request=request,
    )
    return {
        "patient": patient,
        "documents": docs,
        "facts": facts,
        "visits": visits,
        "access_audit": audit,
    }


@router.get("/access")
def list_my_doctor_access(user: AuthenticatedUser = Depends(require_role("patient"))):
    patient = resolve_self_patient(user)
    sb = get_supabase_admin()
    resp = (
        sb.table("doctor_patient_access")
        .select(
            "id, doctor_id, patient_id, status, consent_given_at, expires_at, revoked_at, created_at, "
            "doctor:profiles!doctor_patient_access_doctor_id_fkey(id, full_name, email, specialty)"
        )
        .eq("patient_id", patient["id"])
        .order("created_at", desc=True)
        .execute()
    )
    return {"items": resp.data or []}


@router.patch("/access/{access_id}")
def respond_to_access(
    access_id: str,
    body: UpdateConsentRequest,
    request: Request,
    user: AuthenticatedUser = Depends(require_role("patient")),
):
    aid = validate_uuid(access_id, "access_id")
    patient = resolve_self_patient(user)
    sb = get_supabase_admin()

    existing = (
        sb.table("doctor_patient_access")
        .select("*")
        .eq("id", aid)
        .eq("patient_id", patient["id"])
        .limit(1)
        .execute()
    )
    if not existing.data:
        raise AppError(404, "ACCESS_NOT_FOUND", "Doctor access record not found")

    now_iso = datetime.now(timezone.utc).isoformat()
    if body.action == "approve":
        update_payload = {
            "status": "active",
            "consent_given_at": now_iso,
            "expires_at": body.expires_at,
            "revoked_at": None,
        }
        audit_action = "patient.approve_access"
    else:
        update_payload = {
            "status": "revoked",
            "revoked_at": now_iso,
        }
        audit_action = "patient.revoke_access"

    resp = sb.table("doctor_patient_access").update(update_payload).eq("id", aid).execute()
    row = (resp.data or [{}])[0]

    write_audit_log(
        actor_id=user.id,
        action=audit_action,
        resource_type="doctor_patient_access",
        resource_id=aid,
        patient_id=patient["id"],
        request=request,
        metadata={"status": update_payload["status"]},
    )
    return {"access": row}


@router.get("/passport")
@router.get("/medistory-id")
def get_my_passport(user: AuthenticatedUser = Depends(require_role("patient"))):
    patient = resolve_self_patient(user)
    sb = get_supabase_admin()
    sessions = (
        sb.table("patient_sharing_sessions")
        .select("id, expires_at, revoked_at, scope, access_count, created_at")
        .eq("patient_id", patient["id"])
        .order("created_at", desc=True)
        .limit(15)
        .execute()
        .data
        or []
    )
    linked_doctors = (
        sb.table("doctor_patient_access")
        .select(
            "id, status, consent_given_at, "
            "doctor:profiles!doctor_patient_access_doctor_id_fkey(id, full_name, email, specialty)"
        )
        .eq("patient_id", patient["id"])
        .eq("status", "active")
        .is_("revoked_at", "null")
        .order("consent_given_at", desc=True)
        .execute()
        .data
        or []
    )
    medistory_data = build_emergency_passport_data(patient)
    return {
        "medistory_id": medistory_data,
        "passport": medistory_data,
        "linked_doctors": linked_doctors,
        "sharing_sessions": sessions,
    }


@router.post("/share", status_code=201)
def create_emergency_share(
    body: CreateShareRequest,
    request: Request,
    user: AuthenticatedUser = Depends(require_role("patient")),
):
    patient = resolve_self_patient(user)
    raw_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    expires_at = (datetime.now(timezone.utc) + timedelta(minutes=body.ttl_minutes)).isoformat()

    sb = get_supabase_admin()
    inserted = (
        sb.table("patient_sharing_sessions")
        .insert(
            {
                "patient_id": patient["id"],
                "token_hash": token_hash,
                "expires_at": expires_at,
                "scope": "emergency_passport",
            }
        )
        .execute()
        .data[0]
    )

    write_audit_log(
        actor_id=user.id,
        action="passport.share_create",
        resource_type="patient_sharing_session",
        resource_id=inserted["id"],
        patient_id=patient["id"],
        request=request,
        metadata={"ttl_minutes": body.ttl_minutes},
    )
    return {
        "session_id": inserted["id"],
        "token": raw_token,
        "expires_at": expires_at,
        "scope": "emergency_passport",
    }


@router.delete("/share/{session_id}")
def revoke_emergency_share(
    session_id: str,
    request: Request,
    user: AuthenticatedUser = Depends(require_role("patient")),
):
    sid = validate_uuid(session_id, "session_id")
    patient = resolve_self_patient(user)
    sb = get_supabase_admin()

    existing = (
        sb.table("patient_sharing_sessions")
        .select("id")
        .eq("id", sid)
        .eq("patient_id", patient["id"])
        .limit(1)
        .execute()
        .data
    )
    if not existing:
        raise AppError(404, "SHARE_NOT_FOUND", "Sharing session not found")

    now_iso = datetime.now(timezone.utc).isoformat()
    sb.table("patient_sharing_sessions").update({"revoked_at": now_iso}).eq("id", sid).execute()

    write_audit_log(
        actor_id=user.id,
        action="passport.share_revoke",
        resource_type="patient_sharing_session",
        resource_id=sid,
        patient_id=patient["id"],
        request=request,
    )
    return {"revoked": True, "session_id": sid}


@router.post("/documents", status_code=201)
async def upload_my_document(
    request: Request,
    file: UploadFile = File(...),
    user: AuthenticatedUser = Depends(require_role("patient")),
):
    """Allow an authenticated patient to upload a PDF directly to their own Supabase record."""
    patient = resolve_self_patient(user)
    raw_bytes = await file.read()
    doc_row = store_patient_pdf(
        patient_id=patient["id"],
        actor_id=user.id,
        raw_bytes=raw_bytes,
        filename=file.filename or "document.pdf",
        request=request,
    )
    status = 200 if doc_row.get("duplicate") else 201
    return JSONResponse({"document": doc_row, "duplicate": bool(doc_row.get("duplicate"))}, status_code=status)


@router.post("/documents/{document_id}/process")
def process_my_document(
    document_id: str,
    background_tasks: BackgroundTasks,
    confirm_identity: bool = Query(default=False),
    async_mode: bool = Query(default=False),
    user: AuthenticatedUser = Depends(require_role("patient")),
):
    """Extract clinical timeline facts from a patient's own uploaded PDF."""
    did = validate_uuid(document_id, "document_id")
    patient = resolve_self_patient(user)
    sb = get_supabase_admin()
    doc_resp = (
        sb.table("medical_documents")
        .select("id, patient_id")
        .eq("id", did)
        .eq("patient_id", patient["id"])
        .limit(1)
        .execute()
    )
    if not doc_resp.data:
        raise AppError(404, "DOCUMENT_NOT_FOUND", "Document not found")

    enforce_ai_user_limit(user.id)
    if async_mode:
        sb.table("medical_documents").update({"processing_status": "extracting", "error_message": None}).eq(
            "id", did
        ).execute()
        background_tasks.add_task(
            process_document_sync,
            document_id=did,
            actor_id=user.id,
            confirm_identity=confirm_identity,
        )
        return JSONResponse(
            {"status": "accepted", "document_id": did, "processing_status": "extracting"},
            status_code=202,
        )
    return process_document_sync(
        document_id=did,
        actor_id=user.id,
        confirm_identity=confirm_identity,
    )


@router.post("/access/grant", status_code=201)
def grant_doctor_by_email(
    body: GrantDoctorByEmailRequest,
    request: Request,
    user: AuthenticatedUser = Depends(require_role("patient")),
):
    """Allow a patient to directly share active consent with a verified doctor by email."""
    patient = resolve_self_patient(user)
    sb = get_supabase_admin()
    doc_email = body.doctor_email.strip().lower()
    doc_resp = (
        sb.table("profiles")
        .select("id, role, full_name, email, specialty, is_active")
        .ilike("email", doc_email)
        .eq("role", "doctor")
        .limit(1)
        .execute()
    )
    if not doc_resp.data:
        raise AppError(404, "DOCTOR_NOT_FOUND", "No registered doctor account found with that email")

    doc_profile = doc_resp.data[0]
    if not doc_profile.get("is_active", True):
        raise AppError(400, "DOCTOR_INACTIVE", "That doctor account is currently inactive")

    now_iso = datetime.now(timezone.utc).isoformat()
    payload = {
        "doctor_id": doc_profile["id"],
        "patient_id": patient["id"],
        "granted_by": user.id,
        "status": "active",
        "consent_given_at": now_iso,
        "expires_at": body.expires_at,
        "revoked_at": None,
    }
    resp = (
        sb.table("doctor_patient_access")
        .upsert(payload, on_conflict="doctor_id,patient_id")
        .execute()
    )
    access_row = (resp.data or [payload])[0]
    write_audit_log(
        actor_id=user.id,
        action="patient.grant_access",
        resource_type="doctor_patient_access",
        resource_id=access_row.get("id"),
        patient_id=patient["id"],
        request=request,
        metadata={"doctor_email": doc_email},
    )
    return {"access": access_row}


@router.get("/insights")
def get_my_insights(user: AuthenticatedUser = Depends(require_role("patient"))):
    """Return drug interactions, dosage discrepancies, repeated tests, and missing follow-ups."""
    patient = resolve_self_patient(user)
    pid = patient["id"]
    sb = get_supabase_admin()
    discrepancies = (
        sb.table("discrepancies")
        .select("*")
        .eq("patient_id", pid)
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    missing_items = (
        sb.table("missing_items")
        .select("*")
        .eq("patient_id", pid)
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    return {
        "discrepancies": discrepancies,
        "missing_items": missing_items,
    }


@router.post("/chat")
def post_my_chat(
    body: ChatQueryRequest,
    request: Request,
    user: AuthenticatedUser = Depends(require_role("patient")),
):
    """Evidence-grounded Gemini Q&A over the patient's own uploaded medical documents."""
    patient = resolve_self_patient(user)
    enforce_ai_user_limit(user.id)
    conv_id = validate_uuid(body.conversation_id, "conversation_id") if body.conversation_id else None

    result = ask_patient_chat(
        patient_id=patient["id"],
        doctor_id=user.id,
        question=body.question.strip(),
        conversation_id=conv_id,
        caller_role="patient",
        caller_name=user.full_name or patient.get("full_name") or "",
    )
    write_audit_log(
        actor_id=user.id,
        action="patient.chat_query",
        resource_type="chat_conversation",
        resource_id=result["conversation_id"],
        patient_id=patient["id"],
        request=request,
        metadata={"cited_count": len(result.get("citations") or [])},
    )
    return result


@router.get("/chat/conversations")
def list_my_conversations(user: AuthenticatedUser = Depends(require_role("patient"))):
    """Return the patient's own grounded clinical chat history."""
    patient = resolve_self_patient(user)
    return {"conversations": get_conversation_history(patient["id"], user.id)}


@router.get("/dossier")
def get_my_detailed_dossier(
    request: Request,
    user: AuthenticatedUser = Depends(require_role("patient")),
):
    """Return the patient's stored detailed clinical text summary & Supabase Storage download URL."""
    patient = resolve_self_patient(user)
    dossier = get_or_build_detailed_dossier(patient["id"], use_gemini=False)
    signed_url = get_dossier_signed_url(patient["id"])
    write_audit_log(
        actor_id=user.id,
        action="patient.view_dossier",
        resource_type="patient",
        resource_id=patient["id"],
        patient_id=patient["id"],
        request=request,
    )
    return {**dossier, "signed_url": signed_url}


@router.post("/dossier/regenerate")
def regenerate_my_detailed_dossier(
    request: Request,
    user: AuthenticatedUser = Depends(require_role("patient")),
):
    """Rebuild and store the patient's detailed clinical summary text dossier in DB & Supabase Storage."""
    patient = resolve_self_patient(user)
    enforce_ai_user_limit(user.id)
    dossier = build_and_store_patient_dossier(patient["id"], use_gemini=True, force=True)
    signed_url = get_dossier_signed_url(patient["id"])
    write_audit_log(
        actor_id=user.id,
        action="patient.regenerate_dossier",
        resource_type="patient",
        resource_id=patient["id"],
        patient_id=patient["id"],
        request=request,
    )
    return {**dossier, "signed_url": signed_url}

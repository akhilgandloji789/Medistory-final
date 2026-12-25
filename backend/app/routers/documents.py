import hashlib
from pathlib import Path
import re
from uuid import uuid4

from fastapi import APIRouter, BackgroundTasks, Depends, File, Query, Request, UploadFile
from fastapi.responses import JSONResponse
import pymupdf

from app.core.access import require_patient_access, validate_uuid, verify_patient_access
from app.core.audit import write_audit_log
from app.core.auth import AuthenticatedUser, get_current_user, get_supabase_admin
from app.core.rate_limit import enforce_ai_user_limit
from app.core.security import AppError
from app.services.pdf_pipeline import process_document_sync

router = APIRouter(tags=["documents"])

MAX_PDF_BYTES = 15 * 1024 * 1024  # 15 MB
MAX_PDF_PAGES = 40
BUCKET_NAME = "medical-documents"


def sanitize_filename(name: str) -> str:
    base = Path(name or "document.pdf").name
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "_", base).strip("._")
    if not cleaned:
        cleaned = "document.pdf"
    if not cleaned.lower().endswith(".pdf"):
        cleaned = f"{cleaned}.pdf"
    return cleaned[:120]


def _image_filetype(raw_bytes: bytes) -> str | None:
    if raw_bytes.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if raw_bytes.startswith(b"\x89PNG"):
        return "png"
    if raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WEBP":
        return "webp"
    return None


def coerce_upload_to_pdf(raw_bytes: bytes) -> bytes:
    """Accept PDF bytes as-is, or wrap an uploaded photo image into a one-page PDF."""
    if raw_bytes[:4] == b"%PDF":
        return raw_bytes
    kind = _image_filetype(raw_bytes)
    if not kind:
        raise AppError(422, "INVALID_PDF", "Upload a PDF, JPG, PNG, or WEBP medical report")
    try:
        image_doc = pymupdf.open(stream=raw_bytes, filetype=kind)
        pdf_bytes = image_doc.convert_to_pdf()
        image_doc.close()
        return pdf_bytes
    except Exception as exc:
        raise AppError(422, "CORRUPT_IMAGE", "Unable to read the uploaded report photo") from exc


def store_patient_pdf(
    *,
    patient_id: str,
    actor_id: str,
    raw_bytes: bytes,
    filename: str,
    request: Request,
) -> dict:
    """Validate, deduplicate, upload to Supabase Storage, and record a patient PDF."""
    if not raw_bytes:
        raise AppError(422, "EMPTY_FILE", "Uploaded file is empty")
    if len(raw_bytes) > MAX_PDF_BYTES:
        raise AppError(422, "FILE_TOO_LARGE", "PDF exceeds the 15 MB maximum file size")
    raw_bytes = coerce_upload_to_pdf(raw_bytes)
    if raw_bytes[:4] != b"%PDF":
        raise AppError(422, "INVALID_PDF", "Only valid PDF or report photo files are accepted")

    try:
        pdf_doc = pymupdf.open(stream=raw_bytes, filetype="pdf")
        page_count = pdf_doc.page_count
        pdf_doc.close()
    except Exception as exc:
        raise AppError(422, "CORRUPT_PDF", "Unable to read PDF document structure") from exc

    if page_count < 1 or page_count > MAX_PDF_PAGES:
        raise AppError(422, "PAGE_LIMIT_EXCEEDED", f"PDF must contain between 1 and {MAX_PDF_PAGES} pages")

    file_hash = hashlib.sha256(raw_bytes).hexdigest()
    sb = get_supabase_admin()
    dup = (
        sb.table("medical_documents")
        .select("id, filename")
        .eq("patient_id", patient_id)
        .eq("file_hash", file_hash)
        .limit(1)
        .execute()
    )
    if dup.data:
        existing = (
            sb.table("medical_documents")
            .select("*")
            .eq("id", dup.data[0]["id"])
            .limit(1)
            .execute()
            .data
            or dup.data
        )[0]
        existing["duplicate"] = True
        return existing

    doc_id = str(uuid4())
    safe_name = sanitize_filename(filename or "document.pdf")
    storage_path = f"{patient_id}/{doc_id}.pdf"

    sb.storage.from_(BUCKET_NAME).upload(
        path=storage_path,
        file=raw_bytes,
        file_options={"content-type": "application/pdf", "upsert": "false"},
    )

    inserted = (
        sb.table("medical_documents")
        .insert(
            {
                "id": doc_id,
                "patient_id": patient_id,
                "uploaded_by": actor_id,
                "filename": safe_name,
                "storage_path": storage_path,
                "file_hash": file_hash,
                "page_count": page_count,
                "processing_status": "uploaded",
            }
        )
        .execute()
    )
    doc_row = (inserted.data or [{}])[0]

    write_audit_log(
        actor_id=actor_id,
        action="document.upload",
        resource_type="medical_document",
        resource_id=doc_id,
        patient_id=patient_id,
        request=request,
        metadata={"filename": safe_name, "page_count": page_count},
    )
    return doc_row


@router.post("/patients/{patient_id}/documents", status_code=201)
async def upload_patient_document(
    patient_id: str,
    request: Request,
    file: UploadFile = File(...),
    ctx: tuple[AuthenticatedUser, dict] = Depends(require_patient_access),
):
    user, patient = ctx
    if user.role != "doctor":
        raise AppError(403, "FORBIDDEN", "Only doctors with active access can upload documents")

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


@router.get("/patients/{patient_id}/documents")
def list_patient_documents(
    ctx: tuple[AuthenticatedUser, dict] = Depends(require_patient_access),
):
    _user, patient = ctx
    sb = get_supabase_admin()
    resp = (
        sb.table("medical_documents")
        .select(
            "id, patient_id, uploaded_by, filename, file_hash, doc_type, hospital_name, "
            "document_date, page_count, processing_status, error_message, created_at"
        )
        .eq("patient_id", patient["id"])
        .order("created_at", desc=True)
        .execute()
    )
    return {"items": resp.data or []}


@router.get("/documents/{document_id}/signed-url")
def get_document_signed_url(
    document_id: str,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
):
    did = validate_uuid(document_id, "document_id")
    sb = get_supabase_admin()

    doc_resp = (
        sb.table("medical_documents")
        .select("id, patient_id, filename, storage_path")
        .eq("id", did)
        .limit(1)
        .execute()
    )
    if not doc_resp.data:
        raise AppError(404, "DOCUMENT_NOT_FOUND", "Document not found")

    doc = doc_resp.data[0]
    verify_patient_access(doc["patient_id"], user)

    signed = sb.storage.from_(BUCKET_NAME).create_signed_url(doc["storage_path"], 300)
    signed_url = signed.get("signedURL") or signed.get("signedUrl")
    if not signed_url:
        raise AppError(500, "SIGNED_URL_FAILED", "Could not generate signed document URL")

    write_audit_log(
        actor_id=user.id,
        action="document.signed_url",
        resource_type="medical_document",
        resource_id=did,
        patient_id=doc["patient_id"],
        request=request,
        metadata={"expires_in": 300},
    )
    return {"signed_url": signed_url, "expires_in": 300, "filename": doc["filename"]}


@router.post("/documents/{document_id}/process")
def process_patient_document(
    document_id: str,
    background_tasks: BackgroundTasks,
    confirm_identity: bool = Query(default=False),
    async_mode: bool = Query(default=False),
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Extract facts synchronously by default; async_mode returns 202 and processes in the background."""
    if user.role != "doctor":
        raise AppError(403, "FORBIDDEN", "Only clinicians with active access can process documents")

    did = validate_uuid(document_id, "document_id")
    sb = get_supabase_admin()
    doc_resp = (
        sb.table("medical_documents")
        .select("id, patient_id")
        .eq("id", did)
        .limit(1)
        .execute()
    )
    if not doc_resp.data:
        raise AppError(404, "DOCUMENT_NOT_FOUND", "Document not found")

    verify_patient_access(doc_resp.data[0]["patient_id"], user)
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

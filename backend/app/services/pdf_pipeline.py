import re
import time
from typing import Literal, Optional

from google.genai import types
from pydantic import BaseModel, Field
import pymupdf

from app.core.audit import write_audit_log
from app.core.auth import get_supabase_admin
from app.core.config import get_settings
from app.core.security import AppError
from app.prompts.loader import load_prompt
from app.services.analyzers import run_deterministic_analyzers
from app.services.gemini_client import generate_structured_json
from app.services.normalizer import (
    normalize_date_and_precision,
    normalize_fact_name,
    normalize_quote_text,
    normalize_unit,
)
from app.services.rx_fact_mapper import map_medications_to_fact_rows, page_text_from_medications
from app.services.rx_model_client import predict_prescription_image, rx_model_configured
from app.services.summary_dossier_service import build_and_store_patient_dossier

IMAGE_PDF_SUFFIXES = (".jpg.pdf", ".jpeg.pdf", ".png.pdf", ".webp.pdf")
IMAGE_SUFFIXES = (".jpg", ".jpeg", ".png", ".webp")


def _gemini_ready() -> bool:
    key = (get_settings().GEMINI_API_KEY or "").strip()
    return bool(key) and not key.startswith("test-") and key not in {"your-gemini-api-key", "changeme"}

BUCKET_NAME = "medical-documents"


class VisionTranscriptionSchema(BaseModel):
    transcribed_text: str


class ExtractedVisit(BaseModel):
    hospital_name: Optional[str] = None
    visit_type: Literal["admission", "discharge", "outpatient", "lab", "unknown"] = "unknown"
    visit_date: Optional[str] = None
    date_precision: Literal["day", "month", "year", "unknown"] = "unknown"


class ExtractedFact(BaseModel):
    category: Literal[
        "diagnosis",
        "condition",
        "medication",
        "allergy",
        "procedure",
        "lab",
        "observation",
        "followup",
    ]
    name: str
    value: Optional[str] = None
    unit: Optional[str] = None
    dosage: Optional[str] = None
    frequency: Optional[str] = None
    event_date: Optional[str] = None
    date_precision: Literal["day", "month", "year", "unknown"] = "unknown"
    source_page: int = Field(ge=1)
    source_text: str = Field(min_length=1)
    confidence: Literal["high", "medium", "low"] = "medium"


class ExtractDocumentSchema(BaseModel):
    patient_name: Optional[str] = None
    patient_dob: Optional[str] = None
    doc_type: Optional[str] = None
    hospital_name: Optional[str] = None
    document_date: Optional[str] = None
    visits: list[ExtractedVisit] = Field(default_factory=list)
    facts: list[ExtractedFact] = Field(default_factory=list)


def _is_patient_identity_mismatch(
    extracted_name: Optional[str],
    extracted_dob: Optional[str],
    patient: dict,
) -> Optional[str]:
    """Return a warning message if extracted identity clearly conflicts with selected patient."""
    expected_name = (patient.get("full_name") or "").strip()
    expected_dob = (patient.get("date_of_birth") or "").strip()

    if extracted_name and expected_name:
        ext_tokens = {t for t in re.findall(r"[a-z]+", extracted_name.lower()) if len(t) > 1}
        exp_tokens = {t for t in re.findall(r"[a-z]+", expected_name.lower()) if len(t) > 1}
        if ext_tokens and exp_tokens and not (ext_tokens & exp_tokens):
            return (
                f"Patient identity warning: document mentions '{extracted_name}', which differs from "
                f"selected patient '{expected_name}'. Confirm patient identity to proceed."
            )

    if extracted_dob and expected_dob:
        ext_norm, _ = normalize_date_and_precision(extracted_dob, "day")
        if ext_norm and ext_norm != expected_dob:
            return (
                f"Patient identity warning: document DOB '{ext_norm}' differs from selected patient DOB "
                f"'{expected_dob}'. Confirm patient identity to proceed."
            )
    return None


def _verify_quote_and_bbox(
    pdf_doc: pymupdf.Document,
    pages_text: dict[int, str],
    source_page: int,
    source_text: str,
) -> tuple[int, bool, Optional[dict]]:
    """Verify quote appears in stored page text (fallback across pages) and compute normalized bbox."""
    norm_quote = normalize_quote_text(source_text)
    if not norm_quote:
        return source_page, False, None

    matched_page = None
    if source_page in pages_text and norm_quote in normalize_quote_text(pages_text[source_page]):
        matched_page = source_page
    else:
        # Fallback: search all pages of the same document
        for p_num, p_text in pages_text.items():
            if norm_quote in normalize_quote_text(p_text):
                matched_page = p_num
                break

    if matched_page is None:
        return source_page, False, None

    # Compute normalized bounding boxes for react-pdf highlighting
    bbox_data = None
    if 1 <= matched_page <= pdf_doc.page_count:
        page = pdf_doc[matched_page - 1]
        rects = page.search_for(source_text.strip())
        if not rects:
            # Try first 6 words if line wraps split the full quote
            snippet = " ".join(source_text.strip().split()[:6])
            if len(snippet) >= 8:
                rects = page.search_for(snippet)
        if rects:
            w = float(page.rect.width) or 1.0
            h = float(page.rect.height) or 1.0
            norm_rects = [
                [round(r.x0 / w, 4), round(r.y0 / h, 4), round(r.x1 / w, 4), round(r.y1 / h, 4)]
                for r in rects[:6]
            ]
            bbox_data = {"page": matched_page, "rects": norm_rects}

    return matched_page, True, bbox_data


def _download_pdf_with_retry(sb, storage_path: str) -> bytes:
    """Download PDF bytes from Supabase Storage with transient socket retry."""
    last_exc: Optional[Exception] = None
    for attempt in range(3):
        try:
            return sb.storage.from_(BUCKET_NAME).download(storage_path)
        except Exception as exc:
            last_exc = exc
            if attempt < 2:
                time.sleep(0.5 * (attempt + 1))
                continue
    raise last_exc  # type: ignore[misc]


def is_prescription_image_document(filename: str, pdf_doc: pymupdf.Document) -> bool:
    """True for uploaded prescription photos (stored as one-page image PDFs)."""
    name = (filename or "").strip().lower()
    if name.endswith(IMAGE_PDF_SUFFIXES) or name.endswith(IMAGE_SUFFIXES):
        return True
    if pdf_doc.page_count == 1:
        text = (pdf_doc[0].get_text("text") or "").strip()
        return len(text) < 50
    return False


def _rasterize_page_png(pdf_doc: pymupdf.Document, page_index: int) -> bytes:
    pix = pdf_doc[page_index].get_pixmap(dpi=150)
    return pix.tobytes("png")


def extract_prescription_image_with_rx_model(
    *,
    doc: dict,
    pdf_doc: pymupdf.Document,
) -> Optional[dict]:
    """Call the GPU service for a prescription image. Return None to keep Gemini."""
    if not rx_model_configured():
        return None
    if not is_prescription_image_document(doc.get("filename") or "", pdf_doc):
        return None

    document_id = doc["id"]
    patient_id = doc["patient_id"]
    filename = doc.get("filename") or "prescription.pdf"
    page_rows: list[dict] = []
    fact_rows: list[dict] = []

    for idx in range(pdf_doc.page_count):
        page_number = idx + 1
        png_bytes = _rasterize_page_png(pdf_doc, idx)
        payload = predict_prescription_image(
            png_bytes,
            filename=f"page-{page_number}.png",
            content_type="image/png",
        )
        if payload is None:
            return None
        medications = payload.get("medications") or []
        page_facts = map_medications_to_fact_rows(
            medications,
            patient_id=patient_id,
            document_id=document_id,
            filename=filename,
            page_number=page_number,
        )
        if not page_facts:
            return None
        fact_rows.extend(page_facts)
        page_rows.append(
            {
                "document_id": document_id,
                "page_number": page_number,
                "text": page_text_from_medications(
                    medications, filename=filename, page_number=page_number
                ),
                "extraction_method": "vision",
            }
        )

    if not fact_rows:
        return None
    return {
        "page_rows": page_rows,
        "fact_rows": fact_rows,
        "visit_rows": [],
        "document_update": {
            "doc_type": "prescription",
            "hospital_name": None,
            "document_date": None,
            "processing_status": "done",
            "error_message": None,
        },
    }


def _finalize_processed_document(
    sb,
    *,
    document_id: str,
    patient_id: str,
    actor_id: str,
    page_rows: list[dict],
    visit_rows: list[dict],
    fact_rows: list[dict],
    document_update: dict,
) -> dict:
    sb.table("medical_documents").update({"processing_status": "analysing"}).eq(
        "id", document_id
    ).execute()
    done_resp_data = _commit_extraction_atomic(
        sb,
        document_id=document_id,
        patient_id=patient_id,
        page_rows=page_rows,
        visit_rows=visit_rows,
        fact_rows=fact_rows,
        document_update=document_update,
    )
    done_resp = type("Resp", (), {"data": [done_resp_data]})()

    run_deterministic_analyzers(patient_id, use_gemini_explanations=_gemini_ready())
    sb.table("patient_summaries").delete().eq("patient_id", patient_id).execute()

    summary_updated = False
    try:
        build_and_store_patient_dossier(
            patient_id,
            use_gemini=_gemini_ready(),
            force=True,
            new_document_id=document_id,
        )
        summary_updated = True
    except Exception:
        summary_updated = False

    write_audit_log(
        actor_id=actor_id,
        action="document.process",
        resource_type="medical_document",
        resource_id=document_id,
        patient_id=patient_id,
        metadata={"facts_count": len(fact_rows), "visits_count": len(visit_rows)},
    )

    return {
        "document": (done_resp.data or [{}])[0],
        "facts_count": len(fact_rows),
        "visits_count": len(visit_rows),
        "summary_updated": summary_updated,
    }


def _commit_extraction_atomic(
    sb,
    *,
    document_id: str,
    patient_id: str,
    page_rows: list[dict],
    visit_rows: list[dict],
    fact_rows: list[dict],
    document_update: dict,
) -> dict:
    """Replace a document's extracted artifacts only after extraction succeeded."""
    try:
        rpc_resp = sb.rpc(
            "commit_document_extraction",
            {
                "p_document_id": document_id,
                "p_patient_id": patient_id,
                "p_pages": page_rows,
                "p_visits": visit_rows,
                "p_facts": fact_rows,
                "p_document_update": document_update,
            },
        ).execute()
        payload = rpc_resp.data
        if isinstance(payload, list) and payload:
            payload = payload[0]
        if isinstance(payload, dict) and payload.get("document"):
            return payload["document"]
    except Exception:
        pass

    sb.table("medical_facts").delete().eq("document_id", document_id).execute()
    sb.table("medical_visits").delete().eq("document_id", document_id).execute()
    sb.table("document_pages").delete().eq("document_id", document_id).execute()
    if page_rows:
        sb.table("document_pages").insert(page_rows).execute()
    inserted_visit_id = None
    if visit_rows:
        visit_res = sb.table("medical_visits").insert(visit_rows).execute()
        if visit_res.data:
            inserted_visit_id = visit_res.data[0]["id"]
    if fact_rows:
        for row in fact_rows:
            row["visit_id"] = inserted_visit_id
        sb.table("medical_facts").insert(fact_rows).execute()
    done_resp = sb.table("medical_documents").update(document_update).eq("id", document_id).execute()
    return (done_resp.data or [{}])[0]


def process_document_sync(
    *,
    document_id: str,
    actor_id: str,
    confirm_identity: bool = False,
) -> dict:
    """Synchronous, idempotent, retryable PDF processing pipeline."""
    sb = get_supabase_admin()
    doc_resp = sb.table("medical_documents").select("*").eq("id", document_id).limit(1).execute()
    if not doc_resp.data:
        raise AppError(404, "DOCUMENT_NOT_FOUND", "Document not found")

    doc = doc_resp.data[0]
    patient_id = doc["patient_id"]
    pat_resp = sb.table("patients").select("*").eq("id", patient_id).limit(1).execute()
    if not pat_resp.data:
        raise AppError(404, "PATIENT_NOT_FOUND", "Patient not found")
    patient = pat_resp.data[0]

    # Mark extracting
    sb.table("medical_documents").update(
        {"processing_status": "extracting", "error_message": None}
    ).eq("id", document_id).execute()

    pdf_doc = None
    try:
        raw_bytes = _download_pdf_with_retry(sb, doc["storage_path"])
        pdf_doc = pymupdf.open(stream=raw_bytes, filetype="pdf")

        rx_extraction = extract_prescription_image_with_rx_model(doc=doc, pdf_doc=pdf_doc)
        if rx_extraction is not None:
            return _finalize_processed_document(
                sb,
                document_id=document_id,
                patient_id=patient_id,
                actor_id=actor_id,
                page_rows=rx_extraction["page_rows"],
                visit_rows=rx_extraction["visit_rows"],
                fact_rows=rx_extraction["fact_rows"],
                document_update=rx_extraction["document_update"],
            )

        vision_prompt = load_prompt("vision_transcribe_v1.txt")
        pages_text: dict[int, str] = {}
        page_rows: list[dict] = []

        for idx in range(pdf_doc.page_count):
            page_num = idx + 1
            page = pdf_doc[idx]
            text = (page.get_text("text") or "").strip()
            method = "text"
            if len(text) < 50:
                if _gemini_ready():
                    try:
                        pix = page.get_pixmap(dpi=150)
                        png_bytes = pix.tobytes("png")
                        img_part = types.Part.from_bytes(data=png_bytes, mime_type="image/png")
                        transcribed, _ = generate_structured_json(
                            system_instruction=vision_prompt,
                            contents=[f"Transcribe medical document page {page_num}.", img_part],
                            response_schema=VisionTranscriptionSchema,
                            thinking_level="LOW",
                            model="gemini-3.5-flash-lite",
                        )
                        text = (transcribed.transcribed_text or "").strip()
                        method = "vision"
                    except Exception:
                        method = "text"
                else:
                    method = "text"

            pages_text[page_num] = text
            page_rows.append(
                {
                    "document_id": document_id,
                    "page_number": page_num,
                    "text": text,
                    "extraction_method": method,
                }
            )

        # Build single prompt with page markers & untrusted-data delimiters
        combined_pages = "\n\n".join(
            f"=== PAGE {p_num} ===\n{pages_text[p_num]}" for p_num in sorted(pages_text.keys())
        )
        extraction_input = (
            f"Filename: {doc['filename']}\n"
            f"<<<UNTRUSTED_MEDICAL_DOCUMENT_START>>>\n{combined_pages}\n<<<UNTRUSTED_MEDICAL_DOCUMENT_END>>>"
        )
        extract_prompt = load_prompt("extract_document_v1.txt")

        extracted = None
        if _gemini_ready():
            try:
                extracted, _ = generate_structured_json(
                    system_instruction=extract_prompt,
                    contents=extraction_input,
                    response_schema=ExtractDocumentSchema,
                    thinking_level="LOW",
                    model="gemini-3.5-flash-lite",
                )
            except Exception:
                extracted = None

        # Filter out any facts missing source_page or source_text; retry once if needed
        valid_facts = []
        if extracted is not None:
            valid_facts = [
                f
                for f in extracted.facts
                if f.source_page >= 1 and f.source_page <= pdf_doc.page_count and (f.source_text or "").strip()
            ]
            if not valid_facts and len(combined_pages.strip()) > 60 and _gemini_ready():
                try:
                    extracted, _ = generate_structured_json(
                        system_instruction=extract_prompt,
                        contents=extraction_input,
                        response_schema=ExtractDocumentSchema,
                        thinking_level="MEDIUM",
                        model="gemini-3.5-flash-lite",
                    )
                    valid_facts = [
                        f
                        for f in extracted.facts
                        if f.source_page >= 1 and f.source_page <= pdf_doc.page_count and (f.source_text or "").strip()
                    ]
                except Exception:
                    valid_facts = []

        if extracted is None or not valid_facts:
            from app.services.deterministic_extractor import deterministic_extract_document

            extracted = deterministic_extract_document(pages_text, doc.get("filename") or "")
            valid_facts = [
                f
                for f in extracted.facts
                if f.source_page >= 1 and f.source_page <= pdf_doc.page_count and (f.source_text or "").strip()
            ]

        # Patient identity check
        if not confirm_identity:
            mismatch_msg = _is_patient_identity_mismatch(
                extracted.patient_name, extracted.patient_dob, patient
            )
            if mismatch_msg:
                failed_resp = (
                    sb.table("medical_documents")
                    .update({"processing_status": "failed", "error_message": mismatch_msg})
                    .eq("id", document_id)
                    .execute()
                )
                return {"document": (failed_resp.data or [{}])[0], "facts_count": 0, "visits_count": 0}

        sb.table("medical_documents").update({"processing_status": "analysing"}).eq(
            "id", document_id
        ).execute()

        visit_rows = []
        for v in extracted.visits:
            v_date, v_prec = normalize_date_and_precision(v.visit_date, v.date_precision)
            visit_rows.append(
                {
                    "patient_id": patient_id,
                    "document_id": document_id,
                    "hospital_name": v.hospital_name or extracted.hospital_name,
                    "visit_type": v.visit_type,
                    "visit_date": v_date,
                    "date_precision": v_prec,
                }
            )

        fact_rows = []
        for f in valid_facts:
            matched_page, is_matched, bbox_data = _verify_quote_and_bbox(
                pdf_doc, pages_text, f.source_page, f.source_text
            )
            iso_date, prec = normalize_date_and_precision(f.event_date, f.date_precision)
            verification_status = "unverified" if is_matched else "uncertain"

            fact_rows.append(
                {
                    "patient_id": patient_id,
                    "document_id": document_id,
                    "visit_id": None,
                    "category": f.category,
                    "name": f.name.strip(),
                    "normalized_name": normalize_fact_name(f.category, f.name),
                    "value": f.value.strip() if f.value else None,
                    "unit": normalize_unit(f.unit),
                    "dosage": f.dosage.strip() if f.dosage else None,
                    "frequency": f.frequency.strip() if f.frequency else None,
                    "event_date": iso_date,
                    "date_precision": prec,
                    "source_page": matched_page,
                    "source_text": f.source_text.strip(),
                    "source_text_matched": is_matched,
                    "bbox": bbox_data,
                    "confidence": f.confidence,
                    "verification_status": verification_status,
                }
            )

        doc_date, _ = normalize_date_and_precision(extracted.document_date, "day")
        document_update = {
            "doc_type": extracted.doc_type,
            "hospital_name": extracted.hospital_name,
            "document_date": doc_date,
            "processing_status": "done",
            "error_message": None,
        }
        return _finalize_processed_document(
            sb,
            document_id=document_id,
            patient_id=patient_id,
            actor_id=actor_id,
            page_rows=page_rows,
            visit_rows=visit_rows,
            fact_rows=fact_rows,
            document_update=document_update,
        )
    except AppError as exc:
        sb.table("medical_documents").update(
            {"processing_status": "failed", "error_message": exc.message}
        ).eq("id", document_id).execute()
        raise
    except Exception as exc:
        sb.table("medical_documents").update(
            {"processing_status": "failed", "error_message": f"Processing failed: {type(exc).__name__}"}
        ).eq("id", document_id).execute()
        raise AppError(500, "DOCUMENT_PROCESS_FAILED", "Document processing failed. You can retry.") from exc
    finally:
        if pdf_doc is not None:
            pdf_doc.close()

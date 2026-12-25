from datetime import datetime, timezone
import hashlib
import json
from typing import Optional

from pydantic import BaseModel

from app.core.auth import get_supabase_admin
from app.prompts.loader import load_prompt
from app.services.compare_service import compute_facts_hash
from app.services.gemini_client import generate_structured_json

BUCKET_NAME = "medical-documents"
DOSSIER_KIND = "detailed_dossier"
DOSSIER_COMPARE_KEY = "dossier"
DOSSIER_FILENAME = "detailed_summary.txt"


class DossierNarrativeSchema(BaseModel):
    detailed_narrative: str


def dossier_storage_path(patient_id: str) -> str:
    return f"{patient_id}/{DOSSIER_FILENAME}"


def _upload_text_to_storage(sb, path: str, text_content: str) -> None:
    """Create or overwrite the patient's detailed_summary.txt inside Supabase Storage."""
    payload = text_content.encode("utf-8")
    bucket = sb.storage.from_(BUCKET_NAME)
    try:
        bucket.upload(
            path=path,
            file=payload,
            file_options={"content-type": "text/plain; charset=utf-8", "upsert": "true"},
        )
    except Exception:
        try:
            bucket.update(
                path=path,
                file=payload,
                file_options={"content-type": "text/plain; charset=utf-8"},
            )
        except Exception:
            try:
                bucket.remove([path])
            except Exception:
                pass
            bucket.upload(
                path=path,
                file=payload,
                file_options={"content-type": "text/plain; charset=utf-8"},
            )


def _storage_file_exists(sb, patient_id: str) -> bool:
    try:
        items = sb.storage.from_(BUCKET_NAME).list(patient_id) or []
        return any((item or {}).get("name") == DOSSIER_FILENAME for item in items)
    except Exception:
        return False


def _sync_patient_table_columns(sb, patient: dict, detailed_text: str, storage_path: str, updated_at: str) -> None:
    """Mirror summary onto public.patients if optional summary columns exist in PostgreSQL."""
    if "detailed_summary" not in patient:
        return
    try:
        sb.table("patients").update(
            {
                "detailed_summary": detailed_text,
                "summary_storage_path": storage_path,
                "summary_updated_at": updated_at,
            }
        ).eq("id", patient["id"]).execute()
    except Exception:
        pass


def _format_fact_line(f: dict, docs_by_id: dict[str, dict]) -> str:
    doc = docs_by_id.get(f.get("document_id") or "") or {}
    parts = [f["name"]]
    if f.get("value"):
        parts.append(f"= {f['value']}{(' ' + f['unit']) if f.get('unit') else ''}")
    if f.get("dosage"):
        parts.append(f"({f['dosage']}{(', ' + f['frequency']) if f.get('frequency') else ''})")
    elif f.get("frequency"):
        parts.append(f"({f['frequency']})")
    dt = f.get("event_date") or doc.get("document_date") or "date unknown"
    hosp = doc.get("hospital_name") or "hospital unspecified"
    fname = doc.get("filename") or "Document"
    pg = f.get("source_page") or 1
    status = f.get("verification_status") or "unverified"
    quote = (f.get("source_text") or "").strip().replace("\n", " ")[:180]
    return (
        f"- { ' '.join(parts) } | Date: {dt} | Source: {hosp} ({fname}, p.{pg}) | "
        f"Status: {status} | FactID: {f['id']}"
        + (f" | Quote: \"{quote}\"" if quote else "")
    )


def _build_deterministic_narrative(
    patient: dict,
    docs: list[dict],
    visits: list[dict],
    facts: list[dict],
    discrepancies: list[dict],
    missing: list[dict],
) -> str:
    if not docs and not facts:
        return (
            f"Patient {patient.get('full_name') or 'Unknown'} (Code: {patient.get('patient_code')}) "
            "does not have any uploaded or processed medical documents yet."
        )

    cats: dict[str, list[str]] = {}
    for f in facts:
        cats.setdefault(f["category"], []).append(f["name"])

    lines = [
        f"Patient {patient.get('full_name') or 'Unknown'} (Code: {patient.get('patient_code')}) has "
        f"{len(docs)} processed medical document(s), {len(visits)} recorded visit(s), and {len(facts)} clinical fact(s)."
    ]
    diag = list(dict.fromkeys(cats.get("diagnosis", []) + cats.get("condition", [])))
    if diag:
        lines.append(f"Documented diagnoses/conditions: {', '.join(diag)}.")
    meds = list(dict.fromkeys(cats.get("medication", [])))
    if meds:
        lines.append(f"Documented medications across records: {', '.join(meds)}.")
    allergies = list(dict.fromkeys(cats.get("allergy", [])))
    if allergies:
        lines.append(f"Allergy documentation: {', '.join(allergies)}.")
    procs = list(dict.fromkeys(cats.get("procedure", [])))
    if procs:
        lines.append(f"Documented procedures: {', '.join(procs)}.")
    labs = list(dict.fromkeys(cats.get("lab", [])))
    if labs:
        lines.append(f"Laboratory tests recorded: {', '.join(labs[:15])}.")
    open_disc = [d for d in discrepancies if d.get("status") == "open"]
    open_miss = [m for m in missing if m.get("status") == "open"]
    if open_disc or open_miss:
        lines.append(
            f"Attention radar shows {len(open_disc)} open discrepancy/conflict alert(s) and "
            f"{len(open_miss)} missing/unclear record item(s) requiring clinician review."
        )
    return " ".join(lines)


def _build_report_excerpts_for_ai(
    sb,
    docs: list[dict],
    new_document_id: Optional[str] = None,
) -> list[dict]:
    """Load compact raw page text excerpts grouped chronologically so full report context is synthesized."""
    if not docs:
        return []
    doc_ids = [d["id"] for d in docs]
    pages = (
        sb.table("document_pages")
        .select("document_id, page_number, text")
        .in_("document_id", doc_ids)
        .order("page_number", desc=False)
        .execute()
        .data
        or []
    )
    pages_by_doc: dict[str, list[dict]] = {}
    for p in pages:
        txt = (p.get("text") or "").strip()
        if txt:
            pages_by_doc.setdefault(p["document_id"], []).append(
                {"page": p["page_number"], "text": txt}
            )

    chrono_docs = sorted(
        docs,
        key=lambda d: (d.get("document_date") or "9999-99-99", d.get("filename") or ""),
    )
    excerpts: list[dict] = []
    total_chars = 0
    max_total_chars = 16000
    for d in chrono_docs:
        did = d["id"]
        doc_pages = pages_by_doc.get(did, [])
        if not doc_pages:
            continue
        is_new = bool(new_document_id and did == new_document_id)
        per_doc_cap = 6500 if is_new else 1800
        combined_doc_text = "\n".join(f"[p.{p['page']}] {p['text']}" for p in doc_pages)[:per_doc_cap]
        if not is_new and total_chars + len(combined_doc_text) > max_total_chars and excerpts:
            continue
        total_chars += len(combined_doc_text)
        excerpts.append(
            {
                "document_id": did,
                "filename": d.get("filename"),
                "document_date": d.get("document_date"),
                "hospital_name": d.get("hospital_name"),
                "doc_type": d.get("doc_type"),
                "is_newly_added_report": is_new,
                "content_excerpt": combined_doc_text,
            }
        )
    return excerpts


def _assemble_detailed_text(
    *,
    patient: dict,
    narrative: str,
    docs: list[dict],
    docs_by_id: dict[str, dict],
    visits: list[dict],
    facts: list[dict],
    discrepancies: list[dict],
    missing: list[dict],
    generated_at: str,
) -> str:
    sections: list[str] = []
    sections.append(
        "\n".join(
            [
                "====================================================================",
                "MEDISTORY AI — CONSOLIDATED PATIENT CLINICAL SUMMARY DOSSIER",
                "====================================================================",
                f"Patient Name       : {patient.get('full_name') or 'Unknown'}",
                f"Patient Code       : {patient.get('patient_code') or 'N/A'}",
                f"Date of Birth      : {patient.get('date_of_birth') or 'Unknown'}",
                f"Sex / Blood Group  : {patient.get('sex') or 'Unknown'} / {patient.get('blood_group') or 'Unknown'}",
                f"Emergency Contact  : {patient.get('emergency_contact_name') or 'None'} ({patient.get('emergency_contact_phone') or 'N/A'})",
                f"Summary Updated At : {generated_at}",
                f"Records Indexed    : {len(docs)} PDFs | {len(visits)} Visits | {len(facts)} Clinical Facts",
                "Disclaimer         : AI-assisted summary from synthetic/uploaded records for clinician review, not a diagnosis.",
            ]
        )
    )

    sections.append("DETAILED CLINICAL DESCRIPTION:\n" + narrative.strip())

    doc_lines = ["REPORT-BY-REPORT SOURCE INDEX & EXTRACTED FINDINGS:"]
    facts_by_doc: dict[str, list[dict]] = {}
    for f in facts:
        if f.get("document_id"):
            facts_by_doc.setdefault(f["document_id"], []).append(f)

    if docs:
        chrono_docs = sorted(
            docs,
            key=lambda d: (d.get("document_date") or "9999-99-99", d.get("filename") or ""),
        )
        for idx, d in enumerate(chrono_docs, start=1):
            doc_facts = facts_by_doc.get(d["id"], [])
            doc_lines.append(
                f"\n[{idx}] {d.get('filename')} | Date: {d.get('document_date') or 'unknown'} | "
                f"Hospital: {d.get('hospital_name') or 'unspecified'} | Type: {d.get('doc_type') or 'unknown'} | "
                f"Facts: {len(doc_facts)} | DocID: {d['id']}"
            )
            for df in doc_facts[:25]:
                doc_lines.append(f"    * [{df.get('category')}] {df.get('name')}" + (f": {df.get('value')} {df.get('unit') or ''}".rstrip() if df.get("value") else "") + (f" ({df.get('dosage')} {df.get('frequency') or ''})".rstrip() if df.get("dosage") else ""))
    else:
        doc_lines.append("- No processed documents uploaded yet.")
    if visits:
        doc_lines.append("\nHospital Visits Timeline:")
        for v in visits:
            doc_lines.append(
                f"- {v.get('visit_date') or 'date unknown'} ({v.get('date_precision')}) | "
                f"{(v.get('visit_type') or 'visit').title()} at {v.get('hospital_name') or 'unspecified'} "
                f"(DocID: {v.get('document_id')})"
            )
    sections.append("\n".join(doc_lines))

    grouped_specs = [
        ("DIAGNOSES & CONDITIONS", ("diagnosis", "condition")),
        ("MEDICATIONS & DOSAGES", ("medication",)),
        ("ALLERGIES & SENSITIVITIES", ("allergy",)),
        ("PROCEDURES & INTERVENTIONS", ("procedure",)),
        ("LABORATORY RESULTS & VITALS", ("lab", "observation")),
        ("FOLLOW-UPS & CARE INSTRUCTIONS", ("followup",)),
    ]
    for title, cats in grouped_specs:
        matching = [f for f in facts if f.get("category") in cats]
        block = [f"{title} ({len(matching)}):"]
        if matching:
            for f in matching:
                block.append(_format_fact_line(f, docs_by_id))
        else:
            block.append("- None documented in uploaded records.")
        sections.append("\n".join(block))

    alert_lines = [f"ATTENTION ALERTS, CONFLICTS & MISSING HISTORY ({len(discrepancies)} conflicts, {len(missing)} missing items):"]
    for d in discrepancies:
        alert_lines.append(
            f"- [{(d.get('severity') or 'medium').upper()} | {d.get('status')}] {d.get('type')}: {d.get('explanation')}"
        )
    for m in missing:
        alert_lines.append(
            f"- [MISSING | {m.get('priority') or 'medium'} | {m.get('status')}] {m.get('description')} — {m.get('reason')}"
        )
    if not discrepancies and not missing:
        alert_lines.append("- No conflicts or missing-history alerts currently flagged.")
    sections.append("\n".join(alert_lines))

    return "\n\n".join(sections) + "\n"


def build_and_store_patient_dossier(
    patient_id: str,
    *,
    use_gemini: bool = True,
    force: bool = False,
    new_document_id: Optional[str] = None,
) -> dict:
    """
    Build the consolidated detailed text summary from stored PostgreSQL clinical data (never re-reading PDFs),
    cache it in patient_summaries (kind='detailed_dossier'), mirror to patients if supported,
    and write detailed_summary.txt into the patient's Supabase Storage folder.
    """
    sb = get_supabase_admin()
    pat_rows = sb.table("patients").select("*").eq("id", patient_id).limit(1).execute().data or []
    if not pat_rows:
        return {}
    patient = pat_rows[0]

    docs = (
        sb.table("medical_documents")
        .select("id, filename, hospital_name, document_date, doc_type, page_count")
        .eq("patient_id", patient_id)
        .eq("processing_status", "done")
        .order("document_date", desc=True)
        .execute()
        .data
        or []
    )
    docs_by_id = {d["id"]: d for d in docs}

    facts = (
        sb.table("medical_facts")
        .select("*")
        .eq("patient_id", patient_id)
        .neq("verification_status", "rejected")
        .order("event_date", desc=True)
        .execute()
        .data
        or []
    )
    visits = (
        sb.table("medical_visits")
        .select("*")
        .eq("patient_id", patient_id)
        .order("visit_date", desc=True)
        .execute()
        .data
        or []
    )
    discrepancies = (
        sb.table("discrepancies")
        .select("*")
        .eq("patient_id", patient_id)
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    missing = (
        sb.table("missing_items")
        .select("*")
        .eq("patient_id", patient_id)
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )

    base_hash = compute_facts_hash(facts, discrepancies, missing)
    doc_sig = ",".join(sorted(d["id"] for d in docs))
    facts_hash = hashlib.sha256(
        f"{base_hash}|{len(docs)}|{len(visits)}|{doc_sig}".encode("utf-8")
    ).hexdigest()
    storage_path = dossier_storage_path(patient_id)

    if not force:
        cached = (
            sb.table("patient_summaries")
            .select("*")
            .eq("patient_id", patient_id)
            .eq("kind", DOSSIER_KIND)
            .eq("compare_key", DOSSIER_COMPARE_KEY)
            .eq("facts_hash", facts_hash)
            .limit(1)
            .execute()
            .data
        )
        if cached:
            content = dict(cached[0].get("content") or {})
            detailed_text = content.get("detailed_text") or ""
            if detailed_text and not _storage_file_exists(sb, patient_id):
                _upload_text_to_storage(sb, storage_path, detailed_text)
            return {
                **content,
                "cached": True,
                "generated_at": cached[0].get("generated_at"),
            }

    previous_rows = (
        sb.table("patient_summaries")
        .select("content")
        .eq("patient_id", patient_id)
        .eq("kind", DOSSIER_KIND)
        .limit(1)
        .execute()
        .data
        or []
    )
    previous_narrative = (
        (previous_rows[0].get("content") or {}).get("narrative") or ""
        if previous_rows
        else ""
    )

    narrative = _build_deterministic_narrative(patient, docs, visits, facts, discrepancies, missing)
    if use_gemini and (facts or docs):
        chrono_facts = sorted(
            facts,
            key=lambda f: (f.get("event_date") or "9999-99-99", f.get("created_at") or ""),
        )
        compact_facts = [
            {
                "id": f["id"],
                "document_id": f.get("document_id"),
                "category": f["category"],
                "name": f["name"],
                "value": f.get("value"),
                "unit": f.get("unit"),
                "dosage": f.get("dosage"),
                "frequency": f.get("frequency"),
                "date": f.get("event_date"),
                "doc": (docs_by_id.get(f["document_id"]) or {}).get("filename"),
                "hospital": (docs_by_id.get(f["document_id"]) or {}).get("hospital_name"),
                "page": f.get("source_page"),
                "source_text": (f.get("source_text") or "")[:160],
                "status": f.get("verification_status"),
            }
            for f in chrono_facts[:300]
        ]
        report_excerpts = _build_report_excerpts_for_ai(sb, docs, new_document_id=new_document_id)
        newly_added_doc = docs_by_id.get(new_document_id) if new_document_id else None
        try:
            res, _ = generate_structured_json(
                system_instruction=load_prompt("patient_dossier_v1.txt"),
                contents=json.dumps(
                    {
                        "patient": {
                            "full_name": patient.get("full_name"),
                            "patient_code": patient.get("patient_code"),
                            "date_of_birth": patient.get("date_of_birth"),
                            "sex": patient.get("sex"),
                            "blood_group": patient.get("blood_group"),
                        },
                        "previous_narrative": previous_narrative[:6000] if previous_narrative else None,
                        "newly_added_report": newly_added_doc,
                        "documents": sorted(
                            docs,
                            key=lambda d: (d.get("document_date") or "9999-99-99", d.get("filename") or ""),
                        ),
                        "document_page_excerpts": report_excerpts,
                        "visits": visits[:50],
                        "facts": compact_facts,
                        "discrepancies": discrepancies[:40],
                        "missing_items": missing[:40],
                    }
                ),
                response_schema=DossierNarrativeSchema,
                thinking_level="LOW",
                model="gemini-3.5-flash",
            )
            if (res.detailed_narrative or "").strip():
                narrative = res.detailed_narrative.strip()
        except Exception:
            pass

    now_iso = datetime.now(timezone.utc).isoformat()
    detailed_text = _assemble_detailed_text(
        patient=patient,
        narrative=narrative,
        docs=docs,
        docs_by_id=docs_by_id,
        visits=visits,
        facts=facts,
        discrepancies=discrepancies,
        missing=missing,
        generated_at=now_iso,
    )

    _upload_text_to_storage(sb, storage_path, detailed_text)

    content_payload = {
        "detailed_text": detailed_text,
        "narrative": narrative,
        "storage_path": storage_path,
        "facts_hash": facts_hash,
        "documents_count": len(docs),
        "visits_count": len(visits),
        "facts_count": len(facts),
        "open_conflicts_count": sum(1 for d in discrepancies if d.get("status") == "open"),
        "open_missing_count": sum(1 for m in missing if m.get("status") == "open"),
    }

    sb.table("patient_summaries").delete().eq("patient_id", patient_id).eq("kind", DOSSIER_KIND).execute()
    inserted = (
        sb.table("patient_summaries")
        .insert(
            {
                "patient_id": patient_id,
                "kind": DOSSIER_KIND,
                "compare_key": DOSSIER_COMPARE_KEY,
                "facts_hash": facts_hash,
                "content": content_payload,
            }
        )
        .execute()
        .data
    )
    gen_at = inserted[0].get("generated_at") if inserted else now_iso
    _sync_patient_table_columns(sb, patient, detailed_text, storage_path, gen_at or now_iso)
    return {**content_payload, "cached": False, "generated_at": gen_at}


def get_or_build_detailed_dossier(
    patient_id: str,
    *,
    use_gemini: bool = False,
    force_regenerate: bool = False,
) -> dict:
    """Return existing detailed summary dossier if fresh, or build/persist one automatically."""
    return build_and_store_patient_dossier(
        patient_id,
        use_gemini=use_gemini,
        force=force_regenerate,
    )


def get_dossier_signed_url(patient_id: str) -> Optional[str]:
    sb = get_supabase_admin()
    path = dossier_storage_path(patient_id)
    try:
        signed = sb.storage.from_(BUCKET_NAME).create_signed_url(path, 300)
        return signed.get("signedURL") or signed.get("signedUrl")
    except Exception:
        return None

import json

from pydantic import BaseModel, Field

from app.core.auth import get_supabase_admin
from app.prompts.loader import load_prompt
from app.services.compare_service import compute_facts_hash
from app.services.gemini_client import generate_structured_json


class BriefNarrativeSchema(BaseModel):
    overview: str
    cited_fact_ids: list[str] = Field(default_factory=list)


def get_or_generate_patient_brief(patient_id: str, force_regenerate: bool = False) -> dict:
    """Assemble and cache the 5-Minute Patient Brief keyed by the current fact-set hash."""
    sb = get_supabase_admin()

    docs = (
        sb.table("medical_documents")
        .select("id, filename, hospital_name, document_date, doc_type")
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
    visits = (
        sb.table("medical_visits")
        .select("*")
        .eq("patient_id", patient_id)
        .order("visit_date", desc=True)
        .execute()
        .data
        or []
    )

    facts_hash = compute_facts_hash(facts, discrepancies, missing)
    if not force_regenerate:
        cached = (
            sb.table("patient_summaries")
            .select("*")
            .eq("patient_id", patient_id)
            .eq("kind", "brief")
            .eq("compare_key", "brief")
            .eq("facts_hash", facts_hash)
            .limit(1)
            .execute()
            .data
        )
        if cached:
            return {**cached[0]["content"], "cached": True, "generated_at": cached[0]["generated_at"]}

    # Build deterministic sections
    def _doc_label(f: dict) -> str:
        d = docs_by_id.get(f["document_id"], {})
        fname = d.get("filename", "Document")
        dt = f.get("event_date") or d.get("document_date") or "date unknown"
        return f"documented in {fname}, {dt}"

    diagnoses = [
        {
            "fact_id": f["id"],
            "name": f["name"],
            "event_date": f.get("event_date"),
            "source_label": _doc_label(f),
            "document_id": f["document_id"],
            "source_page": f["source_page"],
        }
        for f in facts
        if f["category"] in ("diagnosis", "condition")
    ]

    latest_meds_by_norm: dict[str, dict] = {}
    for f in facts:
        if f["category"] == "medication" and f["normalized_name"] not in latest_meds_by_norm:
            latest_meds_by_norm[f["normalized_name"]] = {
                "fact_id": f["id"],
                "name": f["name"],
                "dosage": f.get("dosage"),
                "frequency": f.get("frequency"),
                "label": _doc_label(f),
                "document_id": f["document_id"],
                "source_page": f["source_page"],
            }

    allergies_and_uncertainties = [
        {
            "fact_id": f["id"],
            "name": f["name"],
            "verification_status": f["verification_status"],
            "source_label": _doc_label(f),
            "document_id": f["document_id"],
            "source_page": f["source_page"],
        }
        for f in facts
        if f["category"] == "allergy" or f["verification_status"] == "uncertain"
    ]

    procedures = [
        {
            "fact_id": f["id"],
            "name": f["name"],
            "event_date": f.get("event_date"),
            "source_label": _doc_label(f),
            "document_id": f["document_id"],
            "source_page": f["source_page"],
        }
        for f in facts
        if f["category"] == "procedure"
    ]

    significant_labs = [
        {
            "fact_id": f["id"],
            "name": f["name"],
            "value": f.get("value"),
            "unit": f.get("unit"),
            "event_date": f.get("event_date"),
            "source_label": _doc_label(f),
            "document_id": f["document_id"],
            "source_page": f["source_page"],
        }
        for f in facts
        if f["category"] == "lab"
    ]

    major_events = [
        {
            "visit_id": v["id"],
            "visit_type": v["visit_type"],
            "hospital_name": v.get("hospital_name"),
            "visit_date": v.get("visit_date"),
            "document_id": v["document_id"],
        }
        for v in visits
    ]

    dated_docs = [d["document_date"] for d in docs if d.get("document_date")]
    dated_facts = [f["event_date"] for f in facts if f.get("event_date")]
    all_dates = sorted(dated_docs + dated_facts)
    latest_record_date = all_dates[-1] if all_dates else None

    overview_text = "No processed clinical facts available yet."
    if facts:
        compact_facts = [
            {
                "id": f["id"],
                "category": f["category"],
                "name": f["name"],
                "value": f.get("value"),
                "dosage": f.get("dosage"),
                "date": f.get("event_date"),
                "doc": docs_by_id.get(f["document_id"], {}).get("filename"),
            }
            for f in facts[:60]
        ]
        try:
            res, _ = generate_structured_json(
                system_instruction=load_prompt("patient_brief_v1.txt"),
                contents=json.dumps(
                    {
                        "facts": compact_facts,
                        "open_conflicts_count": sum(1 for d in discrepancies if d["status"] == "open"),
                        "not_found_count": sum(1 for m in missing if m["status"] == "open"),
                    }
                ),
                response_schema=BriefNarrativeSchema,
                thinking_level="LOW",
                model="gemini-3.5-flash",
            )
            overview_text = res.overview
        except Exception:
            overview_text = (
                f"Synthesized from {len(docs)} uploaded documents and {len(facts)} clinical facts. "
                f"{sum(1 for d in discrepancies if d['status'] == 'open')} open record conflicts and "
                f"{sum(1 for m in missing if m['status'] == 'open')} items not found in uploaded records."
            )

    brief_content = {
        "overview": overview_text,
        "diagnoses": diagnoses,
        "latest_documented_medications": list(latest_meds_by_norm.values()),
        "allergies_and_uncertainties": allergies_and_uncertainties,
        "procedures": procedures,
        "significant_labs": significant_labs,
        "major_events": major_events,
        "record_conflicts": discrepancies,
        "missing_information": missing,
        "key_source_links": [
            {"document_id": d["id"], "filename": d["filename"], "document_date": d.get("document_date")}
            for d in docs
        ],
        "date_of_latest_record": latest_record_date,
        "facts_hash": facts_hash,
    }

    sb.table("patient_summaries").delete().eq("patient_id", patient_id).eq("kind", "brief").execute()
    inserted = (
        sb.table("patient_summaries")
        .insert(
            {
                "patient_id": patient_id,
                "kind": "brief",
                "compare_key": "brief",
                "facts_hash": facts_hash,
                "content": brief_content,
            }
        )
        .execute()
        .data
    )
    gen_at = inserted[0]["generated_at"] if inserted else None
    return {**brief_content, "cached": False, "generated_at": gen_at}

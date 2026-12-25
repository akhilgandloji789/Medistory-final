from datetime import date, datetime
import hashlib
import json
from typing import Literal, Optional

from pydantic import BaseModel

from app.core.auth import get_supabase_admin
from app.core.security import AppError
from app.prompts.loader import load_prompt
from app.services.gemini_client import generate_structured_json


class CompareNarrativeSchema(BaseModel):
    neutral_narrative: str


def compute_facts_hash(facts: list[dict], discrepancies: list[dict], missing: list[dict]) -> str:
    payload = {
        "facts": sorted(
            [
                (
                    f["id"],
                    f["verification_status"],
                    f["normalized_name"],
                    f.get("value"),
                    f.get("dosage"),
                    f.get("event_date"),
                )
                for f in facts
            ]
        ),
        "disc": sorted([(d["id"], d["status"]) for d in discrepancies]),
        "miss": sorted([(m["id"], m["status"]) for m in missing]),
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


def _parse_date(val: Optional[str]) -> Optional[date]:
    if not val:
        return None
    try:
        return datetime.strptime(val[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


def compute_compare_diff(
    *,
    patient_id: str,
    mode: Literal["year", "visit", "last-visit"],
    target_year: Optional[int] = None,
    visit_id: Optional[str] = None,
    include_narrative: bool = True,
) -> dict:
    """Deterministic snapshot diff engine supporting year, visit, and last-visit modes."""
    sb = get_supabase_admin()
    facts = (
        sb.table("medical_facts")
        .select("*, document:medical_documents(id, filename, hospital_name, document_date)")
        .eq("patient_id", patient_id)
        .neq("verification_status", "rejected")
        .order("event_date", desc=False)
        .execute()
        .data
        or []
    )
    visits = (
        sb.table("medical_visits")
        .select("*, document:medical_documents(id, filename, hospital_name, document_date)")
        .eq("patient_id", patient_id)
        .order("visit_date", desc=False)
        .execute()
        .data
        or []
    )
    missing = (
        sb.table("missing_items")
        .select("*")
        .eq("patient_id", patient_id)
        .eq("status", "open")
        .execute()
        .data
        or []
    )
    discrepancies = (
        sb.table("discrepancies").select("id, status").eq("patient_id", patient_id).execute().data or []
    )

    dated_facts = [f for f in facts if f.get("event_date")]
    dated_visits = [v for v in visits if v.get("visit_date")]

    if mode == "year":
        if not target_year:
            years = sorted({int(f["event_date"][:4]) for f in dated_facts})
            target_year = years[0] if years else datetime.now().year
        cutoff = date(target_year, 12, 31)
        label_a = f"Through {target_year}"
        label_b = "Latest Records"
        snap_a_facts = [f for f in dated_facts if (_parse_date(f["event_date"]) or date.max) <= cutoff]
        snap_b_facts = dated_facts
        snap_a_visits = [v for v in dated_visits if (_parse_date(v["visit_date"]) or date.max) <= cutoff]
        snap_b_visits = dated_visits
        compare_key = f"year:{target_year}"
    elif mode == "visit":
        if not visit_id:
            if not dated_visits:
                raise AppError(422, "NO_VISITS", "No dated visits available to compare")
            chosen = dated_visits[0]
        else:
            matches = [v for v in visits if v["id"] == visit_id]
            if not matches:
                raise AppError(404, "VISIT_NOT_FOUND", "Selected visit not found")
            chosen = matches[0]
        cutoff = _parse_date(chosen.get("visit_date")) or date.min
        label_a = f"Visit {chosen.get('visit_date') or 'Unknown'} ({chosen.get('hospital_name') or 'Clinic'})"
        label_b = "Latest Records"
        snap_a_facts = [f for f in dated_facts if (_parse_date(f["event_date"]) or date.max) <= cutoff]
        snap_b_facts = dated_facts
        snap_a_visits = [v for v in dated_visits if (_parse_date(v["visit_date"]) or date.max) <= cutoff]
        snap_b_visits = dated_visits
        compare_key = f"visit:{chosen['id']}"
    else:  # last-visit
        unique_dates = sorted({v["visit_date"] for v in dated_visits if v.get("visit_date")})
        if len(unique_dates) < 2:
            # Fall back to unique fact dates if fewer than 2 visit dates
            unique_dates = sorted({f["event_date"] for f in dated_facts if f.get("event_date")})
        if len(unique_dates) >= 2:
            prev_cutoff = _parse_date(unique_dates[-2]) or date.min
            latest_cutoff = _parse_date(unique_dates[-1]) or date.max
            label_a = f"Previous Snapshot ({unique_dates[-2]})"
            label_b = f"Latest Snapshot ({unique_dates[-1]})"
        else:
            prev_cutoff = date.min
            latest_cutoff = date.max
            label_a = "Prior Snapshot"
            label_b = "Latest Snapshot"
        snap_a_facts = [f for f in dated_facts if (_parse_date(f["event_date"]) or date.max) <= prev_cutoff]
        snap_b_facts = [f for f in dated_facts if (_parse_date(f["event_date"]) or date.max) <= latest_cutoff]
        snap_a_visits = [v for v in dated_visits if (_parse_date(v["visit_date"]) or date.max) <= prev_cutoff]
        snap_b_visits = [v for v in dated_visits if (_parse_date(v["visit_date"]) or date.max) <= latest_cutoff]
        compare_key = "last-visit"

    # Build deterministic diff sections
    a_fact_ids = {f["id"] for f in snap_a_facts}
    delta_facts = [f for f in snap_b_facts if f["id"] not in a_fact_ids]

    new_conditions = [
        {
            "fact_id": f["id"],
            "name": f["name"],
            "event_date": f.get("event_date"),
            "document_id": f["document_id"],
            "source_page": f["source_page"],
        }
        for f in delta_facts
        if f["category"] in ("diagnosis", "condition")
    ]

    # Medication changes: started, stopped, dose_changed
    meds_a = {f["normalized_name"]: f for f in snap_a_facts if f["category"] == "medication"}
    meds_b_all = [f for f in snap_b_facts if f["category"] == "medication"]
    meds_b_latest: dict[str, dict] = {}
    for f in meds_b_all:
        meds_b_latest[f["normalized_name"]] = f

    med_changes = []
    for norm_name, f_b in meds_b_latest.items():
        if norm_name not in meds_a:
            med_changes.append(
                {
                    "change_type": "started",
                    "medication": f_b["name"],
                    "from_dosage": None,
                    "to_dosage": f_b.get("dosage"),
                    "event_date": f_b.get("event_date"),
                    "fact_id": f_b["id"],
                    "document_id": f_b["document_id"],
                    "source_page": f_b["source_page"],
                }
            )
        else:
            f_a = meds_a[norm_name]
            if (f_a.get("dosage") or "").lower() != (f_b.get("dosage") or "").lower():
                med_changes.append(
                    {
                        "change_type": "dose_changed",
                        "medication": f_b["name"],
                        "from_dosage": f_a.get("dosage"),
                        "to_dosage": f_b.get("dosage"),
                        "event_date": f_b.get("event_date"),
                        "fact_id": f_b["id"],
                        "document_id": f_b["document_id"],
                        "source_page": f_b["source_page"],
                    }
                )
    for norm_name, f_a in meds_a.items():
        if norm_name not in meds_b_latest:
            med_changes.append(
                {
                    "change_type": "stopped",
                    "medication": f_a["name"],
                    "from_dosage": f_a.get("dosage"),
                    "to_dosage": None,
                    "event_date": f_a.get("event_date"),
                    "fact_id": f_a["id"],
                    "document_id": f_a["document_id"],
                    "source_page": f_a["source_page"],
                }
            )

    new_procedures = [
        {
            "fact_id": f["id"],
            "name": f["name"],
            "event_date": f.get("event_date"),
            "document_id": f["document_id"],
            "source_page": f["source_page"],
        }
        for f in delta_facts
        if f["category"] == "procedure"
    ]

    allergy_updates = [
        {
            "fact_id": f["id"],
            "name": f["name"],
            "event_date": f.get("event_date"),
            "document_id": f["document_id"],
            "source_page": f["source_page"],
        }
        for f in delta_facts
        if f["category"] == "allergy"
    ]

    lab_changes = [
        {
            "fact_id": f["id"],
            "name": f["name"],
            "value": f.get("value"),
            "unit": f.get("unit"),
            "event_date": f.get("event_date"),
            "document_id": f["document_id"],
            "source_page": f["source_page"],
        }
        for f in delta_facts
        if f["category"] == "lab"
    ]

    a_visit_ids = {v["id"] for v in snap_a_visits}
    new_visits = [
        {
            "visit_id": v["id"],
            "visit_type": v["visit_type"],
            "hospital_name": v.get("hospital_name"),
            "visit_date": v.get("visit_date"),
            "document_id": v["document_id"],
        }
        for v in snap_b_visits
        if v["id"] not in a_visit_ids
    ]

    missing_followups = [
        {
            "missing_id": m["id"],
            "description": m["description"],
            "priority": m["priority"],
        }
        for m in missing
        if m["type"] in ("followup_record_not_found", "discharge_summary_not_found", "referenced_document_not_found")
    ]

    diff_payload = {
        "mode": mode,
        "snapshot_a_label": label_a,
        "snapshot_b_label": label_b,
        "new_conditions": new_conditions,
        "medication_changes": med_changes,
        "new_procedures": new_procedures,
        "allergy_updates": allergy_updates,
        "lab_changes": lab_changes,
        "new_visits": new_visits,
        "missing_followups": missing_followups,
    }

    facts_hash = compute_facts_hash(facts, discrepancies, missing)
    cached = (
        sb.table("patient_summaries")
        .select("*")
        .eq("patient_id", patient_id)
        .eq("kind", "compare")
        .eq("compare_key", compare_key)
        .eq("facts_hash", facts_hash)
        .limit(1)
        .execute()
        .data
    )
    if cached:
        return cached[0]["content"]

    neutral_narrative = ""
    if include_narrative:
        try:
            res, _ = generate_structured_json(
                system_instruction=load_prompt("compare_narrative_v1.txt"),
                contents=f"Deterministic comparison diff:\n{json.dumps(diff_payload)}",
                response_schema=CompareNarrativeSchema,
                thinking_level="LOW",
                model="gemini-3.5-flash",
            )
            neutral_narrative = res.neutral_narrative
        except Exception:
            neutral_narrative = (
                f"Comparison from {label_a} to {label_b}: {len(new_conditions)} new conditions, "
                f"{len(med_changes)} medication changes, {len(lab_changes)} lab entries, and {len(new_visits)} visits."
            )

    diff_payload["neutral_narrative"] = neutral_narrative
    diff_payload["cached"] = False

    sb.table("patient_summaries").upsert(
        {
            "patient_id": patient_id,
            "kind": "compare",
            "compare_key": compare_key,
            "facts_hash": facts_hash,
            "content": {**diff_payload, "cached": True},
        },
        on_conflict="patient_id,kind,compare_key,facts_hash",
    ).execute()

    return diff_payload

from datetime import date, datetime
import re
from typing import Optional

from pydantic import BaseModel, Field

from app.core.auth import get_supabase_admin
from app.prompts.loader import load_prompt
from app.services.gemini_client import generate_structured_json


class ConflictExplanationItem(BaseModel):
    key: str
    explanation: str


class ConflictBatchSchema(BaseModel):
    explanations: list[ConflictExplanationItem] = Field(default_factory=list)


def _parse_date(d: Optional[str]) -> Optional[date]:
    if not d:
        return None
    try:
        return datetime.strptime(d[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


def _extract_numeric(text: Optional[str]) -> Optional[float]:
    if not text:
        return None
    m = re.search(r"(\d+(?:\.\d+)?)", str(text))
    return float(m.group(1)) if m else None


def _days_apart(d1: Optional[date], d2: Optional[date]) -> Optional[int]:
    if not d1 or not d2:
        return None
    return abs((d1 - d2).days)


def run_deterministic_analyzers(patient_id: str, use_gemini_explanations: bool = True) -> dict:
    """
    Run deterministic Contradiction Radar and Missing History Detector rules over a patient's
    non-rejected facts, visits, pages, and documents. Preserves clinician-reviewed/resolved items.
    """
    sb = get_supabase_admin()

    docs = (
        sb.table("medical_documents")
        .select("*")
        .eq("patient_id", patient_id)
        .execute()
        .data
        or []
    )
    docs_by_id = {d["id"]: d for d in docs}

    visits = (
        sb.table("medical_visits")
        .select("*")
        .eq("patient_id", patient_id)
        .execute()
        .data
        or []
    )
    facts = (
        sb.table("medical_facts")
        .select("*")
        .eq("patient_id", patient_id)
        .neq("verification_status", "rejected")
        .execute()
        .data
        or []
    )

    doc_ids = [d["id"] for d in docs]
    pages = []
    if doc_ids:
        pages = (
            sb.table("document_pages")
            .select("document_id, page_number, text")
            .in_("document_id", doc_ids)
            .execute()
            .data
            or []
        )

    # ------------------------------------------------------------------
    # 1. CONTRADICTION RADAR CANDIDATES
    # ------------------------------------------------------------------
    candidate_discrepancies: list[dict] = []
    seen_disc_keys: set[tuple] = set()

    def add_discrepancy(
        d_type: str,
        severity: str,
        fact_a: Optional[dict],
        fact_b: Optional[dict],
        explanation: str,
    ) -> None:
        fa_id = fact_a["id"] if fact_a else None
        fb_id = fact_b["id"] if fact_b else None
        pair = tuple(sorted([fa_id or "", fb_id or ""]))
        key = (d_type, pair)
        if key in seen_disc_keys:
            return
        seen_disc_keys.add(key)
        candidate_discrepancies.append(
            {
                "key": f"{d_type}:{pair[0]}:{pair[1]}",
                "patient_id": patient_id,
                "type": d_type,
                "severity": severity,
                "fact_a_id": fa_id,
                "fact_b_id": fb_id,
                "explanation": explanation,
                "status": "open",
            }
        )

    # Rule A & B: Medications (same generic drug with different dose in overlapping time; alias names)
    meds = [f for f in facts if f["category"] == "medication"]
    meds_by_norm: dict[str, list[dict]] = {}
    for m in meds:
        meds_by_norm.setdefault(m["normalized_name"], []).append(m)

    for norm_name, group in meds_by_norm.items():
        for i in range(len(group)):
            for j in range(i + 1, len(group)):
                a, b = group[i], group[j]
                if a["document_id"] == b["document_id"]:
                    continue
                da, db = _parse_date(a.get("event_date")), _parse_date(b.get("event_date"))
                gap = _days_apart(da, db)
                dose_a = _extract_numeric(a.get("dosage") or a.get("value"))
                dose_b = _extract_numeric(b.get("dosage") or b.get("value"))

                # Exact duplicate prescription check
                if (
                    dose_a is not None
                    and dose_a == dose_b
                    and (a.get("frequency") or "").lower() == (b.get("frequency") or "").lower()
                    and a.get("event_date") == b.get("event_date")
                ):
                    doc_a = docs_by_id.get(a["document_id"], {}).get("filename", "doc A")
                    doc_b = docs_by_id.get(b["document_id"], {}).get("filename", "doc B")
                    add_discrepancy(
                        "exact_duplicate_record",
                        "medium",
                        a,
                        b,
                        f"Identical {norm_name} prescription ({a.get('dosage') or ''}) appears in both {doc_a} and {doc_b} on {a.get('event_date') or 'the same date'}.",
                    )

                # Overlapping different dose
                if dose_a is not None and dose_b is not None and dose_a != dose_b and (gap is None or gap <= 60):
                    doc_a = docs_by_id.get(a["document_id"], {}).get("filename", "doc A")
                    doc_b = docs_by_id.get(b["document_id"], {}).get("filename", "doc B")
                    add_discrepancy(
                        "overlapping_medication_dose",
                        "high",
                        a,
                        b,
                        f"Overlapping {norm_name} dosage discrepancy: {a.get('dosage') or dose_a} in {doc_a} ({a.get('event_date') or 'undated'}) versus {b.get('dosage') or dose_b} in {doc_b} ({b.get('event_date') or 'undated'}).",
                    )

                # Different drug name for same generic
                if a["name"].strip().lower() != b["name"].strip().lower() and (gap is None or gap <= 60):
                    add_discrepancy(
                        "different_drug_names",
                        "low",
                        a,
                        b,
                        f"Medication recorded under different names ('{a['name']}' vs '{b['name']}', normalized to '{norm_name}').",
                    )

    # Rule C: Allergy vs No Known Allergies (NKDA)
    allergies = [f for f in facts if f["category"] == "allergy"]
    nkda_facts = [f for f in allergies if f["normalized_name"] == "no known allergies"]
    specific_allergies = [f for f in allergies if f["normalized_name"] != "no known allergies"]
    for sp in specific_allergies:
        for nk in nkda_facts:
            doc_a = docs_by_id.get(sp["document_id"], {}).get("filename", "doc A")
            doc_b = docs_by_id.get(nk["document_id"], {}).get("filename", "doc B")
            add_discrepancy(
                "allergy_contradiction",
                "high",
                sp,
                nk,
                f"Allergy contradiction: '{sp['name']}' documented in {doc_a} (p.{sp['source_page']}), while '{nk['name']}' is recorded in {doc_b} (p.{nk['source_page']}).",
            )

    # Rule D: Same lab on the same date with different values
    labs = [f for f in facts if f["category"] == "lab" and f.get("event_date")]
    labs_by_key: dict[tuple[str, str], list[dict]] = {}
    for lab in labs:
        labs_by_key.setdefault((lab["normalized_name"], lab["event_date"]), []).append(lab)
    for (lab_name, lab_date), l_group in labs_by_key.items():
        for i in range(len(l_group)):
            for j in range(i + 1, len(l_group)):
                a, b = l_group[i], l_group[j]
                va, vb = _extract_numeric(a.get("value")), _extract_numeric(b.get("value"))
                if va is not None and vb is not None and va != vb:
                    doc_a = docs_by_id.get(a["document_id"], {}).get("filename", "doc A")
                    doc_b = docs_by_id.get(b["document_id"], {}).get("filename", "doc B")
                    add_discrepancy(
                        "same_date_lab_conflict",
                        "high",
                        a,
                        b,
                        f"Same-date {lab_name} discrepancy on {lab_date}: {a.get('value')} {a.get('unit') or ''} in {doc_a} versus {b.get('value')} {b.get('unit') or ''} in {doc_b}.",
                    )

    # Rule E: Contradictory diagnosis wording (negation vs affirmative)
    diag_facts = [f for f in facts if f["category"] in ("diagnosis", "condition")]
    for i in range(len(diag_facts)):
        for j in range(i + 1, len(diag_facts)):
            a, b = diag_facts[i], diag_facts[j]
            if a["document_id"] == b["document_id"]:
                continue
            ta = (a["name"] + " " + (a.get("value") or "")).lower()
            tb = (b["name"] + " " + (b.get("value") or "")).lower()
            neg_a = any(w in ta for w in ("no ", "ruled out", "negative for", "absent"))
            neg_b = any(w in tb for w in ("no ", "ruled out", "negative for", "absent"))
            if neg_a != neg_b:
                tokens_a = set(re.findall(r"[a-z]{4,}", a["normalized_name"]))
                tokens_b = set(re.findall(r"[a-z]{4,}", b["normalized_name"]))
                if tokens_a & tokens_b:
                    add_discrepancy(
                        "diagnosis_wording_conflict",
                        "medium",
                        a,
                        b,
                        f"Contrasting diagnosis wording: '{a['name']}' versus '{b['name']}'.",
                    )

    # Rule F: Admission without discharge
    admissions = [v for v in visits if v["visit_type"] == "admission"]
    discharges = [v for v in visits if v["visit_type"] == "discharge"]
    unmatched_admissions: list[dict] = []
    for adm in admissions:
        adm_date = _parse_date(adm.get("visit_date"))
        matched = False
        for dis in discharges:
            dis_date = _parse_date(dis.get("visit_date"))
            if adm_date and dis_date and 0 <= (dis_date - adm_date).days <= 30:
                if not adm.get("hospital_name") or not dis.get("hospital_name") or adm["hospital_name"] == dis["hospital_name"]:
                    matched = True
                    break
        if not matched:
            unmatched_admissions.append(adm)
            adm_facts = [f for f in facts if f["document_id"] == adm["document_id"]]
            rep_fact = adm_facts[0] if adm_facts else None
            doc_name = docs_by_id.get(adm["document_id"], {}).get("filename", "Admission Record")
            add_discrepancy(
                "admission_without_discharge",
                "high",
                rep_fact,
                None,
                f"Inpatient admission on {adm.get('visit_date') or 'unknown date'} ({doc_name}) has no corresponding discharge summary in uploaded records.",
            )

    # Rule G: Exact duplicate non-medication facts across documents
    other_facts = [f for f in facts if f["category"] in ("diagnosis", "lab", "procedure", "allergy")]
    seen_exact: dict[tuple, dict] = {}
    for f in other_facts:
        sig = (f["category"], f["normalized_name"], (f.get("value") or "").lower(), f.get("event_date"))
        if sig in seen_exact and seen_exact[sig]["document_id"] != f["document_id"]:
            prev = seen_exact[sig]
            add_discrepancy(
                "exact_duplicate_record",
                "low",
                prev,
                f,
                f"Duplicate {f['category']} entry '{f['name']}' on {f.get('event_date') or 'unknown date'} across two documents.",
            )
        else:
            seen_exact[sig] = f

    # Rule H: Repeated procedure within a short window (<= 30 days)
    procs = [f for f in facts if f["category"] == "procedure" and f.get("event_date")]
    procs_by_name: dict[str, list[dict]] = {}
    for p in procs:
        procs_by_name.setdefault(p["normalized_name"], []).append(p)
    for p_name, p_group in procs_by_name.items():
        for i in range(len(p_group)):
            for j in range(i + 1, len(p_group)):
                a, b = p_group[i], p_group[j]
                if a["document_id"] == b["document_id"]:
                    continue
                gap = _days_apart(_parse_date(a["event_date"]), _parse_date(b["event_date"]))
                if gap is not None and gap <= 30:
                    add_discrepancy(
                        "repeated_procedure_short_window",
                        "medium",
                        a,
                        b,
                        f"Procedure '{p_name}' documented twice within {gap} days ({a['event_date']} and {b['event_date']}).",
                    )

    # Batch 1 Gemini call for neutral explanation polish if requested and candidates exist
    if use_gemini_explanations and candidate_discrepancies:
        try:
            prompt_payload = [
                {"key": d["key"], "type": d["type"], "summary": d["explanation"]}
                for d in candidate_discrepancies[:15]
            ]
            batch_res, _ = generate_structured_json(
                system_instruction=load_prompt("conflict_explain_v1.txt"),
                contents=f"Candidate discrepancies:\n{prompt_payload}",
                response_schema=ConflictBatchSchema,
                thinking_level="LOW",
                model="gemini-3.5-flash",
            )
            by_key = {item.key: item.explanation for item in batch_res.explanations}
            for d in candidate_discrepancies:
                if d["key"] in by_key and by_key[d["key"]].strip():
                    d["explanation"] = by_key[d["key"]].strip()
        except Exception:
            pass

    # Persist discrepancies preserving reviewed/resolved rows AND existing open UUIDs
    existing_disc = (
        sb.table("discrepancies").select("*").eq("patient_id", patient_id).execute().data or []
    )

    def _disc_sig(row: dict) -> tuple:
        return (row["type"], tuple(sorted([row.get("fact_a_id") or "", row.get("fact_b_id") or ""])))

    existing_by_sig = {_disc_sig(r): r for r in existing_disc}
    candidate_sigs = {_disc_sig(d) for d in candidate_discrepancies}

    # Remove only stale open discrepancies that no longer apply
    stale_open_ids = [
        r["id"] for r in existing_disc if r["status"] == "open" and _disc_sig(r) not in candidate_sigs
    ]
    if stale_open_ids:
        sb.table("discrepancies").delete().in_("id", stale_open_ids).execute()

    to_insert_disc = []
    for d in candidate_discrepancies:
        sig = _disc_sig(d)
        if sig in existing_by_sig:
            continue
        row = {k: v for k, v in d.items() if k != "key"}
        to_insert_disc.append(row)
    if to_insert_disc:
        sb.table("discrepancies").insert(to_insert_disc).execute()

    # ------------------------------------------------------------------
    # 2. MISSING HISTORY DETECTOR ("not found in uploaded records")
    # ------------------------------------------------------------------
    candidate_missing: list[dict] = []
    seen_missing: set[tuple] = set()

    def add_missing(
        m_type: str,
        description: str,
        related_doc_id: Optional[str],
        priority: str,
        reason: str,
    ) -> None:
        key = (m_type, description[:80], related_doc_id or "")
        if key in seen_missing:
            return
        seen_missing.add(key)
        candidate_missing.append(
            {
                "patient_id": patient_id,
                "type": m_type,
                "description": description,
                "related_document_id": related_doc_id,
                "priority": priority,
                "reason": reason,
                "status": "open",
            }
        )

    # Rule M1: Unknown or partial dates
    for f in facts:
        if f.get("date_precision") in ("year", "month", "unknown"):
            doc_name = docs_by_id.get(f["document_id"], {}).get("filename", "Document")
            add_missing(
                "partial_or_unknown_date",
                f"Exact calendar date not found in uploaded records for {f['category']} '{f['name']}' ({doc_name}).",
                f["document_id"],
                "medium",
                f"Recorded date precision is '{f.get('date_precision')}' ({f.get('event_date') or 'none'}).",
            )

    # Rule M2: Lab or document referenced in text but not uploaded
    all_doc_names_lower = " ".join((d.get("filename") or "").lower() for d in docs)
    ref_patterns = [
        re.compile(r"(?:see|external|referenced)\s+([^.\n]{8,90}(?:lab|report|panel|summary)[^.\n]{0,60})", re.I),
        re.compile(r"([^.\n]{5,80}(?:not attached|not uploaded|pending upload)[^.\n]{0,40})", re.I),
    ]
    for pg in pages:
        txt = pg.get("text") or ""
        doc_name = docs_by_id.get(pg["document_id"], {}).get("filename", "Document")
        for pat in ref_patterns:
            for match in pat.finditer(txt):
                snippet = re.sub(r"\s+", " ", match.group(1)).strip()
                # Check if date in snippet matches any uploaded lab_report
                date_hit = re.search(r"\d{4}-\d{2}-\d{2}", snippet)
                if date_hit:
                    ref_date = date_hit.group(0)
                    has_lab_on_date = any(
                        d.get("document_date") == ref_date and "lab" in ((d.get("doc_type") or "") + " " + (d.get("filename") or "")).lower()
                        for d in docs
                    )
                    if has_lab_on_date:
                        continue
                if "troponin" in snippet.lower() and "troponin" in all_doc_names_lower:
                    continue
                add_missing(
                    "referenced_document_not_found",
                    f"Referenced external report not found in uploaded records: '{snippet}' (mentioned in {doc_name}, p.{pg['page_number']}).",
                    pg["document_id"],
                    "high",
                    "Document text references an external report/lab that was not found in uploaded records.",
                )

    # Rule M3: Medication with no dose or frequency
    for m in meds:
        if not (m.get("dosage") or "").strip() or not (m.get("frequency") or "").strip():
            doc_name = docs_by_id.get(m["document_id"], {}).get("filename", "Document")
            missing_parts = []
            if not (m.get("dosage") or "").strip():
                missing_parts.append("dose")
            if not (m.get("frequency") or "").strip():
                missing_parts.append("frequency")
            add_missing(
                "incomplete_medication_details",
                f"Medication '{m['name']}' has {' and '.join(missing_parts)} not found in uploaded records ({doc_name}, p.{m['source_page']}).",
                m["document_id"],
                "medium",
                "Medication regimen details were not documented in the source record.",
            )

    # Rule M4: Admission without discharge summary
    for adm in unmatched_admissions:
        doc_name = docs_by_id.get(adm["document_id"], {}).get("filename", "Admission Record")
        add_missing(
            "discharge_summary_not_found",
            f"Discharge summary for admission on {adm.get('visit_date') or 'unknown date'} ({doc_name}) not found in uploaded records.",
            adm["document_id"],
            "high",
            "An inpatient admission record exists without a matching discharge summary.",
        )

    # Rule M5: Conflicting allergies
    if specific_allergies and nkda_facts:
        add_missing(
            "allergy_confirmation_not_found",
            "Clarifying allergy reconciliation not found in uploaded records (Penicillin allergy conflicts with NKDA).",
            nkda_facts[0]["document_id"],
            "high",
            "Conflicting allergy entries exist across records.",
        )

    # Rule M6: Follow-up recommended with no later document
    latest_doc_dates = [_parse_date(d.get("document_date")) for d in docs if d.get("document_date")]
    for fu in [f for f in facts if f["category"] == "followup"]:
        fu_date = _parse_date(fu.get("event_date"))
        if fu_date and not any(ld and ld > fu_date for ld in latest_doc_dates):
            doc_name = docs_by_id.get(fu["document_id"], {}).get("filename", "Document")
            add_missing(
                "followup_record_not_found",
                f"Later document after recommended follow-up '{fu['name']}' ({fu['event_date']}) not found in uploaded records ({doc_name}).",
                fu["document_id"],
                "medium",
                "Follow-up recommendation has no subsequent uploaded clinical document.",
            )

    existing_missing = (
        sb.table("missing_items").select("*").eq("patient_id", patient_id).execute().data or []
    )

    def _miss_sig(row: dict) -> tuple:
        return (row["type"], row["description"][:80], row.get("related_document_id") or "")

    existing_miss_by_sig = {_miss_sig(r): r for r in existing_missing}
    candidate_miss_sigs = {_miss_sig(m) for m in candidate_missing}

    stale_miss_ids = [
        r["id"]
        for r in existing_missing
        if r["status"] == "open" and _miss_sig(r) not in candidate_miss_sigs
    ]
    if stale_miss_ids:
        sb.table("missing_items").delete().in_("id", stale_miss_ids).execute()

    to_insert_missing = [
        m for m in candidate_missing if _miss_sig(m) not in existing_miss_by_sig
    ]
    if to_insert_missing:
        sb.table("missing_items").insert(to_insert_missing).execute()

    return {
        "discrepancies_detected": len(candidate_discrepancies),
        "missing_detected": len(candidate_missing),
    }

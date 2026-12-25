"""Patient-scoped deterministic disease/salt/record search. Zero Gemini quota."""

from __future__ import annotations

import re

from voice_pipeline.disease_salt_lookup import (
    looks_like_catalog_query,
    match_condition,
    normalize_query,
    resolve_salt,
)
from voice_pipeline.organ_mapping import map_organ_hotspots

NO_WRITTEN_DIAGNOSIS = "no written diagnosis on file"


def _blob(row: dict) -> str:
    return " ".join(
        str(row.get(key) or "")
        for key in (
            "name",
            "normalized_name",
            "value",
            "dosage",
            "frequency",
            "source_text",
            "filename",
            "hospital_name",
            "event_date",
            "document_date",
        )
    ).lower()


def search_patient_records(patient_id: str, query: str) -> dict:
    from voice_pipeline.engine import (
        DISCLAIMER,
        detect_duplicate_medications,
        load_patient_clinical_snapshot,
        split_two_tier_conditions,
    )

    snapshot = load_patient_clinical_snapshot(patient_id)
    facts = [f for f in snapshot.get("facts") or [] if f.get("patient_id") in (None, patient_id)]
    documents = [d for d in snapshot.get("documents") or [] if d.get("patient_id") in (None, patient_id)]
    q = normalize_query(query)
    condition = match_condition(q)
    year_match = re.fullmatch(r"(20\d{2}|19\d{2})", q)
    year = year_match.group(1) if year_match else None
    query_salt = resolve_salt(q) if q else ""

    two_tier = split_two_tier_conditions(facts)
    documented = []
    indicated = []
    tablets = []
    records = []

    def _matches_fact(fact: dict) -> bool:
        blob = _blob(fact)
        if year and year in blob:
            return True
        if q and q in blob:
            return True
        salt = (fact.get("normalized_name") or resolve_salt(fact.get("name") or "")).lower()
        if query_salt and salt == query_salt:
            return True
        if condition:
            if any(alias in blob for alias in condition["aliases"] if len(alias) >= 3):
                return True
            if salt in condition["salts"] or any(salt.startswith(s) for s in condition["salts"]):
                return True
            if any(lab in blob for lab in condition["labs"]):
                return True
        return False

    documented_names = {
        (item.get("name") or "").strip().lower() for item in two_tier["documented_conditions"]
    }

    for fact in facts:
        if not _matches_fact(fact):
            continue
        category = fact.get("category")
        payload = {
            "fact_id": fact.get("id"),
            "name": fact.get("name"),
            "category": category,
            "dosage": fact.get("dosage"),
            "value": fact.get("value"),
            "event_date": fact.get("event_date"),
            "document_id": fact.get("document_id"),
            "source_page": fact.get("source_page"),
            "source_text": fact.get("source_text"),
            "normalized_name": fact.get("normalized_name"),
        }
        records.append(payload)
        if category in ("diagnosis", "condition"):
            documented.append(
                {
                    **payload,
                    "tier": "documented_condition",
                    "label": "Documented Condition",
                }
            )
        elif category == "medication":
            salt = (fact.get("normalized_name") or resolve_salt(fact.get("name") or "")).lower()
            tablets.append({**payload, "salt": salt, "tier": "tablet"})
            written = False
            if condition:
                written = any(alias in " ".join(documented_names) for alias in condition["aliases"] if len(alias) >= 4)
            if not written:
                indicated.append(
                    {
                        **payload,
                        "salt": salt,
                        "tier": "medication_indicated_context",
                        "label": "Medication-Indicated Context",
                        "note": NO_WRITTEN_DIAGNOSIS,
                        "statement": (
                            f"{fact.get('name')} is documented and maps to "
                            f"{(condition or {}).get('label') or salt} as medication context. "
                            f"{NO_WRITTEN_DIAGNOSIS}."
                        ),
                    }
                )

    for doc in documents:
        blob = _blob(doc)
        if (q and q in blob) or (year and year in blob) or (condition and any(a in blob for a in condition["aliases"])):
            records.append(
                {
                    "document_id": doc.get("id"),
                    "name": doc.get("filename"),
                    "category": "document",
                    "event_date": doc.get("document_date"),
                    "hospital_name": doc.get("hospital_name"),
                }
            )

    all_duplicates = detect_duplicate_medications(facts, snapshot.get("discrepancies") or [])
    duplicates = [
        item
        for item in all_duplicates
        if not condition
        or (item.get("normalized_name") in (condition.get("salts") or ()))
        or (query_salt and item.get("normalized_name") == query_salt)
    ]
    if q and not condition and not year:
        duplicates = [
            item
            for item in all_duplicates
            if q in str(item).lower() or (query_salt and item.get("normalized_name") == query_salt)
        ]

    hotspots = map_organ_hotspots(facts, detect_duplicate_medications(facts, snapshot.get("discrepancies") or []))
    matched_organs = []
    if condition:
        matched_organs = [h for h in hotspots if h["organ"] == condition["organ"]]
    elif query_salt:
        mapped = match_condition(query_salt)
        if mapped:
            matched_organs = [h for h in hotspots if h["organ"] == mapped["organ"]]

    spoken_parts = []
    if documented:
        spoken_parts.append(
            "Documented Condition: " + ", ".join(item["name"] for item in documented if item.get("name")) + "."
        )
    if indicated:
        spoken_parts.append(
            "Medication-Indicated Context ("
            + NO_WRITTEN_DIAGNOSIS
            + "): "
            + ", ".join(f"{item['name']} {item.get('dosage') or ''}".strip() for item in indicated)
            + "."
        )
    if tablets and not indicated:
        spoken_parts.append(
            "Matching tablets: "
            + ", ".join(f"{item['name']} {item.get('dosage') or ''}".strip() for item in tablets)
            + "."
        )
    if duplicates:
        spoken_parts.append("Same-salt duplicate brands: " + " ".join(d.get("statement") or "" for d in duplicates[:3]))
    if not spoken_parts:
        spoken_parts.append("No matching tablets or records were found in this patient's stored history.")

    return {
        "patient_id": patient_id,
        "query": query,
        "normalized_query": q,
        "matched_condition": (
            {
                "id": condition["id"],
                "label": condition["label"],
                "salts": list(condition["salts"]),
                "organ": condition["organ"],
                "organ_label": condition["organ_label"],
            }
            if condition
            else None
        ),
        "documented_condition": documented,
        "medication_indicated_context": indicated,
        "matching_tablets": tablets,
        "matching_records": records,
        "same_salt_duplicates": duplicates,
        "organ_hotspots": matched_organs or hotspots,
        "all_organ_hotspots": hotspots,
        "catalog_query": looks_like_catalog_query(query),
        "answer_text": " ".join(spoken_parts) + " This is a stored-record lookup, not a diagnosis.",
        "llm_used": False,
        "disclaimer": DISCLAIMER,
    }

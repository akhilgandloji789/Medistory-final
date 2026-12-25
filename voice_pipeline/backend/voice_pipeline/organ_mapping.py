"""Deterministic organ hotspot mapping from stored facts. Zero Gemini usage."""

from __future__ import annotations

from voice_pipeline.disease_salt_lookup import (
    CONDITION_CATALOG,
    condition_for_salt,
    match_condition,
    resolve_salt,
)
from voice_pipeline.normalizer import normalize_fact_name

ORGANS = (
    {"id": "thyroid", "label": "Neck/Thyroid"},
    {"id": "heart", "label": "Heart/Circulatory"},
    {"id": "pancreas", "label": "Pancreas/Metabolic"},
    {"id": "kidneys", "label": "Kidneys"},
    {"id": "lungs", "label": "Lungs"},
)

TIER_RANK = {"none": 0, "indicated": 1, "documented": 2, "conflict": 3}


def _fact_blob(fact: dict) -> str:
    return " ".join(
        str(fact.get(key) or "")
        for key in ("name", "normalized_name", "value", "dosage", "source_text", "category")
    ).lower()


def organs_for_fact(fact: dict) -> list[str]:
    blob = _fact_blob(fact)
    hits: list[str] = []
    category = fact.get("category")
    if category == "medication":
        salt = (fact.get("normalized_name") or resolve_salt(fact.get("name") or "")).strip().lower()
        condition = condition_for_salt(salt)
        if condition:
            hits.append(condition["organ"])
    matched = match_condition(blob)
    if matched and matched["organ"] not in hits:
        hits.append(matched["organ"])
    for entry in CONDITION_CATALOG:
        if any(alias in blob for alias in entry["aliases"] if len(alias) >= 3):
            if entry["organ"] not in hits:
                hits.append(entry["organ"])
        if any(lab in blob for lab in entry["labs"] if len(lab) >= 3):
            if entry["organ"] not in hits:
                hits.append(entry["organ"])
    return hits


def map_organ_hotspots(facts: list[dict], duplicate_medications: list[dict] | None = None) -> list[dict]:
    """Return one hotspot row per organ with documented / indicated / conflict tiers."""
    documented_organs: dict[str, list[str]] = {organ["id"]: [] for organ in ORGANS}
    indicated_organs: dict[str, list[str]] = {organ["id"]: [] for organ in ORGANS}
    conflict_organs: set[str] = set()

    documented_names = " ".join(
        (fact.get("name") or "").lower()
        for fact in facts
        if fact.get("category") in ("diagnosis", "condition")
    )

    for fact in facts:
        organs = organs_for_fact(fact)
        fact_id = str(fact.get("id") or "")
        if fact.get("category") in ("diagnosis", "condition"):
            for organ_id in organs:
                documented_organs.setdefault(organ_id, []).append(fact_id)
        elif fact.get("category") == "medication":
            salt = (fact.get("normalized_name") or resolve_salt(fact.get("name") or "")).strip().lower()
            condition = condition_for_salt(salt)
            written = False
            if condition:
                written = any(alias in documented_names for alias in condition["aliases"] if len(alias) >= 4)
            for organ_id in organs:
                if written:
                    documented_organs.setdefault(organ_id, []).append(fact_id)
                else:
                    indicated_organs.setdefault(organ_id, []).append(fact_id)
        elif fact.get("category") == "lab":
            for organ_id in organs:
                indicated_organs.setdefault(organ_id, []).append(fact_id)

    salt_by_fact = {}
    for fact in facts:
        if fact.get("category") == "medication":
            salt_by_fact[str(fact.get("id"))] = (
                fact.get("normalized_name") or normalize_fact_name("medication", fact.get("name") or "")
            ).strip().lower()

    for conflict in duplicate_medications or []:
        salt = (conflict.get("normalized_name") or "").strip().lower()
        condition = condition_for_salt(salt)
        if condition:
            conflict_organs.add(condition["organ"])
        for fid in conflict.get("fact_ids") or []:
            mapped = condition_for_salt(salt_by_fact.get(str(fid), ""))
            if mapped:
                conflict_organs.add(mapped["organ"])

    hotspots = []
    for organ in ORGANS:
        organ_id = organ["id"]
        documented_ids = [fid for fid in documented_organs.get(organ_id, []) if fid]
        indicated_ids = [fid for fid in indicated_organs.get(organ_id, []) if fid]
        if organ_id in conflict_organs:
            tier = "conflict"
            ring = "pulsing_crimson"
        elif documented_ids:
            tier = "documented"
            ring = "solid_cobalt"
        elif indicated_ids:
            tier = "indicated"
            ring = "dashed_amber"
        else:
            tier = "none"
            ring = "idle"
        hotspots.append(
            {
                "organ": organ_id,
                "label": organ["label"],
                "tier": tier,
                "ring": ring,
                "documented_fact_ids": documented_ids,
                "indicated_fact_ids": indicated_ids,
                "fact_ids": list(dict.fromkeys(documented_ids + indicated_ids)),
            }
        )
    return hotspots

#!/usr/bin/env python3
"""
Deterministic, patient-scoped clinical facts for the Medistory Voice Assistant.

Facts are computed in Python from stored prescription rows BEFORE any LLM call.
Every function requires an explicit patient_id and never searches by patient name.
"""
from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

from rapidfuzz import fuzz

# Common Indian brand -> salt map used when FormularyMatcher / 253k index is unavailable.
SALT_FALLBACK: Dict[str, str] = {
    "thyronorm": "levothyroxine",
    "eltroxin": "levothyroxine",
    "thyrox": "levothyroxine",
    "thyroxin": "levothyroxine",
    "telma": "telmisartan",
    "telmikind": "telmisartan",
    "telsartan": "telmisartan",
    "telvas": "telmisartan",
    "glycomet": "metformin",
    "gluformin": "metformin",
    "glyciphage": "metformin",
    "glimy": "glimepiride",
    "amaryl": "glimepiride",
    "zoryl": "glimepiride",
    "glycomet gp": "glimepiride + metformin",
    "glycomet gp1": "glimepiride + metformin",
    "glycomet gp2": "glimepiride + metformin",
    "dolo": "paracetamol",
    "crocin": "paracetamol",
    "calpol": "paracetamol",
    "ecosprin": "aspirin",
    "atorva": "atorvastatin",
    "storvas": "atorvastatin",
    "pan": "pantoprazole",
    "pantocid": "pantoprazole",
    "pan dsr": "pantoprazole + domperidone",
    "azithral": "azithromycin",
    "augmentin": "amoxycillin + clavulanic acid",
    "montair": "montelukast",
    "montair lc": "montelukast + levocetirizine",
    "montair fx": "montelukast + fexofenadine",
    "amlodac": "amlodipine",
    "stamlo": "amlodipine",
    "amlokind": "amlodipine",
    "ecosprin av": "aspirin + atorvastatin",
}

# Therapy context only — never a diagnosis.
SALT_THERAPY_CONTEXT: Dict[str, str] = {
    "levothyroxine": "thyroid hormone therapy",
    "thyroxine": "thyroid hormone therapy",
    "telmisartan": "antihypertensive therapy",
    "amlodipine": "antihypertensive therapy",
    "metformin": "glucose-lowering therapy",
    "glimepiride": "glucose-lowering therapy",
    "glimepiride + metformin": "glucose-lowering therapy",
    "insulin glargine": "insulin therapy",
    "atorvastatin": "lipid-lowering therapy",
    "aspirin": "antiplatelet therapy",
    "pantoprazole": "acid-suppression therapy",
}

DOCUMENTED_ALIASES: Dict[str, Tuple[str, ...]] = {
    "hypothyroidism": ("hypothyroid", "hypothyroidism", "underactive thyroid"),
    "hypertension": ("hypertension", "htn", "high blood pressure"),
    "type 2 diabetes": ("type 2 diabetes", "t2dm", "diabetes mellitus", "diabetes"),
    "dyslipidemia": ("dyslipidemia", "dyslipidaemia", "hyperlipidemia"),
}

_SALT_STRIP_RE = re.compile(r"\([^)]*\)")
_NON_ALNUM_RE = re.compile(r"[^a-z0-9+ ]+")
_WS_RE = re.compile(r"\s+")
_STRENGTH_RE = re.compile(
    r"(\d+(?:\.\d+)?)\s*(mcg|µg|ug|mg|g|gm|ml|iu|units?)?",
    re.IGNORECASE,
)


def _norm_text(value: Optional[str]) -> str:
    return _WS_RE.sub(" ", str(value or "").strip().lower())


def brand_stem(name: Optional[str]) -> str:
    tokens = re.findall(r"[a-z0-9]+", _norm_text(name))
    kept = [t for t in tokens if not re.fullmatch(r"\d+(?:\.\d+)?(?:mg|mcg|g|ml|iu)?", t)]
    return " ".join(kept[:3]).strip()


def normalize_salt(salt: Optional[str]) -> str:
    if not salt:
        return ""
    s = _SALT_STRIP_RE.sub(" ", str(salt).lower())
    s = s.replace("&", "+")
    s = _NON_ALNUM_RE.sub(" ", s)
    parts = [_WS_RE.sub(" ", p).strip() for p in s.split("+")]
    parts = [p for p in parts if p]
    return " + ".join(parts)


def parse_active_transcript(raw: Any) -> Dict[str, Any]:
    """Accept legacy list-of-meds JSON or the structured demo/object form."""
    data = json.loads(raw) if isinstance(raw, str) else raw
    if isinstance(data, list):
        return {
            "prescription_date": None,
            "documented_conditions": [],
            "clinic": None,
            "patient_label": None,
            "medications": data,
        }
    if isinstance(data, dict):
        meds = data.get("medications")
        if not isinstance(meds, list):
            meds = data.get("active_transcript") if isinstance(data.get("active_transcript"), list) else []
        return {
            "prescription_date": data.get("prescription_date") or data.get("visit_date"),
            "documented_conditions": list(data.get("documented_conditions") or []),
            "clinic": data.get("clinic"),
            "patient_label": data.get("patient_label"),
            "medications": meds or [],
        }
    return {
        "prescription_date": None,
        "documented_conditions": [],
        "clinic": None,
        "patient_label": None,
        "medications": [],
    }


def _parse_date(value: Optional[str], fallback: Optional[str] = None) -> str:
    for candidate in (value, fallback):
        if not candidate:
            continue
        text = str(candidate)[:10]
        try:
            datetime.strptime(text, "%Y-%m-%d")
            return text
        except ValueError:
            try:
                return datetime.fromisoformat(str(candidate).replace("Z", "+00:00")).date().isoformat()
            except ValueError:
                continue
    return "unknown-date"


def resolve_salt(
    drug_name: Optional[str],
    generic_salt: Optional[str] = None,
    matcher: Any = None,
) -> Dict[str, Any]:
    """Resolve salt via FormularyMatcher when available, else stored salt, else brand fallback."""
    stored = normalize_salt(generic_salt)
    if matcher is not None and drug_name:
        try:
            hit = matcher.match(str(drug_name))
            matched_salt = normalize_salt(hit.get("generic_salt"))
            if matched_salt:
                return {
                    "salt": matched_salt,
                    "source": "formulary_matcher",
                    "canonical_brand": hit.get("canonical_brand") or drug_name,
                }
        except Exception:
            pass
    if stored:
        return {"salt": stored, "source": "transcript", "canonical_brand": drug_name}
    stem = brand_stem(drug_name)
    if stem in SALT_FALLBACK:
        return {"salt": SALT_FALLBACK[stem], "source": "salt_fallback", "canonical_brand": drug_name}
    first = stem.split()[0] if stem else ""
    if first in SALT_FALLBACK:
        return {"salt": SALT_FALLBACK[first], "source": "salt_fallback", "canonical_brand": drug_name}
    return {"salt": "", "source": "unmapped", "canonical_brand": drug_name}


def _med_strength(med: Dict[str, Any]) -> Optional[str]:
    strength = med.get("strength")
    if strength is None or str(strength).strip() == "":
        return None
    return str(strength).strip()


def _strength_key(strength: Optional[str]) -> str:
    if not strength:
        return ""
    m = _STRENGTH_RE.search(str(strength).lower().replace("µg", "mcg"))
    if not m:
        return _norm_text(strength)
    unit = (m.group(2) or "").lower().replace("µg", "mcg").replace("ug", "mcg")
    return f"{m.group(1)}{unit}"


def build_patient_records(rows: Sequence[Dict[str, Any]], patient_id: str) -> List[Dict[str, Any]]:
    """Normalize DB rows and drop anything that is not strictly this patient_id."""
    pid = str(patient_id)
    records: List[Dict[str, Any]] = []
    for row in rows:
        if str(row.get("patient_id") or "") != pid:
            continue
        parsed = parse_active_transcript(row.get("active_transcript_json"))
        date = _parse_date(parsed.get("prescription_date"), row.get("created_at"))
        records.append({
            "transcript_id": row["id"],
            "patient_id": pid,
            "status": row.get("status"),
            "created_at": row.get("created_at"),
            "updated_at": row.get("updated_at"),
            "prescription_date": date,
            "documented_conditions": [c for c in parsed.get("documented_conditions") or [] if str(c).strip()],
            "clinic": parsed.get("clinic"),
            "patient_label": parsed.get("patient_label"),
            "medications": parsed.get("medications") or [],
        })
    records.sort(key=lambda r: (r["prescription_date"], r.get("created_at") or "", r["transcript_id"]))
    return records


def medication_timeline(records: Sequence[Dict[str, Any]], matcher: Any = None) -> List[Dict[str, Any]]:
    events: List[Dict[str, Any]] = []
    for rec in records:
        for idx, med in enumerate(rec["medications"]):
            salt_info = resolve_salt(med.get("drug_name"), med.get("generic_salt"), matcher)
            events.append({
                "transcript_id": rec["transcript_id"],
                "prescription_date": rec["prescription_date"],
                "status": rec["status"],
                "med_index": med.get("med_index", idx),
                "drug_name": med.get("drug_name"),
                "brand_stem": brand_stem(med.get("drug_name")),
                "generic_salt": salt_info["salt"] or med.get("generic_salt"),
                "salt_source": salt_info["source"],
                "strength": _med_strength(med),
                "frequency": med.get("frequency"),
                "duration": med.get("duration"),
                "needs_verification": bool(med.get("needs_verification")),
                "verification_reason": med.get("verification_reason"),
                "doctor_verified": bool(med.get("doctor_verified")),
            })
    return events


def dose_brand_changes(timeline: Sequence[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Exact dose/brand changes for the same salt or same brand across dates."""
    changes: List[Dict[str, Any]] = []
    by_brand: Dict[str, List[Dict[str, Any]]] = {}
    by_salt: Dict[str, List[Dict[str, Any]]] = {}
    for event in timeline:
        if event.get("brand_stem"):
            by_brand.setdefault(event["brand_stem"], []).append(event)
        salt = normalize_salt(event.get("generic_salt"))
        if salt:
            by_salt.setdefault(salt, []).append(event)

    seen = set()
    for stem, events in by_brand.items():
        prev = None
        for event in events:
            if prev is None:
                prev = event
                continue
            prev_key = (_strength_key(prev.get("strength")), _norm_text(prev.get("frequency")))
            cur_key = (_strength_key(event.get("strength")), _norm_text(event.get("frequency")))
            if prev_key != cur_key and (prev.get("strength") or event.get("strength")):
                key = (stem, prev["transcript_id"], event["transcript_id"], "dose")
                if key not in seen:
                    seen.add(key)
                    changes.append({
                        "kind": "dose_change",
                        "brand": event.get("drug_name") or stem,
                        "salt": event.get("generic_salt") or prev.get("generic_salt"),
                        "from_strength": prev.get("strength"),
                        "to_strength": event.get("strength"),
                        "from_frequency": prev.get("frequency"),
                        "to_frequency": event.get("frequency"),
                        "from_date": prev["prescription_date"],
                        "to_date": event["prescription_date"],
                        "citation_ids": [prev["transcript_id"], event["transcript_id"]],
                    })
            prev = event

    for salt, events in by_salt.items():
        prev = None
        for event in events:
            if prev is None:
                prev = event
                continue
            later_date = (event.get("prescription_date") or "") > (prev.get("prescription_date") or "")
            if (
                later_date
                and prev.get("brand_stem")
                and event.get("brand_stem")
                and prev["brand_stem"] != event["brand_stem"]
            ):
                key = (salt, prev["transcript_id"], event["transcript_id"], "brand")
                if key not in seen:
                    seen.add(key)
                    changes.append({
                        "kind": "brand_change",
                        "salt": salt,
                        "from_brand": prev.get("drug_name"),
                        "to_brand": event.get("drug_name"),
                        "from_strength": prev.get("strength"),
                        "to_strength": event.get("strength"),
                        "from_date": prev["prescription_date"],
                        "to_date": event["prescription_date"],
                        "citation_ids": [prev["transcript_id"], event["transcript_id"]],
                    })
            prev = event
    changes.sort(key=lambda c: (c.get("to_date") or "", c.get("kind") or ""))
    return changes


def current_regimen(timeline: Sequence[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Latest occurrence of each brand, plus later add-on visits, as the active list."""
    latest_by_brand: Dict[str, Dict[str, Any]] = {}
    for event in timeline:
        stem = event.get("brand_stem") or _norm_text(event.get("drug_name"))
        if not stem:
            continue
        latest_by_brand[stem] = event
    regimen = list(latest_by_brand.values())
    regimen.sort(key=lambda e: (e.get("prescription_date") or "", e.get("drug_name") or ""))
    return regimen


def same_salt_duplicate_radar(
    records: Sequence[Dict[str, Any]],
    matcher: Any = None,
) -> List[Dict[str, Any]]:
    """Detect two active brands that share an active salt for this patient only."""
    timeline = medication_timeline(records, matcher)
    active = current_regimen(timeline)
    by_salt: Dict[str, List[Dict[str, Any]]] = {}
    for event in active:
        salt = normalize_salt(event.get("generic_salt"))
        if not salt:
            continue
        by_salt.setdefault(salt, []).append(event)

    alerts: List[Dict[str, Any]] = []
    for salt, events in by_salt.items():
        brands = []
        seen_stems = set()
        for event in events:
            stem = event.get("brand_stem")
            if stem and stem not in seen_stems:
                seen_stems.add(stem)
                brands.append(event)
        if len(brands) < 2:
            continue
        alerts.append({
            "kind": "same_salt_duplicate_brand",
            "salt": salt,
            "brands": [
                {
                    "drug_name": b.get("drug_name"),
                    "strength": b.get("strength"),
                    "prescription_date": b.get("prescription_date"),
                    "transcript_id": b.get("transcript_id"),
                }
                for b in brands
            ],
            "citation_ids": sorted({b["transcript_id"] for b in brands}),
            "message": (
                f"Same-salt duplicate brand alert: {', '.join(b.get('drug_name') or '?' for b in brands)} "
                f"both contain {salt}."
            ),
        })
    return alerts


def _documented_covers_therapy(documented: Iterable[str], therapy: str) -> bool:
    blob = " ".join(_norm_text(c) for c in documented)
    mapping = {
        "thyroid hormone therapy": DOCUMENTED_ALIASES["hypothyroidism"],
        "antihypertensive therapy": DOCUMENTED_ALIASES["hypertension"],
        "glucose-lowering therapy": DOCUMENTED_ALIASES["type 2 diabetes"],
        "insulin therapy": DOCUMENTED_ALIASES["type 2 diabetes"],
        "lipid-lowering therapy": DOCUMENTED_ALIASES["dyslipidemia"],
    }
    aliases = mapping.get(therapy, ())
    return any(alias in blob for alias in aliases)


def two_tier_conditions(records: Sequence[Dict[str, Any]], matcher: Any = None) -> Dict[str, Any]:
    documented: List[Dict[str, Any]] = []
    seen_docs = set()
    for rec in records:
        for cond in rec.get("documented_conditions") or []:
            key = _norm_text(cond)
            if not key or key in seen_docs:
                continue
            seen_docs.add(key)
            documented.append({
                "condition": str(cond).strip(),
                "source": "written_on_prescription",
                "prescription_date": rec["prescription_date"],
                "citation_ids": [rec["transcript_id"]],
            })

    indicated: List[Dict[str, Any]] = []
    seen_therapy = set()
    documented_labels = [d["condition"] for d in documented]
    timeline = medication_timeline(records, matcher)
    for event in current_regimen(timeline):
        salt = normalize_salt(event.get("generic_salt"))
        therapy = SALT_THERAPY_CONTEXT.get(salt)
        if not therapy:
            first = salt.split(" + ")[0] if salt else ""
            therapy = SALT_THERAPY_CONTEXT.get(first)
        if not therapy or therapy in seen_therapy:
            continue
        if _documented_covers_therapy(documented_labels, therapy):
            continue
        seen_therapy.add(therapy)
        brand = event.get("drug_name") or "this medicine"
        strength = f" {event['strength']}" if event.get("strength") else ""
        indicated.append({
            "context": therapy,
            "statement": (
                f"On {therapy} per prescription dated {event['prescription_date']} "
                f"({brand}{strength}); no written diagnosis on file"
            ),
            "drug_name": event.get("drug_name"),
            "salt": salt,
            "prescription_date": event["prescription_date"],
            "citation_ids": [event["transcript_id"]],
            "unconfirmed_diagnosis": True,
        })
    return {
        "documented_conditions": documented,
        "medication_indicated_context": indicated,
    }


def verification_tray_alerts(records: Sequence[Dict[str, Any]]) -> List[Dict[str, Any]]:
    alerts: List[Dict[str, Any]] = []
    for rec in records:
        flagged_items = []
        for idx, med in enumerate(rec.get("medications") or []):
            if med.get("needs_verification"):
                flagged_items.append({
                    "med_index": med.get("med_index", idx),
                    "drug_name": med.get("drug_name"),
                    "strength": med.get("strength"),
                    "verification_reason": med.get("verification_reason") or "needs_verification",
                })
        if rec.get("status") == "needs_verification" or flagged_items:
            if not flagged_items:
                flagged_items = [{
                    "med_index": None,
                    "drug_name": None,
                    "strength": None,
                    "verification_reason": "needs_verification",
                }]
            names = ", ".join(i["drug_name"] for i in flagged_items if i.get("drug_name")) or "unconfirmed item(s)"
            alerts.append({
                "kind": "needs_verification",
                "transcript_id": rec["transcript_id"],
                "prescription_date": rec["prescription_date"],
                "status": rec.get("status"),
                "items": flagged_items,
                "citation_ids": [rec["transcript_id"]],
                "message": (
                    f"Verification Tray: prescription dated {rec['prescription_date']} "
                    f"has {names} awaiting clinician confirmation."
                ),
            })
    return alerts


def patient_medication_lexicon(records: Sequence[Dict[str, Any]]) -> List[str]:
    names: List[str] = []
    seen = set()
    for rec in records:
        for med in rec.get("medications") or []:
            for candidate in (med.get("drug_name"), med.get("raw_drug_name"), brand_stem(med.get("drug_name"))):
                key = _norm_text(candidate)
                if key and key not in seen:
                    seen.add(key)
                    names.append(str(candidate).strip())
    return names


def correct_stt_drug_names(query_text: str, records: Sequence[Dict[str, Any]]) -> Dict[str, Any]:
    """Correct misheard drug names using ONLY this patient's medication list."""
    lexicon = patient_medication_lexicon(records)
    original = query_text or ""
    if not original.strip() or not lexicon:
        return {"corrected_query": original, "corrections": [], "lexicon": lexicon}

    words = [t for t in re.findall(r"[A-Za-z][A-Za-z0-9\-]*", original)]
    corrections: List[Dict[str, Any]] = []
    corrected = original

    # Prefer multi-word brand matches, then single tokens.
    candidates = sorted({brand_stem(n) or n for n in lexicon} | set(lexicon), key=lambda s: -len(s))
    lowered = original.lower()
    for brand in candidates:
        target = brand_stem(brand) or _norm_text(brand)
        if not target or len(target) < 4:
            continue
        if target in lowered:
            continue
        # Compare against sliding windows of 1-3 words.
        for n in (3, 2, 1):
            for i in range(0, max(0, len(words) - n + 1)):
                window = " ".join(words[i:i + n])
                if len(window) < 4:
                    continue
                score = max(
                    fuzz.ratio(window.lower(), target),
                    fuzz.ratio(window.lower().replace(" ", ""), target.replace(" ", "")),
                )
                if score >= 80 and window.lower() != target:
                    pattern = re.compile(re.escape(window), re.IGNORECASE)
                    if pattern.search(corrected):
                        corrected = pattern.sub(brand.split()[0] if " " not in brand else brand, corrected, count=1)
                        corrections.append({
                            "heard": window,
                            "corrected": brand,
                            "score": round(float(score), 1),
                        })
                        lowered = corrected.lower()
                        break
            if corrections and corrections[-1]["corrected"] == brand:
                break

    return {"corrected_query": corrected, "corrections": corrections, "lexicon": lexicon}


def latest_updated_at(records: Sequence[Dict[str, Any]]) -> str:
    stamps = [str(r.get("updated_at") or r.get("created_at") or "") for r in records]
    return max(stamps) if stamps else ""


def citation_ids_for(records: Sequence[Dict[str, Any]]) -> List[str]:
    return [r["transcript_id"] for r in records]


def compute_clinical_facts(
    rows: Sequence[Dict[str, Any]],
    patient_id: str,
    matcher: Any = None,
) -> Dict[str, Any]:
    records = build_patient_records(rows, patient_id)
    timeline = medication_timeline(records, matcher)
    conditions = two_tier_conditions(records, matcher)
    duplicates = same_salt_duplicate_radar(records, matcher)
    tray = verification_tray_alerts(records)
    changes = dose_brand_changes(timeline)
    return {
        "patient_id": str(patient_id),
        "record_count": len(records),
        "latest_updated_at": latest_updated_at(records),
        "citation_ids": citation_ids_for(records),
        "records": [
            {
                "transcript_id": r["transcript_id"],
                "prescription_date": r["prescription_date"],
                "status": r["status"],
                "documented_conditions": r["documented_conditions"],
                "clinic": r["clinic"],
                "medications": [
                    {
                        "drug_name": m.get("drug_name"),
                        "generic_salt": m.get("generic_salt"),
                        "strength": m.get("strength"),
                        "frequency": m.get("frequency"),
                        "duration": m.get("duration"),
                        "needs_verification": bool(m.get("needs_verification")),
                        "doctor_verified": bool(m.get("doctor_verified")),
                    }
                    for m in r["medications"]
                ],
            }
            for r in records
        ],
        "medication_timeline": timeline,
        "current_regimen": current_regimen(timeline),
        "dose_brand_changes": changes,
        "same_salt_duplicates": duplicates,
        "documented_conditions": conditions["documented_conditions"],
        "medication_indicated_context": conditions["medication_indicated_context"],
        "verification_alerts": tray,
        "patient_lexicon": patient_medication_lexicon(records),
    }


def verify_citation_ids(citation_ids: Iterable[Any], facts: Dict[str, Any]) -> List[str]:
    allowed = set(facts.get("citation_ids") or [])
    verified: List[str] = []
    for raw in citation_ids or []:
        cid = str(raw).split(":")[0].strip()
        if cid in allowed and cid not in verified:
            verified.append(cid)
    return verified


def facts_for_llm(facts: Dict[str, Any]) -> Dict[str, Any]:
    """Strip anything that is not needed for grounded answering."""
    return {
        "patient_id": facts["patient_id"],
        "documented_conditions": facts["documented_conditions"],
        "medication_indicated_context": facts["medication_indicated_context"],
        "dose_brand_changes": facts["dose_brand_changes"],
        "same_salt_duplicates": facts["same_salt_duplicates"],
        "verification_alerts": facts["verification_alerts"],
        "current_regimen": [
            {
                "drug_name": m.get("drug_name"),
                "generic_salt": m.get("generic_salt"),
                "strength": m.get("strength"),
                "frequency": m.get("frequency"),
                "prescription_date": m.get("prescription_date"),
                "transcript_id": m.get("transcript_id"),
                "needs_verification": m.get("needs_verification"),
                "doctor_verified": m.get("doctor_verified"),
            }
            for m in facts.get("current_regimen") or []
        ],
        "records": facts.get("records") or [],
        "allowed_citation_ids": facts.get("citation_ids") or [],
    }

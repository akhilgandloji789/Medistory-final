"""Deterministic clinical voice assistant over stored PostgreSQL facts."""

from __future__ import annotations

from datetime import date, datetime
from difflib import SequenceMatcher, get_close_matches
import io
import re
import threading
from typing import Optional

import json

from pydantic import BaseModel, Field

from voice_pipeline.disease_salt_lookup import (
    MEDICATION_INDICATED_CONTEXT as CATALOG_INDICATED_CONTEXT,
    looks_like_catalog_query,
)
from voice_pipeline import host as pipeline_host


def get_supabase_admin():
    return pipeline_host.get_supabase_admin()


def get_settings():
    return pipeline_host.get_settings()


def AppError(status_code: int, code: str, message: str, details: object = None):
    return pipeline_host.AppError(status_code, code, message, details)


def load_prompt(filename: str) -> str:
    return pipeline_host.load_prompt(filename)


def generate_structured_json(**kwargs):
    return pipeline_host.generate_structured_json(**kwargs)


def resolve_citations_server_side(patient_id: str, fact_ids: list[str]):
    return pipeline_host.resolve_citations_server_side(patient_id, fact_ids)


from voice_pipeline.normalizer import BRAND_TO_GENERIC, normalize_fact_name
from voice_pipeline.organ_mapping import map_organ_hotspots

SUPPORTED_LANGUAGES = ("en-IN", "hi-IN", "te-IN")
DISCLAIMER = (
    "AI-assisted summary of stored records for clinician review. "
    "This is not a diagnosis and not a prescription."
)

EDGE_VOICES = {
    "en-IN": "en-IN-NeerjaNeural",
    "hi-IN": "hi-IN-SwaraNeural",
    "te-IN": "te-IN-ShrutiNeural",
}
GTTS_LANG = {"en-IN": "en", "hi-IN": "hi", "te-IN": "te"}
ELEVEN_LANG = {"en-IN": "en", "hi-IN": "hi", "te-IN": "te"}

# Medication-indicated context only — never treated as a confirmed diagnosis.
MEDICATION_INDICATED_CONTEXT: dict[str, str] = {
    **CATALOG_INDICATED_CONTEXT,
    "aspirin": "antiplatelet therapy context",
    "clopidogrel": "antiplatelet therapy context",
    "furosemide": "diuretic therapy context",
    "pantoprazole": "acid-suppression therapy context",
    "amoxicillin": "antibiotic therapy context",
    "amoxicillin-clavulanate": "antibiotic therapy context",
}

RACHEL_VOICE_ID = "21m00Tcm4TlvDq8ikWAM"
FEMALE_BROWSER_VOICE_HINTS = (
    "neerja",
    "heera",
    "swara",
    "shruti",
    "kalpana",
    "zira",
    "samantha",
    "google female",
    "female",
)
MALE_BROWSER_VOICE_HINTS = ("david", "ravi", "mark", "prabhat", "madhur", "mohan")

_brief_cache: dict[tuple[str, str, str], dict] = {}
_brief_cache_lock = threading.Lock()


class VoiceBriefNarrativeSchema(BaseModel):
    spoken_handoff: str
    cited_fact_ids: list[str] = Field(default_factory=list)


class VoiceQuerySchema(BaseModel):
    answer_text: str
    cited_fact_ids: list[str] = Field(default_factory=list)
    uncertainty_statement: str = ""


def normalize_language(language: Optional[str]) -> str:
    raw = (language or "en-IN").strip()
    aliases = {
        "en": "en-IN",
        "en-in": "en-IN",
        "en-IN": "en-IN",
        "hi": "hi-IN",
        "hi-in": "hi-IN",
        "hi-IN": "hi-IN",
        "te": "te-IN",
        "te-in": "te-IN",
        "te-IN": "te-IN",
    }
    mapped = aliases.get(raw) or aliases.get(raw.lower())
    if not mapped:
        raise AppError(422, "UNSUPPORTED_LANGUAGE", "Language must be one of en-IN, hi-IN, te-IN")
    return mapped


def clear_voice_brief_cache() -> None:
    with _brief_cache_lock:
        _brief_cache.clear()


def _parse_date(value: Optional[str]) -> Optional[date]:
    if not value:
        return None
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


def _days_apart(a: Optional[date], b: Optional[date]) -> Optional[int]:
    if not a or not b:
        return None
    return abs((a - b).days)


def _fact_sort_key(fact: dict) -> tuple:
    return (fact.get("event_date") or "9999-99-99", fact.get("created_at") or "", fact.get("id") or "")


def _snapshot_from_rpc(sb, patient_id: str) -> Optional[dict]:
    try:
        raw = sb.rpc("get_patient_snapshot", {"p_patient_id": patient_id}).execute()
        payload = raw.data
        if isinstance(payload, list) and payload:
            payload = payload[0]
        if not isinstance(payload, dict):
            return None
        patient = payload.get("patient") or {"id": patient_id}
        return {
            "patient": patient,
            "facts": payload.get("facts") or [],
            "visits": payload.get("visits") or [],
            "discrepancies": payload.get("discrepancies") or [],
            "missing_items": payload.get("missing_items") or [],
            "documents": payload.get("documents") or [],
            "data_version": payload.get("data_version") or patient.get("data_version") or 1,
        }
    except Exception:
        return None


def _current_data_version(sb, patient_id: str):
    try:
        rows = (
            sb.table("patients")
            .select("data_version")
            .eq("id", patient_id)
            .limit(1)
            .execute()
            .data
            or []
        )
        if rows:
            return rows[0].get("data_version") or 1
    except Exception:
        return None
    return 1


def load_patient_clinical_snapshot(patient_id: str) -> dict:
    """Load stored clinical rows for THIS patient only. Never re-reads PDFs."""
    from voice_pipeline.snapshot_pin import get_pinned_snapshot, pin_snapshot

    sb = get_supabase_admin()
    version = _current_data_version(sb, patient_id)
    if version is not None:
        pinned = get_pinned_snapshot(patient_id, version)
        if pinned is not None:
            return pinned
    rpc_snapshot = _snapshot_from_rpc(sb, patient_id)
    if rpc_snapshot is not None:
        return pin_snapshot(patient_id, rpc_snapshot)
    facts = (
        sb.table("medical_facts")
        .select(
            "id, patient_id, document_id, category, name, normalized_name, value, unit, dosage, "
            "frequency, event_date, source_page, source_text, verification_status, created_at, "
            "document:medical_documents(filename, hospital_name, document_date)"
        )
        .eq("patient_id", patient_id)
        .neq("verification_status", "rejected")
        .execute()
        .data
        or []
    )
    visits = (
        sb.table("medical_visits")
        .select("id, patient_id, document_id, hospital_name, visit_type, visit_date, created_at")
        .eq("patient_id", patient_id)
        .execute()
        .data
        or []
    )
    discrepancies = (
        sb.table("discrepancies")
        .select("*")
        .eq("patient_id", patient_id)
        .execute()
        .data
        or []
    )
    missing = (
        sb.table("missing_items")
        .select("*")
        .eq("patient_id", patient_id)
        .execute()
        .data
        or []
    )
    documents = (
        sb.table("medical_documents")
        .select("id, patient_id, filename, hospital_name, document_date, processing_status, created_at")
        .eq("patient_id", patient_id)
        .execute()
        .data
        or []
    )
    patients = (
        sb.table("patients")
        .select("id, full_name, patient_code, data_version")
        .eq("id", patient_id)
        .limit(1)
        .execute()
        .data
        or []
    )
    patient = patients[0] if patients else {"id": patient_id}
    snapshot = {
        "patient": patient,
        "facts": facts,
        "visits": visits,
        "discrepancies": discrepancies,
        "missing_items": missing,
        "documents": documents,
        "data_version": patient.get("data_version") or 1,
    }
    return pin_snapshot(patient_id, snapshot)


def latest_clinical_timestamp(snapshot: dict) -> str:
    stamps = []
    for key in ("facts", "visits", "discrepancies", "missing_items", "documents"):
        for row in snapshot.get(key) or []:
            if row.get("created_at"):
                stamps.append(str(row["created_at"]))
            if row.get("event_date"):
                stamps.append(str(row["event_date"]))
            if row.get("visit_date"):
                stamps.append(str(row["visit_date"]))
    stamp = max(stamps) if stamps else "none"
    version = snapshot.get("data_version") or (snapshot.get("patient") or {}).get("data_version")
    if version is not None:
        return f"{stamp}|v{version}"
    return stamp


def split_two_tier_conditions(facts: list[dict]) -> dict:
    """Separate explicitly written Documented Conditions from Medication-Indicated Context."""
    documented = []
    seen_docs: set[str] = set()
    for fact in facts:
        if fact.get("category") not in ("diagnosis", "condition"):
            continue
        key = (fact.get("normalized_name") or fact.get("name") or "").strip().lower()
        if not key or key in seen_docs:
            continue
        seen_docs.add(key)
        documented.append(
            {
                "fact_id": fact["id"],
                "name": fact.get("name"),
                "event_date": fact.get("event_date"),
                "verification_status": fact.get("verification_status"),
                "source_text": fact.get("source_text"),
                "tier": "documented_condition",
            }
        )

    indicated = []
    seen_ctx: set[str] = set()
    documented_names = " ".join(item["name"].lower() for item in documented if item.get("name"))
    for fact in facts:
        if fact.get("category") != "medication":
            continue
        salt = (fact.get("normalized_name") or normalize_fact_name("medication", fact.get("name") or "")).strip().lower()
        context = MEDICATION_INDICATED_CONTEXT.get(salt)
        if not context or salt in seen_ctx:
            continue
        seen_ctx.add(salt)
        indicated.append(
            {
                "fact_id": fact["id"],
                "medication": fact.get("name"),
                "normalized_name": salt,
                "context": context,
                "statement": (
                    f"{fact.get('name')} is documented and is associated with {context}. "
                    "This is medication-indicated context only and is not a confirmed diagnosis "
                    "unless a matching condition is separately written in the records."
                ),
                "matching_documented_condition": any(
                    token in documented_names for token in _context_match_tokens(salt)
                ),
                "tier": "medication_indicated_context",
            }
        )
    return {
        "documented_conditions": documented,
        "medication_indicated_context": indicated,
    }


def _context_match_tokens(salt: str) -> tuple[str, ...]:
    mapping = {
        "metformin": ("diabetes", "glycem", "glucose"),
        "insulin glargine": ("diabetes", "glycem"),
        "sitagliptin": ("diabetes", "glycem"),
        "glimepiride": ("diabetes", "glycem"),
        "atorvastatin": ("lipid", "cholesterol", "dyslipid"),
        "rosuvastatin": ("lipid", "cholesterol", "dyslipid"),
        "amlodipine": ("hypertens", "blood pressure"),
        "telmisartan": ("hypertens", "blood pressure"),
        "lisinopril": ("hypertens", "blood pressure"),
        "bisoprolol": ("hypertens", "blood pressure"),
        "levothyroxine": ("thyroid", "hypothyroid"),
    }
    return mapping.get(salt, ())


def build_medication_timeline(facts: list[dict]) -> dict:
    """Pre-compute chronological medication history and dose changes before any LLM call."""
    meds = [f for f in facts if f.get("category") == "medication"]
    meds_sorted = sorted(meds, key=_fact_sort_key)
    timeline = []
    by_salt: dict[str, list[dict]] = {}
    for fact in meds_sorted:
        salt = (fact.get("normalized_name") or normalize_fact_name("medication", fact.get("name") or "")).strip().lower()
        entry = {
            "fact_id": fact["id"],
            "name": fact.get("name"),
            "normalized_name": salt,
            "dosage": fact.get("dosage") or fact.get("value"),
            "frequency": fact.get("frequency"),
            "event_date": fact.get("event_date"),
            "verification_status": fact.get("verification_status"),
            "document_id": fact.get("document_id"),
            "source_page": fact.get("source_page"),
            "source_text": fact.get("source_text"),
        }
        timeline.append(entry)
        by_salt.setdefault(salt, []).append(entry)

    dose_changes = []
    latest_by_salt = {}
    for salt, entries in by_salt.items():
        latest_by_salt[salt] = entries[-1]
        previous = None
        for entry in entries:
            if previous is None:
                previous = entry
                continue
            dose_changed = (previous.get("dosage") or "") != (entry.get("dosage") or "")
            freq_changed = (previous.get("frequency") or "") != (entry.get("frequency") or "")
            if dose_changed or freq_changed:
                dose_changes.append(
                    {
                        "normalized_name": salt,
                        "from_fact_id": previous["fact_id"],
                        "to_fact_id": entry["fact_id"],
                        "from_dosage": previous.get("dosage"),
                        "to_dosage": entry.get("dosage"),
                        "from_frequency": previous.get("frequency"),
                        "to_frequency": entry.get("frequency"),
                        "from_date": previous.get("event_date"),
                        "to_date": entry.get("event_date"),
                        "statement": (
                            f"Documented {salt} changed from {previous.get('dosage') or 'unspecified dose'} "
                            f"({previous.get('event_date') or 'undated'}) to {entry.get('dosage') or 'unspecified dose'} "
                            f"({entry.get('event_date') or 'undated'})."
                        ),
                    }
                )
            previous = entry

    return {
        "timeline": timeline,
        "dose_changes": dose_changes,
        "latest_documented_medications": list(latest_by_salt.values()),
    }


def detect_duplicate_medications(facts: list[dict], discrepancies: list[dict]) -> list[dict]:
    """Detect same-salt / duplicate active medication conflicts from facts and stored discrepancies."""
    meds = [f for f in facts if f.get("category") == "medication"]
    by_salt: dict[str, list[dict]] = {}
    for fact in meds:
        salt = (fact.get("normalized_name") or normalize_fact_name("medication", fact.get("name") or "")).strip().lower()
        by_salt.setdefault(salt, []).append(fact)

    conflicts: list[dict] = []
    seen_pairs: set[tuple[str, str]] = set()
    for salt, group in by_salt.items():
        for i in range(len(group)):
            for j in range(i + 1, len(group)):
                a, b = group[i], group[j]
                if a.get("document_id") == b.get("document_id"):
                    continue
                gap = _days_apart(_parse_date(a.get("event_date")), _parse_date(b.get("event_date")))
                overlapping = gap is None or gap <= 60
                if not overlapping:
                    continue
                pair = tuple(sorted([a["id"], b["id"]]))
                if pair in seen_pairs:
                    continue
                seen_pairs.add(pair)
                same_dose = (a.get("dosage") or "") == (b.get("dosage") or "") and (a.get("frequency") or "") == (
                    b.get("frequency") or ""
                )
                conflicts.append(
                    {
                        "type": "duplicate_active_medication" if same_dose else "same_salt_dose_conflict",
                        "normalized_name": salt,
                        "fact_ids": [a["id"], b["id"]],
                        "names": [a.get("name"), b.get("name")],
                        "dosages": [a.get("dosage"), b.get("dosage")],
                        "event_dates": [a.get("event_date"), b.get("event_date")],
                        "statement": (
                            f"Same-salt medication '{salt}' is documented more than once in overlapping records"
                            + (
                                f" with differing doses {a.get('dosage') or 'unspecified'} vs {b.get('dosage') or 'unspecified'}."
                                if not same_dose
                                else "."
                            )
                        ),
                    }
                )

    fact_by_id = {fact.get("id"): fact for fact in facts if fact.get("id")}
    for disc in discrepancies:
        if disc.get("status") not in (None, "open"):
            continue
        if disc.get("type") not in (
            "overlapping_medication_dose",
            "exact_duplicate_record",
            "different_drug_names",
        ):
            continue
        fact_ids = [fid for fid in (disc.get("fact_a_id"), disc.get("fact_b_id")) if fid]
        related = [fact_by_id[fid] for fid in fact_ids if fid in fact_by_id]
        salts = {
            (fact.get("normalized_name") or normalize_fact_name("medication", fact.get("name") or "")).strip().lower()
            for fact in related
            if fact.get("category") == "medication" or fact.get("normalized_name") or fact.get("name")
        }
        salts.discard("")
        conflicts.append(
            {
                "type": disc.get("type"),
                "discrepancy_id": disc.get("id"),
                "fact_ids": fact_ids,
                "normalized_name": next(iter(salts)) if len(salts) == 1 else None,
                "statement": disc.get("explanation") or "Stored medication discrepancy.",
                "severity": disc.get("severity"),
            }
        )
    return conflicts


def collect_alerts(facts: list[dict], discrepancies: list[dict], missing_items: list[dict]) -> list[dict]:
    alerts = []
    for fact in facts:
        status = fact.get("verification_status")
        if status in ("unverified", "uncertain"):
            alerts.append(
                {
                    "kind": "unverified_fact",
                    "fact_id": fact["id"],
                    "severity": "medium" if status == "uncertain" else "low",
                    "statement": (
                        f"{fact.get('name')} is stored as {status} and should be reviewed against the source document."
                    ),
                }
            )
    for disc in discrepancies:
        if disc.get("status") == "open":
            alerts.append(
                {
                    "kind": "discrepancy",
                    "discrepancy_id": disc.get("id"),
                    "severity": disc.get("severity") or "medium",
                    "fact_ids": [fid for fid in (disc.get("fact_a_id"), disc.get("fact_b_id")) if fid],
                    "statement": disc.get("explanation") or "Open record discrepancy.",
                }
            )
    for item in missing_items:
        if item.get("status") == "open":
            alerts.append(
                {
                    "kind": "missing_history",
                    "missing_item_id": item.get("id"),
                    "severity": item.get("priority") or "medium",
                    "statement": item.get("description") or "Missing history item not found in uploaded records.",
                }
            )
    return alerts


def _medication_vocab(facts: list[dict]) -> list[str]:
    vocab: set[str] = set()
    salts: set[str] = set()
    for fact in facts:
        if fact.get("category") != "medication":
            continue
        if fact.get("name"):
            vocab.add(str(fact["name"]).strip())
        salt = (fact.get("normalized_name") or "").strip()
        if salt:
            vocab.add(salt)
            salts.add(salt.lower())
    for brand, generic in BRAND_TO_GENERIC.items():
        if generic in salts:
            vocab.add(brand)
            vocab.add(generic)
    return sorted(v for v in vocab if v)


def _best_fuzzy_match(token: str, vocab: list[str]) -> Optional[str]:
    if not token or not vocab:
        return None
    lowered = {v.lower(): v for v in vocab}
    if token.lower() in lowered:
        return lowered[token.lower()]
    try:
        from rapidfuzz import fuzz, process

        hit = process.extractOne(token, vocab, scorer=fuzz.ratio)
        if hit and hit[1] >= 80:
            return hit[0]
        return None
    except ImportError:
        matches = get_close_matches(token.lower(), list(lowered.keys()), n=1, cutoff=0.8)
        if matches:
            return lowered[matches[0]]
        best_name = None
        best_score = 0.0
        for candidate in vocab:
            score = SequenceMatcher(None, token.lower(), candidate.lower()).ratio()
            if score > best_score:
                best_score = score
                best_name = candidate
        return best_name if best_score >= 0.8 else None


def correct_stt_drug_names(query_text: str, facts: list[dict]) -> dict:
    """Fuzzy-correct STT drug names against THIS patient's own medication list."""
    vocab = _medication_vocab(facts)
    tokens = re.findall(r"[A-Za-z][A-Za-z\-]{3,}", query_text or "")
    corrections = []
    corrected = query_text or ""
    for token in tokens:
        match = _best_fuzzy_match(token, vocab)
        if match and match.lower() != token.lower():
            corrected = re.sub(rf"\b{re.escape(token)}\b", match, corrected, count=1, flags=re.IGNORECASE)
            corrections.append({"from": token, "to": match})
    return {"corrected_query": corrected, "corrections": corrections, "vocabulary": vocab}


def route_voice_action(query_text: str, language: str) -> Optional[dict]:
    """Answer navigation / UI commands with zero LLM call."""
    text = re.sub(r"\s+", " ", (query_text or "").strip().lower())
    if not text:
        return None

    language_targets = [
        ("hi-IN", ("switch to hindi", "speak hindi", "hindi please", "हिंदी", "हिन्दी में", "hindi me")),
        ("te-IN", ("switch to telugu", "speak telugu", "telugu please", "తెలుగు", "తెలుగులో")),
        ("en-IN", ("switch to english", "speak english", "english please", "अंग्रेजी", "ఇంగ్లీష్")),
    ]
    if any(k in text for k in ("switch language", "change language", "speak in", "language")) or any(
        any(p in text for p in phrases) for _lang, phrases in language_targets
    ):
        target = language
        for lang, phrases in language_targets:
            if any(p in text for p in phrases):
                target = lang
                break
        spoken = {
            "en-IN": f"Switching language to {target}.",
            "hi-IN": f"भाषा {target} पर बदल रही हूँ।",
            "te-IN": f"భాషను {target}కి మారుస్తున్నాను.",
        }
        return {
            "action": "switch_language",
            "target_language": target,
            "answer_text": spoken.get(language, spoken["en-IN"]),
            "llm_used": False,
        }

    action_phrases = {
        "open_reports": (
            "open reports",
            "show reports",
            "open documents",
            "show documents",
            "my reports",
            "view reports",
            "रिपोर्ट खोलो",
            "रिपोर्ट दिखाओ",
            "मेरी रिपोर्ट",
            "రిపోర్టులు తెరువు",
            "రిపోర్టులు చూపించు",
        ),
        "guide_upload": (
            "guide upload",
            "how to upload",
            "upload report",
            "upload document",
            "add a report",
            "रिपोर्ट अपलोड",
            "अपलोड कैसे",
            "రిపోర్ట్ అప్‌లోడ్",
            "అప్‌లోడ్ ఎలా",
        ),
        "read_verified_rx": (
            "read verified rx",
            "read prescription",
            "verified prescription",
            "read my medicines",
            "read medications",
            "दवाइयाँ पढ़ो",
            "प्रिस्क्रिप्शन पढ़ो",
            "మందులు చదువు",
            "ప్రిస్క్రిప్షన్ చదువు",
        ),
        "ask_timeline": (
            "ask timeline",
            "open timeline",
            "show timeline",
            "show history",
            "medical timeline",
            "टाइमलाइन दिखाओ",
            "इतिहास दिखाओ",
            "టైమ్‌లైన్ చూపించు",
            "చరిత్ర చూపించు",
        ),
    }
    spoken_map = {
        "open_reports": {
            "en-IN": "Opening the uploaded reports list.",
            "hi-IN": "अपलोड की गई रिपोर्ट सूची खोल रही हूँ।",
            "te-IN": "అప్‌లోడ్ చేసిన రిపోర్టుల జాబితా తెరుస్తున్నాను.",
        },
        "guide_upload": {
            "en-IN": "To upload a report, open My Documents and choose a PDF medical record.",
            "hi-IN": "रिपोर्ट अपलोड करने के लिए My Documents खोलें और PDF मेडिकल रिकॉर्ड चुनें।",
            "te-IN": "రిపోర్ట్ అప్‌లోడ్ చేయడానికి My Documents తెరిచి PDF మెడికల్ రికార్డ్ ఎంచుకోండి.",
        },
        "read_verified_rx": {
            "en-IN": "Reading verified documented prescriptions from stored records.",
            "hi-IN": "संग्रहीत रिकॉर्ड से सत्यापित दस्तावेज़ी नुस्खे पढ़ रही हूँ।",
            "te-IN": "నిల్వ ఉన్న రికార్డుల నుంచి ధృవీకరించిన ప్రిస్క్రిప్షన్లు చదువుతున్నాను.",
        },
        "ask_timeline": {
            "en-IN": "Opening the chronological medical timeline.",
            "hi-IN": "कालानुक्रमिक मेडिकल टाइमलाइन खोल रही हूँ।",
            "te-IN": "కాలక్రమ వైద్య టైమ్‌లైన్ తెరుస్తున్నాను.",
        },
    }
    for action, phrases in action_phrases.items():
        if any(p in text for p in phrases):
            return {
                "action": action,
                "answer_text": spoken_map[action].get(language, spoken_map[action]["en-IN"]),
                "llm_used": False,
            }
    return None


def validate_citation_ids(cited_ids: list[str], facts: list[dict]) -> list[str]:
    """Keep only citation IDs that belong to THIS patient's stored fact rows."""
    allowed = {str(f["id"]).lower() for f in facts if f.get("id")}
    valid: list[str] = []
    seen: set[str] = set()
    for raw in cited_ids or []:
        if not isinstance(raw, str):
            continue
        cid = raw.strip().lower()
        if cid in allowed and cid not in seen:
            seen.add(cid)
            # Preserve original stored ID casing from facts
            original = next(str(f["id"]) for f in facts if str(f["id"]).lower() == cid)
            valid.append(original)
    return valid


def _citations_for_ids(patient_id: str, fact_ids: list[str], facts: list[dict]) -> list[dict]:
    valid_ids = validate_citation_ids(fact_ids, facts)
    if not valid_ids:
        return []
    try:
        return resolve_citations_server_side(patient_id, valid_ids)
    except Exception:
        citations = []
        by_id = {str(f["id"]): f for f in facts}
        for fid in valid_ids:
            fact = by_id.get(fid) or {}
            citations.append(
                {
                    "fact_id": fid,
                    "document_id": fact.get("document_id"),
                    "source_page": fact.get("source_page"),
                    "source_text": fact.get("source_text"),
                    "name": fact.get("name"),
                    "category": fact.get("category"),
                }
            )
        return citations


def build_deterministic_engine(snapshot: dict) -> dict:
    facts = snapshot.get("facts") or []
    two_tier = split_two_tier_conditions(facts)
    meds = build_medication_timeline(facts)
    duplicates = detect_duplicate_medications(facts, snapshot.get("discrepancies") or [])
    alerts = collect_alerts(facts, snapshot.get("discrepancies") or [], snapshot.get("missing_items") or [])
    return {
        **two_tier,
        **meds,
        "duplicate_medications": duplicates,
        "alerts": alerts,
        "organ_hotspots": map_organ_hotspots(facts, duplicates),
        "latest_fact_timestamp": latest_clinical_timestamp(snapshot),
    }


def _spoken_brief_fallback(engine: dict, language: str, patient_name: str) -> str:
    docs = engine.get("documented_conditions") or []
    indicated = engine.get("medication_indicated_context") or []
    changes = engine.get("dose_changes") or []
    alerts = engine.get("alerts") or []
    name = patient_name or "this patient"
    if language == "hi-IN":
        return (
            f"{name} के लिए संक्षिप्त हैंडऑफ। दस्तावेज़ी स्थितियाँ: "
            f"{', '.join(d['name'] for d in docs) or 'रिकॉर्ड में स्पष्ट रूप से नहीं लिखी गईं'}। "
            f"दवा-संकेतित संदर्भ निदान नहीं है। हाल की खुराक बदलाव: {len(changes)}। अलर्ट: {len(alerts)}।"
        )
    if language == "te-IN":
        return (
            f"{name} కోసం సంక్షిప్త హ్యాండాఫ్. డాక్యుమెంట్ చేసిన పరిస్థితులు: "
            f"{', '.join(d['name'] for d in docs) or 'రికార్డుల్లో స్పష్టంగా లేవు'}. "
            f"మందు-సూచిత సందర్భం నిర్ధారిత నిర్ధారణ కాదు. మోతాదు మార్పులు: {len(changes)}. హెచ్చరికలు: {len(alerts)}."
        )
    documented = ", ".join(d["name"] for d in docs) or "none explicitly written"
    indicated_txt = ", ".join(i["medication"] for i in indicated) or "none"
    return (
        f"Twenty-second handoff for {name}. Documented conditions: {documented}. "
        f"Medication-indicated context (not a confirmed diagnosis): {indicated_txt}. "
        f"Recent dose changes: {len(changes)}. Alerts requiring review: {len(alerts)}."
    )


def _brief_citation_ids(engine: dict) -> list[str]:
    ids: list[str] = []
    for item in engine.get("documented_conditions") or []:
        ids.append(item["fact_id"])
    for item in engine.get("medication_indicated_context") or []:
        ids.append(item["fact_id"])
    for item in engine.get("dose_changes") or []:
        ids.extend([item["from_fact_id"], item["to_fact_id"]])
    for item in engine.get("duplicate_medications") or []:
        ids.extend(item.get("fact_ids") or [])
    return ids


def get_or_generate_voice_brief(patient_id: str, language: str, *, use_gemini: bool = True) -> dict:
    language = normalize_language(language)
    snapshot = load_patient_clinical_snapshot(patient_id)
    engine = build_deterministic_engine(snapshot)
    cache_key = (patient_id, engine["latest_fact_timestamp"], language)

    with _brief_cache_lock:
        cached = _brief_cache.get(cache_key)
    if cached:
        return {**cached, "cached": True}

    sb = get_supabase_admin()
    try:
        stored = (
            sb.table("patient_summaries")
            .select("*")
            .eq("patient_id", patient_id)
            .eq("kind", "voice_brief")
            .eq("compare_key", language)
            .eq("facts_hash", engine["latest_fact_timestamp"])
            .limit(1)
            .execute()
            .data
        )
        if stored:
            content = dict(stored[0]["content"])
            content["cached"] = True
            with _brief_cache_lock:
                _brief_cache[cache_key] = {k: v for k, v in content.items() if k != "cached"}
            return content
    except Exception:
        stored = None

    facts = snapshot.get("facts") or []
    citation_ids = validate_citation_ids(_brief_citation_ids(engine), facts)
    patient_name = (snapshot.get("patient") or {}).get("full_name") or ""
    spoken = _spoken_brief_fallback(engine, language, patient_name)
    llm_used = False

    if use_gemini and facts:
        try:
            parsed, _ = generate_structured_json(
                system_instruction=load_prompt("voice_brief_v1.txt"),
                contents=json.dumps(
                    {
                        "language": language,
                        "patient_name": patient_name,
                        "documented_conditions": engine["documented_conditions"],
                        "medication_indicated_context": engine["medication_indicated_context"],
                        "recent_dose_changes": engine["dose_changes"],
                        "alerts": engine["alerts"][:12],
                        "allowed_fact_ids": [f["id"] for f in facts],
                    }
                ),
                response_schema=VoiceBriefNarrativeSchema,
                thinking_level="LOW",
                temperature=0,
            )
            valid = validate_citation_ids(parsed.cited_fact_ids, facts)
            if parsed.spoken_handoff and (valid or not parsed.cited_fact_ids):
                spoken = parsed.spoken_handoff.strip()
                if valid:
                    citation_ids = valid
                llm_used = True
        except Exception:
            llm_used = False

    payload = {
        "patient_id": patient_id,
        "language": language,
        "spoken_handoff": spoken,
        "documented_conditions": engine["documented_conditions"],
        "medication_indicated_context": engine["medication_indicated_context"],
        "recent_dose_changes": engine["dose_changes"],
        "alerts": engine["alerts"],
        "duplicate_medications": engine["duplicate_medications"],
        "latest_documented_medications": engine["latest_documented_medications"],
        "cited_fact_ids": citation_ids,
        "citations": _citations_for_ids(patient_id, citation_ids, facts),
        "cache_key": {
            "patient_id": patient_id,
            "latest_fact_timestamp": engine["latest_fact_timestamp"],
            "language": language,
        },
        "llm_used": llm_used,
        "disclaimer": DISCLAIMER,
        "cached": False,
    }

    with _brief_cache_lock:
        _brief_cache[cache_key] = {k: v for k, v in payload.items() if k != "cached"}

    try:
        sb.table("patient_summaries").delete().eq("patient_id", patient_id).eq("kind", "voice_brief").eq(
            "compare_key", language
        ).execute()
        sb.table("patient_summaries").insert(
            {
                "patient_id": patient_id,
                "kind": "voice_brief",
                "compare_key": language,
                "facts_hash": engine["latest_fact_timestamp"],
                "content": {k: v for k, v in payload.items() if k != "cached"},
            }
        ).execute()
    except Exception:
        pass

    return payload


def _deterministic_query_answer(query_text: str, engine: dict, language: str, facts: list[dict]) -> dict:
    q = (query_text or "").lower()
    cited: list[str] = []
    parts: list[str] = []

    if any(w in q for w in ("condition", "diagnos", "diabetes", "disease", "स्थिति", "పరిస్థితి")):
        docs = engine.get("documented_conditions") or []
        indicated = engine.get("medication_indicated_context") or []
        if docs:
            parts.append("Documented conditions: " + ", ".join(d["name"] for d in docs) + ".")
            cited.extend(d["fact_id"] for d in docs)
        else:
            parts.append("The uploaded records do not contain an explicitly written documented condition for this question.")
        if indicated:
            parts.append(
                "Medication-indicated context (not a confirmed diagnosis): "
                + "; ".join(i["statement"] for i in indicated)
            )
            cited.extend(i["fact_id"] for i in indicated)
    elif any(w in q for w in ("dose", "dosage", "timeline", "medicine", "medication", "rx", "दवा", "మందు")):
        changes = engine.get("dose_changes") or []
        latest = engine.get("latest_documented_medications") or []
        if latest:
            parts.append(
                "Latest documented medications: "
                + ", ".join(
                    f"{m['name']} {m.get('dosage') or ''} ({m.get('event_date') or 'undated'})".strip() for m in latest
                )
                + "."
            )
            cited.extend(m["fact_id"] for m in latest)
        if changes:
            parts.append("Recent dose changes: " + " ".join(c["statement"] for c in changes))
            cited.extend(c["to_fact_id"] for c in changes)
        dups = engine.get("duplicate_medications") or []
        if dups:
            parts.append("Same-salt / duplicate medication alerts: " + " ".join(d["statement"] for d in dups[:4]))
            for d in dups:
                cited.extend(d.get("fact_ids") or [])
    else:
        docs = engine.get("documented_conditions") or []
        latest = engine.get("latest_documented_medications") or []
        alerts = engine.get("alerts") or []
        if docs:
            parts.append("Documented conditions: " + ", ".join(d["name"] for d in docs) + ".")
            cited.extend(d["fact_id"] for d in docs)
        if latest:
            parts.append(
                "Documented medications: "
                + ", ".join(f"{m['name']} {m.get('dosage') or ''}".strip() for m in latest)
                + "."
            )
            cited.extend(m["fact_id"] for m in latest)
        if alerts:
            parts.append(f"{len(alerts)} stored alerts or missing-history items need review.")
        if not parts:
            parts.append("The uploaded records do not contain verified evidence to answer this question.")

    answer = " ".join(parts).strip()
    if language == "hi-IN":
        answer = answer + " यह संग्रहीत रिकॉर्ड का सार है, निदान नहीं।"
    elif language == "te-IN":
        answer = answer + " ఇది నిల్వ ఉన్న రికార్డుల సారాంశం, నిర్ధారణ కాదు."
    else:
        answer = answer + " This is a stored-record summary, not a diagnosis."

    valid = validate_citation_ids(cited, facts)
    return {
        "answer_text": answer,
        "cited_fact_ids": valid,
        "uncertainty_statement": DISCLAIMER,
        "fallback": True,
        "llm_used": False,
    }


def _verified_rx_payload(engine: dict, facts: list[dict], language: str) -> dict:
    verified = [
        m
        for m in engine.get("latest_documented_medications") or []
        if m.get("verification_status") == "verified"
    ]
    source = verified or (engine.get("latest_documented_medications") or [])
    if not source:
        text = {
            "en-IN": "No documented prescriptions were found in the stored records.",
            "hi-IN": "संग्रहीत रिकॉर्ड में कोई दस्तावेज़ी नुस्खा नहीं मिला।",
            "te-IN": "నిల్వ ఉన్న రికార్డుల్లో డాక్యుమెంట్ చేసిన ప్రిస్క్రిప్షన్ కనిపించలేదు.",
        }[language]
        return {"answer_text": text, "cited_fact_ids": [], "medications": []}
    lines = [
        f"{m['name']} {m.get('dosage') or ''} {m.get('frequency') or ''} ({m.get('event_date') or 'undated'})".strip()
        for m in source
    ]
    prefix = {
        "en-IN": "Documented prescriptions: ",
        "hi-IN": "दस्तावेज़ी नुस्खे: ",
        "te-IN": "డాక్యుమెంట్ చేసిన ప్రిస్క్రిప్షన్లు: ",
    }[language]
    return {
        "answer_text": prefix + "; ".join(lines) + ".",
        "cited_fact_ids": [m["fact_id"] for m in source],
        "medications": source,
    }


def answer_voice_query(
    *,
    patient_id: str,
    query_text: str,
    language: str,
    caller_role: str,
    caller_name: str = "",
    use_gemini: bool = True,
) -> dict:
    language = normalize_language(language)
    snapshot = load_patient_clinical_snapshot(patient_id)
    facts = snapshot.get("facts") or []
    correction = correct_stt_drug_names(query_text, facts)
    corrected_query = correction["corrected_query"]
    engine = build_deterministic_engine(snapshot)

    from voice_pipeline.search import search_patient_records

    search_payload = None
    if looks_like_catalog_query(corrected_query):
        search_payload = search_patient_records(patient_id, corrected_query)
        use_gemini = False

    action = route_voice_action(corrected_query, language)
    if action:
        extra = {}
        cited: list[str] = []
        answer_text = action["answer_text"]
        if action["action"] == "read_verified_rx":
            rx = _verified_rx_payload(engine, facts, language)
            answer_text = rx["answer_text"]
            cited = validate_citation_ids(rx["cited_fact_ids"], facts)
            extra["medications"] = rx["medications"]
        elif action["action"] == "ask_timeline":
            extra["timeline"] = engine.get("timeline") or []
            extra["visits"] = snapshot.get("visits") or []
            cited = validate_citation_ids([m["fact_id"] for m in engine.get("timeline") or []], facts)
        return {
            "patient_id": patient_id,
            "language": action.get("target_language") or language,
            "query_text": query_text,
            "corrected_query": corrected_query,
            "stt_corrections": correction["corrections"],
            "action": action["action"],
            "target_language": action.get("target_language"),
            "answer_text": answer_text,
            "spoken_text": answer_text,
            "cited_fact_ids": cited,
            "citations": _citations_for_ids(patient_id, cited, facts),
            "documented_conditions": engine["documented_conditions"],
            "medication_indicated_context": engine["medication_indicated_context"],
            "alerts": engine["alerts"],
            "llm_used": False,
            "fallback": False,
            "disclaimer": DISCLAIMER,
            "search": search_payload,
            "organ_hotspots": engine.get("organ_hotspots") or [],
            **extra,
        }

    llm_result = None
    if use_gemini and facts:
        try:
            parsed, _ = generate_structured_json(
                system_instruction=load_prompt("voice_query_v1.txt"),
                contents=(
                    f"Language: {language}\n"
                    f"Caller role: {caller_role}\n"
                    f"Caller name: {caller_name}\n"
                    f"Question: {corrected_query}\n"
                    f"Documented conditions: {engine['documented_conditions']}\n"
                    f"Medication-indicated context: {engine['medication_indicated_context']}\n"
                    f"Medication timeline: {engine['timeline']}\n"
                    f"Dose changes: {engine['dose_changes']}\n"
                    f"Duplicate medications: {engine['duplicate_medications']}\n"
                    f"Alerts: {engine['alerts']}\n"
                    f"Facts: {[{'id': f['id'], 'category': f.get('category'), 'name': f.get('name'), 'dosage': f.get('dosage'), 'date': f.get('event_date'), 'status': f.get('verification_status'), 'source_text': f.get('source_text')} for f in facts]}\n"
                    f"Visits: {snapshot.get('visits')}\n"
                ),
                response_schema=VoiceQuerySchema,
                thinking_level="LOW",
                temperature=0,
            )
            valid_ids = validate_citation_ids(parsed.cited_fact_ids, facts)
            answer_text = (parsed.answer_text or "").strip()
            if answer_text and (valid_ids or "do not contain" in answer_text.lower()):
                llm_result = {
                    "answer_text": answer_text,
                    "cited_fact_ids": valid_ids,
                    "uncertainty_statement": parsed.uncertainty_statement or DISCLAIMER,
                    "fallback": False,
                    "llm_used": True,
                }
        except Exception:
            llm_result = None

    if search_payload:
        cited_ids = [item.get("fact_id") for item in (search_payload.get("matching_records") or []) if item.get("fact_id")]
        result = {
            "answer_text": search_payload["answer_text"],
            "cited_fact_ids": cited_ids,
            "uncertainty_statement": DISCLAIMER,
            "fallback": True,
            "llm_used": False,
        }
    else:
        result = llm_result or _deterministic_query_answer(corrected_query, engine, language, facts)
    cited = validate_citation_ids(result.get("cited_fact_ids") or [], facts)
    if result.get("llm_used") and not cited and "do not contain" not in (result.get("answer_text") or "").lower():
        result = _deterministic_query_answer(corrected_query, engine, language, facts)
        cited = validate_citation_ids(result.get("cited_fact_ids") or [], facts)

    return {
        "patient_id": patient_id,
        "language": language,
        "query_text": query_text,
        "corrected_query": corrected_query,
        "stt_corrections": correction["corrections"],
        "action": None,
        "answer_text": result["answer_text"],
        "spoken_text": result["answer_text"],
        "cited_fact_ids": cited,
        "citations": _citations_for_ids(patient_id, cited, facts),
        "documented_conditions": engine["documented_conditions"],
        "documented_condition": (search_payload or {}).get("documented_condition") or engine["documented_conditions"],
        "medication_indicated_context": (search_payload or {}).get("medication_indicated_context")
        or engine["medication_indicated_context"],
        "recent_dose_changes": engine["dose_changes"],
        "duplicate_medications": engine["duplicate_medications"],
        "alerts": engine["alerts"],
        "uncertainty_statement": result.get("uncertainty_statement") or DISCLAIMER,
        "llm_used": bool(result.get("llm_used")),
        "fallback": bool(result.get("fallback")),
        "disclaimer": DISCLAIMER,
        "search": search_payload,
        "organ_hotspots": engine.get("organ_hotspots") or [],
        "data_version": snapshot.get("data_version") or 1,
    }


def iter_voice_query_stream(
    *,
    patient_id: str,
    query_text: str,
    language: str,
    caller_role: str,
    caller_name: str = "",
    use_gemini: bool = True,
):
    """Yield SSE sentence events, then a done event with verified citations."""
    from voice_pipeline.sentences import split_sentences

    result = answer_voice_query(
        patient_id=patient_id,
        query_text=query_text,
        language=language,
        caller_role=caller_role,
        caller_name=caller_name,
        use_gemini=use_gemini,
    )
    sentences = split_sentences(result.get("spoken_text") or result.get("answer_text") or "")
    for index, sentence in enumerate(sentences):
        yield {
            "event": "sentence",
            "index": index,
            "text": sentence,
            "patient_id": patient_id,
        }
    yield {
        "event": "done",
        "patient_id": patient_id,
        "answer_text": result.get("answer_text"),
        "spoken_text": result.get("spoken_text"),
        "cited_fact_ids": result.get("cited_fact_ids") or [],
        "citations": result.get("citations") or [],
        "alerts": result.get("alerts") or [],
        "search": result.get("search"),
        "organ_hotspots": result.get("organ_hotspots") or [],
        "llm_used": bool(result.get("llm_used")),
        "disclaimer": result.get("disclaimer"),
        "data_version": result.get("data_version") or 1,
    }


def select_tts_voice_plan(language: str) -> dict:
    """Female-default TTS plan: ElevenLabs Rachel → Indian neural female → gTTS → browser female."""
    language = normalize_language(language)
    settings = get_settings()
    return {
        "language": language,
        "elevenlabs_voice_id": settings.ELEVENLABS_VOICE_ID or RACHEL_VOICE_ID,
        "elevenlabs_voice_name": "Rachel",
        "elevenlabs_model": "eleven_flash_v2_5",
        "edge_voice": EDGE_VOICES.get(language, EDGE_VOICES["en-IN"]),
        "gtts_lang": GTTS_LANG.get(language, "en"),
        "browser_prefer_female": list(FEMALE_BROWSER_VOICE_HINTS),
        "browser_deprioritize_male": list(MALE_BROWSER_VOICE_HINTS),
        "gender": "female",
    }


def _elevenlabs_tts(text: str, language: str) -> Optional[bytes]:
    settings = get_settings()
    api_key = (settings.ELEVENLABS_API_KEY or "").strip()
    if not api_key:
        return None
    import httpx

    voice_id = settings.ELEVENLABS_VOICE_ID or RACHEL_VOICE_ID
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"
    try:
        response = httpx.post(
            url,
            headers={"xi-api-key": api_key, "Accept": "audio/mpeg", "Content-Type": "application/json"},
            json={
                "text": text,
                "model_id": "eleven_flash_v2_5",
                "language_code": ELEVEN_LANG.get(language, "en"),
            },
            timeout=30.0,
        )
        if response.status_code == 200 and response.content:
            return response.content
    except Exception:
        return None
    return None


def _edge_tts_bytes(text: str, language: str) -> Optional[bytes]:
    try:
        import asyncio
        import edge_tts
    except ImportError:
        return None

    voice = EDGE_VOICES.get(language, EDGE_VOICES["en-IN"])

    async def _run() -> bytes:
        communicate = edge_tts.Communicate(text, voice)
        chunks: list[bytes] = []
        async for chunk in communicate.stream():
            if chunk.get("type") == "audio" and chunk.get("data"):
                chunks.append(chunk["data"])
        return b"".join(chunks)

    try:
        try:
            asyncio.get_running_loop()
        except RuntimeError:
            audio = asyncio.run(_run())
        else:
            # FastAPI already has a loop; run in a dedicated thread.
            result: dict[str, bytes] = {}

            def _thread() -> None:
                result["audio"] = asyncio.run(_run())

            worker = threading.Thread(target=_thread, daemon=True)
            worker.start()
            worker.join(timeout=30)
            audio = result.get("audio") or b""
        return audio or None
    except Exception:
        return None


def _gtts_bytes(text: str, language: str) -> Optional[bytes]:
    try:
        from gtts import gTTS
    except ImportError:
        return None
    try:
        buf = io.BytesIO()
        gTTS(text=text, lang=GTTS_LANG.get(language, "en")).write_to_fp(buf)
        data = buf.getvalue()
        return data or None
    except Exception:
        return None


def synthesize_tts(text: str, language: str) -> dict:
    """Return audio bytes or a browser fallback payload."""
    language = normalize_language(language)
    clean = (text or "").strip()
    if not clean:
        raise AppError(422, "EMPTY_TEXT", "Text is required for speech synthesis")

    host = pipeline_host.get_host()
    eleven = getattr(host, "elevenlabs_tts", None) or _elevenlabs_tts
    edge = getattr(host, "edge_tts_bytes", None) or _edge_tts_bytes
    gtts = getattr(host, "gtts_bytes", None) or _gtts_bytes

    audio = eleven(clean, language)
    provider = "elevenlabs" if audio else None
    if not audio:
        audio = edge(clean, language)
        provider = "edge-tts" if audio else None
    if not audio:
        audio = gtts(clean, language)
        provider = "gtts" if audio else None
    if audio:
        return {"audio": audio, "media_type": "audio/mpeg", "provider": provider, "language": language, "text": clean}
    return {"fallback": "browser", "text": clean, "language": language}

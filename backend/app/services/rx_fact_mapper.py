"""Map GPU prescription-model medications into patient-scoped medical_facts rows."""

from __future__ import annotations

from typing import Any, Optional

from app.services.normalizer import normalize_fact_name

MISSING_STRENGTH_TOKENS = {"", "null", "none", "n/a", "na", "unknown", "illegible", "missing"}
LOW_DRUG_NAME_CONFIDENCE = 0.85


def _clean_text(value: Any) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip()
    if not text or text.lower() in MISSING_STRENGTH_TOKENS:
        return None
    return text


def normalize_strength(value: Any) -> Optional[str]:
    """Keep a missing or illegible strength as null. Never invent a dose."""
    return _clean_text(value)


def _as_float(value: Any, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def medication_needs_verification(med: dict[str, Any]) -> bool:
    if bool(med.get("needs_verification")):
        return True
    if normalize_strength(med.get("strength")) is None:
        return True
    confidence = med.get("drug_name_confidence", med.get("confidence", 1.0))
    return _as_float(confidence, 0.0) < LOW_DRUG_NAME_CONFIDENCE


def confidence_label(med: dict[str, Any]) -> str:
    score = _as_float(med.get("drug_name_confidence", med.get("confidence", 0.0)), 0.0)
    if medication_needs_verification(med) or score < LOW_DRUG_NAME_CONFIDENCE:
        return "low"
    if score >= 0.92:
        return "high"
    return "medium"


def citation_text(med: dict[str, Any], *, filename: str, page_number: int) -> str:
    """Build a source citation from extracted fields only; never add a guessed dose."""
    existing = _clean_text(med.get("source_text"))
    source = (filename or "prescription image").strip() or "prescription image"
    if existing:
        if source.lower() in existing.lower():
            return existing
        return f"{existing} [source: {source} p.{page_number}]"
    name = _clean_text(med.get("drug_name")) or "unnamed medication"
    parts = [name]
    strength = normalize_strength(med.get("strength"))
    if strength:
        parts.append(strength)
    frequency = _clean_text(med.get("frequency"))
    if frequency:
        parts.append(frequency)
    duration = _clean_text(med.get("duration"))
    if duration:
        parts.append(duration)
    cite = " ".join(parts)
    return f"{cite} [source: {source} p.{page_number}]"


def map_medications_to_fact_rows(
    medications: list[Any],
    *,
    patient_id: str,
    document_id: str,
    filename: str,
    page_number: int = 1,
    preserve_source: bool = False,
) -> list[dict[str, Any]]:
    """Convert model medications into medical_facts rows scoped to one patient."""
    rows: list[dict[str, Any]] = []
    for raw in medications or []:
        if not isinstance(raw, dict):
            continue
        name = _clean_text(raw.get("drug_name") or raw.get("name"))
        if not name:
            continue
        strength = normalize_strength(raw.get("strength"))
        needs_verification = medication_needs_verification(raw)
        gemini_fact = raw.get("gemini_fact") if preserve_source else None
        source_page = int(raw.get("source_page") or (gemini_fact or {}).get("source_page") or page_number)
        if preserve_source and isinstance(gemini_fact, dict) and gemini_fact.get("source_text"):
            source_payload = dict(raw)
            source_payload["source_text"] = gemini_fact.get("source_text")
            source_text = citation_text(source_payload, filename=filename, page_number=source_page)
            source_matched = bool(gemini_fact.get("source_text_matched", True))
            bbox = gemini_fact.get("bbox")
        else:
            source_text = citation_text(raw, filename=filename, page_number=source_page)
            source_matched = True
            bbox = None
        generic = _clean_text(raw.get("generic_salt"))
        duration = _clean_text(raw.get("duration"))
        rows.append(
            {
                "patient_id": patient_id,
                "document_id": document_id,
                "visit_id": None,
                "category": "medication",
                "name": name,
                "normalized_name": normalize_fact_name("medication", name),
                "value": duration or generic,
                "unit": None,
                "dosage": strength,
                "frequency": _clean_text(raw.get("frequency")),
                "event_date": None,
                "date_precision": "unknown",
                "source_page": source_page,
                "source_text": source_text,
                "source_text_matched": source_matched,
                "bbox": bbox,
                "confidence": confidence_label(raw),
                "verification_status": "uncertain" if needs_verification else "unverified",
            }
        )
    return rows


def page_text_from_medications(medications: list[Any], *, filename: str, page_number: int) -> str:
    lines = [
        citation_text(med, filename=filename, page_number=page_number)
        for med in medications or []
        if isinstance(med, dict) and _clean_text(med.get("drug_name") or med.get("name"))
    ]
    return "\n".join(lines)

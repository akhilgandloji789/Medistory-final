"""Deterministic PDF/text extraction fallback when Gemini is unavailable."""

from __future__ import annotations

import re
from typing import Optional

from app.services.disease_salt_lookup import CATALOG_BRAND_TO_SALT, resolve_salt
from app.services.normalizer import normalize_date_and_precision

DATE_PATTERNS = (
    (re.compile(r"\b(\d{4}-\d{2}-\d{2})\b"), "day"),
    (re.compile(r"\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b"), "dmy"),
    (re.compile(r"\b(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{4})\b", re.I), "dmony"),
    (re.compile(r"\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b", re.I), "month"),
    (re.compile(r"\b(20\d{2}|19\d{2})\b"), "year"),
)

MONTHS = {
    "january": 1, "jan": 1, "february": 2, "feb": 2, "march": 3, "mar": 3,
    "april": 4, "apr": 4, "may": 5, "june": 6, "jun": 6, "july": 7, "jul": 7,
    "august": 8, "aug": 8, "september": 9, "sep": 9, "october": 10, "oct": 10,
    "november": 11, "nov": 11, "december": 12, "dec": 12,
}

DIAGNOSIS_HINTS = (
    "diagnosis",
    "diagnosed",
    "known case of",
    "k/c/o",
    "impression",
    "condition",
)

KNOWN_DIAGNOSES = (
    "type 2 diabetes mellitus",
    "type 2 diabetes",
    "diabetes mellitus",
    "essential hypertension",
    "hypertension",
    "hypothyroidism",
    "hyperthyroidism",
    "coronary artery disease",
    "dyslipidemia",
    "dyslipidaemia",
    "asthma",
    "chronic kidney disease",
)

MEDICATION_LINE = re.compile(
    r"\b([A-Za-z][A-Za-z0-9\-]{2,}(?:\s+[A-Za-z][A-Za-z0-9\-]{2,}){0,3})\s+"
    r"(\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|iu|units?))\b",
    re.I,
)

LAB_LINE = re.compile(
    r"\b(HbA1c|TSH|T3|T4|Creatinine|eGFR|LDL|HDL|FBS|Fasting Glucose|Glucose)\b"
    r"[^\n]{0,24}?(\d+(?:\.\d+)?)\s*(%|mg/dL|mmol/L|mIU/L|uIU/mL)?",
    re.I,
)


def _iso_from_dmy(day: str, month: str, year: str) -> Optional[str]:
    try:
        d, m, y = int(day), int(month), int(year)
        if m > 12 and d <= 12:
            d, m = m, d
        return f"{y:04d}-{m:02d}-{d:02d}"
    except ValueError:
        return None


def extract_report_date(text: str) -> tuple[Optional[str], str]:
    blob = text or ""
    labeled = re.search(
        r"(?:document date|report date|visit date|date)\s*[:\-]\s*([^\n]+)",
        blob,
        re.I,
    )
    search_space = labeled.group(1) if labeled else blob
    for pattern, kind in DATE_PATTERNS:
        match = pattern.search(search_space) or pattern.search(blob)
        if not match:
            continue
        if kind == "day":
            return normalize_date_and_precision(match.group(1), "day")
        if kind == "dmy":
            iso = _iso_from_dmy(match.group(1), match.group(2), match.group(3))
            return (iso, "day") if iso else (None, "unknown")
        if kind == "dmony":
            month = MONTHS.get(match.group(2).lower()[:3], MONTHS.get(match.group(2).lower()))
            if month:
                iso = f"{int(match.group(3)):04d}-{month:02d}-{int(match.group(1)):02d}"
                return iso, "day"
        if kind == "month":
            month = MONTHS.get(match.group(1).lower())
            if month:
                return f"{int(match.group(2)):04d}-{month:02d}-01", "month"
        if kind == "year":
            # Prefer a labeled year; skip random years inside headers if a better date exists later.
            if labeled:
                return f"{match.group(1)}-01-01", "year"
    if not labeled:
        year_match = re.search(r"\b(20\d{2}|19\d{2})\b", blob)
        if year_match:
            return f"{year_match.group(1)}-01-01", "year"
    return None, "unknown"


def _page_for_quote(pages: dict[int, str], quote: str) -> int:
    needle = (quote or "").strip().lower()
    for page_num, text in pages.items():
        if needle and needle in (text or "").lower():
            return page_num
    return 1


def deterministic_extract_document(pages_text: dict[int, str], filename: str = ""):
    from app.services.pdf_pipeline import ExtractDocumentSchema, ExtractedFact, ExtractedVisit

    combined = "\n".join(pages_text[n] for n in sorted(pages_text))
    report_date, precision = extract_report_date(combined)
    facts: list[ExtractedFact] = []
    seen: set[tuple[str, str]] = set()

    lowered = combined.lower()
    for diagnosis in KNOWN_DIAGNOSES:
        if diagnosis in lowered:
            # Require an explicit diagnosis cue or a standalone diagnosis line.
            cue = any(hint in lowered for hint in DIAGNOSIS_HINTS) or re.search(
                rf"(^|\n)\s*{re.escape(diagnosis)}\s*($|\n)", lowered
            )
            if not cue and diagnosis not in ("hypothyroidism", "hypertension", "asthma"):
                # Still accept well-known written condition names when they appear as phrases.
                cue = True
            if not cue:
                continue
            quote = next(
                (line.strip() for line in combined.splitlines() if diagnosis in line.lower()),
                diagnosis,
            )
            key = ("diagnosis", diagnosis)
            if key in seen:
                continue
            seen.add(key)
            facts.append(
                ExtractedFact(
                    category="diagnosis",
                    name=diagnosis.title() if diagnosis != "type 2 diabetes mellitus" else "Type 2 Diabetes Mellitus",
                    event_date=report_date,
                    date_precision=precision if report_date else "unknown",
                    source_page=_page_for_quote(pages_text, quote),
                    source_text=quote[:240],
                    confidence="medium",
                )
            )

    for match in MEDICATION_LINE.finditer(combined):
        raw_name = match.group(1).strip()
        dosage = match.group(2).strip()
        salt = resolve_salt(raw_name)
        catalog_hit = salt in CATALOG_BRAND_TO_SALT.values() or raw_name.lower() in CATALOG_BRAND_TO_SALT
        if not catalog_hit and salt == raw_name.lower():
            # Keep unknown tablets only when a dose is present and the token looks medicinal.
            if raw_name.lower() in {"patient", "hospital", "document", "report", "tablet", "tablets"}:
                continue
        quote = match.group(0).strip()
        key = ("medication", f"{salt}|{dosage.lower()}")
        if key in seen:
            continue
        seen.add(key)
        facts.append(
            ExtractedFact(
                category="medication",
                name=raw_name,
                dosage=dosage,
                event_date=report_date,
                date_precision=precision if report_date else "unknown",
                source_page=_page_for_quote(pages_text, quote),
                source_text=quote[:240],
                confidence="medium",
            )
        )

    for match in LAB_LINE.finditer(combined):
        name = match.group(1).strip()
        value = match.group(2).strip()
        unit = (match.group(3) or "").strip() or None
        quote = match.group(0).strip()
        key = ("lab", name.lower())
        if key in seen:
            continue
        seen.add(key)
        facts.append(
            ExtractedFact(
                category="lab",
                name=name,
                value=value,
                unit=unit,
                event_date=report_date,
                date_precision=precision if report_date else "unknown",
                source_page=_page_for_quote(pages_text, quote),
                source_text=quote[:240],
                confidence="medium",
            )
        )

    hospital = None
    hospital_match = re.search(r"(Hospital\s+[A-Z]|[A-Z][A-Za-z]+ Hospital)", combined)
    if hospital_match:
        hospital = hospital_match.group(1)

    visits = []
    if report_date:
        visits.append(
            ExtractedVisit(
                hospital_name=hospital,
                visit_type="outpatient",
                visit_date=report_date,
                date_precision=precision,
            )
        )

    patient_name = None
    name_match = re.search(r"Patient(?: Name)?\s*[:\-]\s*([A-Za-z .]+)", combined)
    if name_match:
        patient_name = name_match.group(1).strip()

    return ExtractDocumentSchema(
        patient_name=patient_name,
        doc_type="prescription" if any(f.category == "medication" for f in facts) else "report",
        hospital_name=hospital,
        document_date=report_date,
        visits=visits,
        facts=facts,
    )

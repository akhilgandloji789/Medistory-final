"""Prescription-only GPU merge: keep Gemini, then ensemble with step457 when available."""

from __future__ import annotations

import re
import sys
from pathlib import Path
from typing import Any, Optional

from app.services.rx_fact_mapper import map_medications_to_fact_rows, normalize_strength
from app.services.rx_model_client import predict_prescription_image, rx_model_configured

PRESCRIPTION_DOC_TYPES = {
    "prescription",
    "rx",
    "rx_prescription",
    "handwritten_prescription",
    "medical_prescription",
    "prescription_scan",
}
NON_PRESCRIPTION_DOC_TYPES = {
    "lab_report",
    "lab",
    "laboratory_report",
    "discharge_summary",
    "discharge",
    "admission_record",
    "admission",
    "outpatient_history",
    "outpatient",
    "report",
    "radiology",
    "imaging",
}
NON_PRESCRIPTION_TEXT_CUES = (
    "lab report",
    "laboratory report",
    "laboratory",
    "reference range",
    "specimen",
    "haematology",
    "hematology",
    "biochemistry report",
    "discharge summary",
    "admission record",
    "admission note",
    "radiology report",
)
CONFIDENCE_TO_SCORE = {"high": 0.95, "medium": 0.8, "low": 0.55}


def normalize_doc_type(value: Optional[str]) -> str:
    return re.sub(r"[^a-z0-9]+", "_", (value or "").strip().lower()).strip("_")


def _pages_blob(pages_text: dict[int, str]) -> str:
    return "\n".join(pages_text[n] for n in sorted(pages_text)).lower()


def is_prescription_document(
    *,
    doc_type: Optional[str],
    pages_text: dict[int, str],
) -> bool:
    """True only for documents classified as prescriptions.

    Gemini's extract schema includes ``doc_type``, but the prompt does not
    constrain the label, and the deterministic fallback marks any document with
    a medication line as ``prescription``. Filename and one-page/low-text scans
    are not used: a scanned lab report must stay on the Gemini path.
    """
    blob = _pages_blob(pages_text)
    label = normalize_doc_type(doc_type)

    if label in NON_PRESCRIPTION_DOC_TYPES or any(
        token in label for token in ("lab", "discharge", "admission", "radiolog")
    ):
        return False
    if any(cue in blob for cue in NON_PRESCRIPTION_TEXT_CUES):
        return False
    if label in PRESCRIPTION_DOC_TYPES or "prescription" in label:
        return True
    padded = f" {blob} "
    return "prescription" in blob or " rx " in padded or "rx:" in blob or blob.startswith("rx")


def _model_scripts_dir() -> Optional[Path]:
    here = Path(__file__).resolve()
    candidates = [
        here.parents[3] / "model" / "scripts",
        here.parents[2] / "model" / "scripts",
        Path("/app/model/scripts"),
    ]
    for path in candidates:
        if (path / "accuracy_boosters.py").is_file():
            return path
    return None


def load_ensemble_merge():
    scripts = _model_scripts_dir()
    if scripts is None:
        return None
    scripts_str = str(scripts)
    if scripts_str not in sys.path:
        sys.path.insert(0, scripts_str)
    try:
        from accuracy_boosters import ensemble_merge  # type: ignore
    except Exception:
        return None
    return ensemble_merge


def load_formulary_matcher():
    """Load Formulary Matcher v2 when the index and matcher code are present."""
    scripts = _model_scripts_dir()
    if scripts is None:
        return None
    model_root = scripts.parent
    index_path = model_root / "formulary" / "formulary_index.pkl"
    if not index_path.is_file():
        return None
    scripts_str = str(scripts)
    if scripts_str not in sys.path:
        sys.path.insert(0, scripts_str)
    try:
        import formulary_matcher as fm  # type: ignore

        fm.CACHE_PKL = index_path
        return fm.FormularyMatcher(fm.build_index())
    except Exception:
        return None


def gemini_facts_to_medications(fact_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    meds: list[dict[str, Any]] = []
    for row in fact_rows:
        if row.get("category") != "medication":
            continue
        name = (row.get("name") or "").strip()
        if not name:
            continue
        score = CONFIDENCE_TO_SCORE.get(str(row.get("confidence") or "medium"), 0.8)
        meds.append(
            {
                "drug_name": name,
                "generic_salt": None,
                "strength": normalize_strength(row.get("dosage")),
                "frequency": (row.get("frequency") or None),
                "duration": (row.get("value") or None),
                "confidence": score,
                "drug_name_confidence": score,
                "source_text": row.get("source_text"),
                "source_page": row.get("source_page") or 1,
                "gemini_fact": row,
            }
        )
    return meds


def collect_qwen_medications(pdf_doc) -> Optional[list[dict[str, Any]]]:
    medications: list[dict[str, Any]] = []
    for idx in range(pdf_doc.page_count):
        pix = pdf_doc[idx].get_pixmap(dpi=150)
        payload = predict_prescription_image(
            pix.tobytes("png"),
            filename=f"page-{idx + 1}.png",
            content_type="image/png",
        )
        if payload is None:
            return None
        page_meds = payload.get("medications") or []
        if not isinstance(page_meds, list):
            return None
        for med in page_meds:
            if isinstance(med, dict):
                item = dict(med)
                item.setdefault("source_page", idx + 1)
                medications.append(item)
    return medications


def _reattach_gemini_citations(
    merged_meds: list[dict[str, Any]],
    gemini_meds: list[dict[str, Any]],
) -> None:
    unused = list(gemini_meds)
    for item in merged_meds:
        name = str(item.get("drug_name") or "").strip().lower()
        match = None
        for gem in unused:
            gem_name = str(gem.get("drug_name") or "").strip().lower()
            if gem_name and (gem_name == name or gem_name in name or name in gem_name):
                match = gem
                break
        if match is None:
            continue
        unused.remove(match)
        item["gemini_fact"] = match.get("gemini_fact")
        item["source_text"] = match.get("source_text") or item.get("source_text")
        item["source_page"] = match.get("source_page") or item.get("source_page") or 1


def merge_prescription_medications(
    *,
    gemini_fact_rows: list[dict[str, Any]],
    qwen_medications: list[dict[str, Any]],
    patient_id: str,
    document_id: str,
    filename: str,
) -> list[dict[str, Any]]:
    """Keep non-medication Gemini facts and replace medications with the ensemble."""
    ensemble_merge = load_ensemble_merge()
    gemini_meds = gemini_facts_to_medications(gemini_fact_rows)
    matcher = load_formulary_matcher()
    if ensemble_merge is None:
        merged_meds = qwen_medications or gemini_meds
        for item in merged_meds:
            item["needs_verification"] = True
            item.setdefault("verification_reason", "ensemble_unavailable")
    else:
        merged = ensemble_merge(
            {"medications": qwen_medications},
            {"medications": gemini_meds},
            matcher,
        )
        merged_meds = merged.get("medications") or []
        _reattach_gemini_citations(merged_meds, gemini_meds)

    non_meds = [row for row in gemini_fact_rows if row.get("category") != "medication"]
    mapped = map_medications_to_fact_rows(
        merged_meds,
        patient_id=patient_id,
        document_id=document_id,
        filename=filename,
        page_number=1,
        preserve_source=True,
    )
    return non_meds + mapped


def maybe_ensemble_prescription_facts(
    *,
    pdf_doc,
    doc: dict,
    extracted_doc_type: Optional[str],
    pages_text: dict[int, str],
    fact_rows: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """If this is a prescription and the GPU service works, merge with Gemini facts."""
    if not rx_model_configured():
        return fact_rows
    if not is_prescription_document(doc_type=extracted_doc_type, pages_text=pages_text):
        return fact_rows
    qwen_meds = collect_qwen_medications(pdf_doc)
    if not qwen_meds:
        return fact_rows
    return merge_prescription_medications(
        gemini_fact_rows=fact_rows,
        qwen_medications=qwen_meds,
        patient_id=doc["patient_id"],
        document_id=doc["id"],
        filename=doc.get("filename") or "prescription.pdf",
    )

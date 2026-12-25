"""Deterministic Condition/Disease → Active Salt → Organ hotspot catalog.

Aligned with common Indian Medicine Catalog active salts. Zero LLM / Gemini usage.
"""

from __future__ import annotations

import re
from typing import Optional

from voice_pipeline.normalizer import BRAND_TO_GENERIC, normalize_fact_name

# Extra Indian brand → salt mappings used by lookup and extraction.
CATALOG_BRAND_TO_SALT: dict[str, str] = {
    **BRAND_TO_GENERIC,
    "thyronorm": "levothyroxine",
    "eltroxin": "levothyroxine",
    "thyrox": "levothyroxine",
    "thyroxine": "levothyroxine",
    "telma": "telmisartan",
    "telmikind": "telmisartan",
    "amlong": "amlodipine",
    "amlokind": "amlodipine",
    "losar": "losartan",
    "repace": "losartan",
    "aten": "atenolol",
    "glycomet": "metformin",
    "glucophage": "metformin",
    "amaryl": "glimepiride",
    "januvia": "sitagliptin",
    "lantus": "insulin glargine",
    "human mixtard": "insulin",
    "atorva": "atorvastatin",
    "lipitor": "atorvastatin",
    "rosuvas": "rosuvastatin",
    "crestor": "rosuvastatin",
    "asthalin": "salbutamol",
    "ventolin": "salbutamol",
    "budecort": "budesonide",
    "montair": "montelukast",
    "singulair": "montelukast",
}

CONDITION_CATALOG: list[dict] = [
    {
        "id": "thyroid",
        "label": "Thyroid / Hypothyroidism",
        "aliases": (
            "thyroid",
            "hypothyroid",
            "hypothyroidism",
            "hyperthyroid",
            "hyperthyroidism",
            "hashimoto",
            "goitre",
            "goiter",
            "tsh",
        ),
        "salts": ("levothyroxine",),
        "labs": ("tsh", "t3", "t4", "ft4"),
        "organ": "thyroid",
        "organ_label": "Neck/Thyroid",
        "context": "thyroid hormone replacement context",
    },
    {
        "id": "hypertension",
        "label": "Blood Pressure / Hypertension",
        "aliases": (
            "bp",
            "blood pressure",
            "hypertension",
            "hypertensive",
            "high bp",
            "htn",
        ),
        "salts": ("telmisartan", "amlodipine", "losartan", "atenolol", "lisinopril", "bisoprolol"),
        "labs": ("bp", "blood pressure"),
        "organ": "heart",
        "organ_label": "Heart/Circulatory",
        "context": "blood-pressure therapy context",
    },
    {
        "id": "diabetes",
        "label": "Diabetes / Sugar",
        "aliases": (
            "diabetes",
            "diabetic",
            "sugar",
            "glucose",
            "hba1c",
            "t2dm",
            "type 2 diabetes",
            "type 2 diabetes mellitus",
        ),
        "salts": ("metformin", "glimepiride", "sitagliptin", "insulin", "insulin glargine"),
        "labs": ("hba1c", "fasting glucose", "glucose", "fbs"),
        "organ": "pancreas",
        "organ_label": "Pancreas/Metabolic",
        "context": "glucose-lowering therapy context",
    },
    {
        "id": "cholesterol",
        "label": "Cholesterol / Lipids",
        "aliases": (
            "cholesterol",
            "lipid",
            "lipids",
            "dyslipidemia",
            "dyslipidaemia",
            "ldl",
            "hdl",
        ),
        "salts": ("atorvastatin", "rosuvastatin"),
        "labs": ("ldl", "hdl", "triglyceride", "total cholesterol"),
        "organ": "heart",
        "organ_label": "Heart/Circulatory",
        "context": "lipid-lowering therapy context",
    },
    {
        "id": "asthma",
        "label": "Asthma / Respiratory",
        "aliases": (
            "asthma",
            "respiratory",
            "wheeze",
            "copd",
            "bronchospasm",
            "inhaler",
        ),
        "salts": ("salbutamol", "budesonide", "montelukast"),
        "labs": ("peak flow", "spo2"),
        "organ": "lungs",
        "organ_label": "Lungs",
        "context": "airway / respiratory therapy context",
    },
    {
        "id": "kidney",
        "label": "Kidney / Renal",
        "aliases": (
            "kidney",
            "renal",
            "ckd",
            "nephro",
            "creatinine",
            "egfr",
            "dialysis",
        ),
        "salts": (),
        "labs": ("creatinine", "egfr", "urea", "bun"),
        "organ": "kidneys",
        "organ_label": "Kidneys",
        "context": "renal monitoring context",
    },
    {
        "id": "cardiac",
        "label": "Heart / Coronary",
        "aliases": (
            "heart",
            "cardiac",
            "coronary",
            "cad",
            "angina",
            "heart attack",
        ),
        "salts": ("aspirin", "clopidogrel", "atorvastatin", "bisoprolol"),
        "labs": ("troponin", "ecg"),
        "organ": "heart",
        "organ_label": "Heart/Circulatory",
        "context": "cardiovascular therapy context",
    },
]

SALT_TO_CONDITION: dict[str, dict] = {}
for _entry in CONDITION_CATALOG:
    for _salt in _entry["salts"]:
        SALT_TO_CONDITION.setdefault(_salt, _entry)

MEDICATION_INDICATED_CONTEXT: dict[str, str] = {
    salt: entry["context"] for salt, entry in SALT_TO_CONDITION.items()
}
MEDICATION_INDICATED_CONTEXT.update(
    {
        "furosemide": "diuretic therapy context",
        "pantoprazole": "acid-suppression therapy context",
        "amoxicillin": "antibiotic therapy context",
        "amoxicillin-clavulanate": "antibiotic therapy context",
    }
)


def normalize_query(query: str) -> str:
    return re.sub(r"\s+", " ", (query or "").strip().lower())


def resolve_salt(name: str) -> str:
    cleaned = re.sub(r"\s+", " ", (name or "").strip().lower())
    cleaned = re.sub(r"\b\d+(\.\d+)?\s*(mg|mcg|g|ml|iu|units?)\b", "", cleaned).strip(" ,;-")
    if cleaned in CATALOG_BRAND_TO_SALT:
        return CATALOG_BRAND_TO_SALT[cleaned]
    for brand, salt in CATALOG_BRAND_TO_SALT.items():
        if brand in cleaned.split() or brand == cleaned:
            return salt
    return normalize_fact_name("medication", name)


def match_condition(query: str) -> Optional[dict]:
    text = f" {normalize_query(query)} "
    if not text.strip():
        return None
    ranked: list[tuple[int, dict]] = []
    for entry in CONDITION_CATALOG:
        for alias in entry["aliases"]:
            token = f" {alias} "
            if token in text or alias == normalize_query(query):
                ranked.append((len(alias), entry))
                break
            if alias in normalize_query(query) and len(alias) >= 4:
                ranked.append((len(alias), entry))
                break
    if not ranked:
        # Direct salt or brand query maps back to its condition.
        salt = resolve_salt(query)
        entry = SALT_TO_CONDITION.get(salt)
        return entry
    ranked.sort(key=lambda item: item[0], reverse=True)
    return ranked[0][1]


def condition_for_salt(salt: str) -> Optional[dict]:
    key = (salt or "").strip().lower()
    if key in SALT_TO_CONDITION:
        return SALT_TO_CONDITION[key]
    if key.startswith("insulin"):
        return SALT_TO_CONDITION.get("insulin") or SALT_TO_CONDITION.get("insulin glargine")
    return None


def looks_like_catalog_query(query: str) -> bool:
    text = normalize_query(query)
    if not text:
        return False
    if re.fullmatch(r"20\d{2}", text):
        return True
    if match_condition(text):
        return True
    salt = resolve_salt(text)
    if salt in SALT_TO_CONDITION or salt in MEDICATION_INDICATED_CONTEXT:
        return True
    return any(lab in text for entry in CONDITION_CATALOG for lab in entry["labs"])

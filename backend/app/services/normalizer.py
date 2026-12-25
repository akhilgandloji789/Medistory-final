import re
from typing import Optional

BRAND_TO_GENERIC: dict[str, str] = {
    "glucophage": "metformin",
    "glycomet": "metformin",
    "metformin hydrochloride": "metformin",
    "metformin hcl": "metformin",
    "lipitor": "atorvastatin",
    "atorva": "atorvastatin",
    "crestor": "rosuvastatin",
    "plavix": "clopidogrel",
    "clopilet": "clopidogrel",
    "ecosprin": "aspirin",
    "disprin": "aspirin",
    "acetylsalicylic acid": "aspirin",
    "norvasc": "amlodipine",
    "amlong": "amlodipine",
    "lasix": "furosemide",
    "zestril": "lisinopril",
    "prinivil": "lisinopril",
    "concor": "bisoprolol",
    "januvia": "sitagliptin",
    "lantus": "insulin glargine",
    "augmentin": "amoxicillin-clavulanate",
    "amoxil": "amoxicillin",
    "pan": "pantoprazole",
    "pantocid": "pantoprazole",
    "telma": "telmisartan",
    "micardis": "telmisartan",
}

LAB_ALIASES: dict[str, str] = {
    "hb a1c": "hba1c",
    "hba1c": "hba1c",
    "hemoglobin a1c": "hba1c",
    "haemoglobin a1c": "hba1c",
    "glycated hemoglobin": "hba1c",
    "glycosylated hemoglobin": "hba1c",
    "fasting blood glucose": "fasting glucose",
    "fasting blood sugar": "fasting glucose",
    "fbs": "fasting glucose",
    "ldl cholesterol": "ldl",
    "ldl-c": "ldl",
    "hdl cholesterol": "hdl",
    "hdl-c": "hdl",
    "serum creatinine": "creatinine",
    "estimated gfr": "egfr",
}

UNIT_ALIASES: dict[str, str] = {
    "percent": "%",
    "pct": "%",
    "%": "%",
    "mmol/mol": "mmol/mol",
    "mg/dl": "mg/dL",
    "mg / dl": "mg/dL",
    "mmol/l": "mmol/L",
    "g/dl": "g/dL",
    "u/l": "U/L",
    "iu/l": "IU/L",
    "mg": "mg",
    "mcg": "mcg",
    "ml": "mL",
    "mmhg": "mmHg",
    "bpm": "bpm",
}


def normalize_fact_name(category: str, name: str) -> str:
    cleaned = re.sub(r"\s+", " ", (name or "").strip().lower())
    if category == "medication":
        # Strip trailing strength/route tokens for grouping
        base = re.sub(r"\b\d+(\.\d+)?\s*(mg|mcg|g|ml|iu|units?)\b", "", cleaned).strip(" ,;-")
        if base in BRAND_TO_GENERIC:
            return BRAND_TO_GENERIC[base]
        for brand, generic in BRAND_TO_GENERIC.items():
            if brand in base.split():
                return generic
        return base or cleaned

    if category == "lab":
        if cleaned in LAB_ALIASES:
            return LAB_ALIASES[cleaned]
        for alias, canon in LAB_ALIASES.items():
            if alias in cleaned:
                return canon
        return cleaned

    if category == "allergy":
        if any(p in cleaned for p in ("no known drug allerg", "no known allerg", "nkda", "nka")):
            return "no known allergies"
        cleaned = re.sub(r"\ballergy\b", "", cleaned).strip(" :-")
        return cleaned or "allergy"

    return cleaned


def normalize_unit(unit: Optional[str]) -> Optional[str]:
    if not unit:
        return None
    u = re.sub(r"\s+", " ", unit.strip())
    return UNIT_ALIASES.get(u.lower(), u)


def normalize_date_and_precision(
    raw_date: Optional[str],
    precision: Optional[str],
) -> tuple[Optional[str], str]:
    valid_precisions = {"day", "month", "year", "unknown"}
    prec = precision if precision in valid_precisions else "unknown"
    if not raw_date:
        return None, "unknown"

    text = raw_date.strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        return text, prec if prec != "unknown" else "day"
    if re.fullmatch(r"\d{4}-\d{2}", text):
        return f"{text}-01", "month"
    if re.fullmatch(r"\d{4}", text):
        return f"{text}-01-01", "year"
    return None, "unknown"


def normalize_quote_text(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip().lower())

#!/usr/bin/env python3
"""
Second-Pass Indian Drug Formulary Matcher for Medistory.
Uses 253,973 Indian Medicine Catalog SKUs + IndicRxNorm-LexMap-15K (RxCUI)
with rapidfuzz fuzzy snapping and missing-dose safety routing:
  - Single-strength non-high-risk brands -> auto-suggest default strength
  - Multi-strength or high-risk drugs (insulin, glimepiride, warfarin, etc.) -> NEVER guess; flag one-tap strength picker
"""
import json
import pickle
import re
from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import pandas as pd
from rapidfuzz import fuzz, process

# Cross-platform: repo root is the parent of the scripts/ folder (works on Windows, macOS, Linux).
BASE_DIR = Path(__file__).resolve().parent.parent
CATALOG_CSV = BASE_DIR / "data" / "indian_medicine_catalog" / "updated_indian_medicine_data.csv"
INDIC_JSONL = BASE_DIR / "data" / "indic_rxnorm" / "raw" / "multilingual_rxnorm_normalization.jsonl"
CACHE_PKL = BASE_DIR / "prepared" / "formulary_index.pkl"

HIGH_RISK_KEYWORDS = {
    "insulin", "lantus", "novorapid", "humalog", "mixtard", "tresiba", "apact", "actrapid",
    "glimepiride", "glimy", "amaryl", "glycomet gp", "gliclazide", "glipizide", "metformin", "glycomet",
    "warfarin", "warf", "acitrom", "acenocoumarol", "apixaban", "rivaroxaban", "dabigatran",
    "digoxin", "lanoxin", "methotrexate", "folitrax",
    "levothyroxine", "thyronorm", "eltroxin", "thyrox",
    "lithium", "phenytoin", "eptoin", "carbamazepine", "tegretol",
    "heparin", "enoxaparin", "clexane",
}

FORM_WORDS = {
    "tablet", "tablets", "tab", "tabs", "capsule", "capsules", "cap", "caps",
    "syrup", "syr", "syp", "suspension", "susp", "injection", "inj", "solution",
    "drops", "drop", "cream", "ointment", "gel", "lotion", "inhaler", "mdi",
    "rotacap", "respules", "neb", "powder", "pwd", "sachet", "gargle", "mouthwash",
    "spray", "oral", "dt", "sr", "er", "xr", "cr", "pr", "mr", "dr", "md", "od",
    "strip", "bottle", "vial", "prefilled", "pen", "cartridge",
}

STRENGTH_RE = re.compile(
    r"\b(\d+(?:\.\d+)?\s*(?:/\s*\d+(?:\.\d+)?)?\s*(?:mg|mcg|g|gm|ml|iu|units|%|ug)(?:/\s*\d*\s*(?:ml|g))?)\b",
    re.IGNORECASE,
)
BARE_NUM_RE = re.compile(r"\b(\d+(?:\.\d+)?(?:/\d+(?:\.\d+)?)?)\b")
GP_COMBO_RE = re.compile(r"\b(gp\s*\d+(?:\.\d+)?|dsr|duo|forte|plus|ls|fx|lc|xp|xt|cd3|cv|am|h|ct|beta|m\d*)\b", re.IGNORECASE)


def _clean_text(s: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9\s/\.\-\+]", " ", str(s))
    return re.sub(r"\s+", " ", s).strip()


def _extract_strength_from_salt(salt: str) -> Optional[str]:
    if not salt or pd.isna(salt):
        return None
    matches = re.findall(r"\(([^)]+)\)", str(salt))
    if matches:
        return " + ".join(m.strip() for m in matches[:3])
    m = STRENGTH_RE.search(str(salt))
    return m.group(1).strip() if m else None


def _extract_strength_from_name(name: str) -> Optional[str]:
    m = STRENGTH_RE.search(name)
    if m:
        return re.sub(r"\s+", "", m.group(1).lower())
    return None


def _brand_stem(name: str) -> str:
    tokens = _clean_text(name).lower().split()
    kept = []
    for t in tokens:
        if t in FORM_WORDS:
            continue
        if re.fullmatch(r"\d+(?:\.\d+)?(?:mg|mcg|g|gm|ml|iu|%)?", t):
            continue
        kept.append(t)
    return " ".join(kept[:3]).strip()


def _normalize_search_key(name: str) -> str:
    s = _clean_text(name).lower().replace("-", " ")
    # separate letters and digits: gp2 -> gp 2, 650mg -> 650 mg
    s = re.sub(r"(?<=\d)(?=[a-z])|(?<=[a-z])(?=\d)", " ", s)
    drop = {"tablet", "tablets", "tab", "tabs", "capsule", "capsules", "cap", "caps",
            "syrup", "syr", "syp", "injection", "inj", "oral", "suspension", "susp",
            "mg", "mcg", "ml", "gm", "g", "iu", "pr", "sr", "er", "xr", "cr", "mr"}
    tokens = [t for t in s.split() if t not in drop]
    return " ".join(tokens).strip()


def build_index(force: bool = False) -> Dict[str, Any]:
    # Fast path: the prebuilt index is enough on its own; the raw data/ CSV/JSONL files are NOT needed.
    if CACHE_PKL.exists() and not force:
        try:
            with open(CACHE_PKL, "rb") as f:
                return pickle.load(f)
        except Exception as e:  # truncated/corrupt download
            raise RuntimeError(
                f"Could not load formulary index at {CACHE_PKL} ({type(e).__name__}: {e}). "
                "The file is probably incomplete: re-download formulary_index.pkl from the "
                "'Medistory-ML' Google Drive folder and replace it."
            ) from e

    if not CATALOG_CSV.exists():
        raise FileNotFoundError(
            f"Formulary index not found at: {CACHE_PKL}\n"
            "Fix: download 'formulary_index.pkl' (~38 MB) from the 'Medistory-ML' Google Drive folder, "
            f"create the folder {CACHE_PKL.parent} inside the medistory-ml project if needed, and put the file there. "
            "(The raw catalog CSV under data/ is not included in the repo, so the index cannot be rebuilt locally.)"
        )

    CACHE_PKL.parent.mkdir(parents=True, exist_ok=True)
    print("Building Indian Drug Formulary Index from 253k CSV + IndicRxNorm...")
    df = pd.read_csv(
        CATALOG_CSV,
        usecols=["name", "salt_composition", "short_composition1", "short_composition2", "price", "Is_discontinued", "manufacturer_name"],
        low_memory=False,
    )
    # Prefer active medicines
    df["active"] = df["Is_discontinued"].astype(str).str.lower().isin(["false", "0", "nan"])
    df = df.sort_values("active", ascending=False)

    # Load RxCUI mapping by ingredient from IndicRxNorm
    rxcui_by_ingredient: Dict[str, str] = {}
    if INDIC_JSONL.exists():
        with open(INDIC_JSONL, encoding="utf-8") as f:
            for line in f:
                try:
                    row = json.loads(line)
                    comp = json.loads(row.get("completion", "{}"))
                    ctx = json.loads(row.get("context", "{}"))
                    rxcui = comp.get("rxcui") or ctx.get("rxcui")
                    canon = str(comp.get("canonical_name", "")).lower()
                    if rxcui and canon:
                        # grab first word(s) before digits as ingredient heuristic
                        ing = re.split(r"\d", canon)[0].strip()
                        ing = re.sub(r"^(24 hr|12 hr)\s+", "", ing).strip()
                        if ing and len(ing) >= 4 and ing not in rxcui_by_ingredient:
                            rxcui_by_ingredient[ing] = str(rxcui)
                except Exception:
                    continue

    # Deduplicate SKU search keys (brand + strength) and aggregate strengths per brand stem
    sku_map: Dict[str, Dict[str, Any]] = {}
    stem_strengths: Dict[str, set] = defaultdict(set)
    stem_salts: Dict[str, str] = {}
    stem_canonical: Dict[str, str] = {}

    for row in df.itertuples(index=False):
        name = str(row.name).strip()
        if not name or name == "nan":
            continue
        salt = str(row.salt_composition).strip() if pd.notna(row.salt_composition) else ""
        if not salt:
            s1 = str(row.short_composition1).strip() if pd.notna(row.short_composition1) else ""
            s2 = str(row.short_composition2).strip() if pd.notna(row.short_composition2) else ""
            salt = " + ".join(x for x in [s1, s2] if x)
        strength = _extract_strength_from_name(name) or _extract_strength_from_salt(salt)
        skey = _normalize_search_key(name)
        stem = _brand_stem(name)

        if not skey:
            continue

        if skey not in sku_map:
            # Lookup rxcui from first salt word
            rxcui = None
            if salt:
                first_ing = re.split(r"[\(\+]", salt)[0].strip().lower()
                rxcui = rxcui_by_ingredient.get(first_ing)
            sku_map[skey] = {
                "canonical_name": name,
                "brand_stem": stem,
                "generic_salt": salt,
                "strength": strength,
                "price_inr": float(row.price) if pd.notna(row.price) else None,
                "rxcui": rxcui,
            }

        if stem:
            if strength:
                stem_strengths[stem].add(strength)
            if stem not in stem_salts and salt:
                stem_salts[stem] = salt
            if stem not in stem_canonical:
                stem_canonical[stem] = name

    # Curated top Indian clinical aliases so very common Indian Rx abbreviations resolve cleanly
    curated_aliases = {
        "dolo 650": "dolo 650",
        "dolo": "dolo 650",
        "telma 40": "telma 40",
        "telma 20": "telma 20",
        "telma 80": "telma 80",
        "glycomet gp 2": "glycomet gp 2",
        "glycomet gp2": "glycomet gp 2",
        "glycomet gp 1": "glycomet gp 1",
        "glycomet gp1": "glycomet gp 1",
        "pan dsr": "pan dsr",
        "pan d": "pan d",
        "pan 40": "pan 40",
        "azithral 500": "azithral 500",
        "augmentin 625": "augmentin 625 duo",
        "montair lc": "montair lc",
        "montair fx": "montair fx",
        "ecosprin 75": "ecosprin 75",
        "atorva 10": "atorva 10",
        "atorva 20": "atorva 20",
        "thyronorm 50": "thyronorm 50mcg",
        "thyronorm 25": "thyronorm 25mcg",
        "lantus solostar": "lantus solostar 100iu/ml",
    }

    # Pre-bucket keys by first 2 characters + keep full key list for fast rapidfuzz
    all_keys = list(sku_map.keys())
    all_stems = list(stem_canonical.keys())
    index = {
        "sku_map": sku_map,
        "all_keys": all_keys,
        "stem_strengths": {k: sorted(list(v))[:10] for k, v in stem_strengths.items()},
        "stem_salts": stem_salts,
        "stem_canonical": stem_canonical,
        "all_stems": all_stems,
        "curated_aliases": curated_aliases,
        "rxcui_count": len(rxcui_by_ingredient),
    }
    with open(CACHE_PKL, "wb") as f:
        pickle.dump(index, f)
    print(f"Saved formulary index: {len(all_keys):,} unique SKUs, {len(all_stems):,} brand stems, {len(rxcui_by_ingredient):,} RxCUI ingredients.")
    return index



# ---------------------------------------------------------------------------
# v2 upgrade: conservative snapping + phonetic fallback + brand-strength check
# ---------------------------------------------------------------------------
import difflib

# Leading prescription shorthand ("T.", "Tab.", "Syp", "Inj.", "Cap") and trailing form words.
_LEADING_FORM_RE = re.compile(
    r"^\s*(?:t|tab|tabs|tablet|cap|caps|capsule|syp|syr|syrup|inj|injection|inh|inhaler|sachet|susp|drops?|oint|gel|cream|lotion)\.?\s+",
    re.IGNORECASE,
)
_TRAILING_FORM_WORDS = {
    "tablet", "tablets", "tab", "tabs", "capsule", "capsules", "cap", "caps", "syrup", "syr", "syp",
    "suspension", "susp", "injection", "inj", "solution", "drops", "drop", "cream", "ointment", "gel",
    "lotion", "inhaler", "mdi", "respules", "powder", "sachet", "gargle", "mouthwash", "spray", "oral",
}
_FORM_FAMILY = {
    "tablet": "solid", "tablets": "solid", "tab": "solid", "tabs": "solid", "t": "solid",
    "capsule": "solid", "capsules": "solid", "cap": "solid", "caps": "solid",
    "syrup": "liquid", "syr": "liquid", "syp": "liquid", "suspension": "liquid", "susp": "liquid", "oral": "liquid",
    "drops": "drops", "drop": "drops",
    "injection": "injection", "inj": "injection",
    "inhaler": "inhaler", "mdi": "inhaler", "respules": "inhaler", "rotacap": "inhaler",
    "gel": "topical", "cream": "topical", "ointment": "topical", "lotion": "topical", "jelly": "topical", "emulgel": "topical",
    "gargle": "gargle", "mouthwash": "gargle",
    "sachet": "sachet",
}
# Words that mark a different product variant when they appear in the catalog name but not in the prescription.
_VARIANT_TOKENS = {
    "m", "d", "dsr", "sr", "pr", "mr", "er", "xr", "cr", "xl", "od", "ls", "fx", "lc", "xp", "xt", "cv", "am", "h",
    "ct", "at", "tg", "plus", "forte", "duo", "kid", "kids", "infant", "paed", "ds", "advance", "cold", "beta",
    "spas", "p", "sp", "a", "l", "r", "f", "n", "nt", "oz", "gm", "gp", "g", "md", "dt", "lb", "dx", "total",
}

# Very common Indian brands/generics that are missing as standalone stems in the 253k catalog.
COMMON_INDIAN_BRANDS = {
    "lumia", "aqsusten", "dolo", "crocin", "rantac", "allegra", "nexito", "telma", "pan dsr", "pan d", "glycomet",
    "glycomet gp", "calpol", "combiflam", "ecosprin", "shelcal", "becosules", "limcee", "zincovit", "digene",
    "gelusil", "mucaine", "omez", "pantocid", "augmentin", "azithral", "monocef", "taxim", "ascoril", "benadryl",
    "sinarest", "vicks", "betadine", "volini", "moov", "iodex", "neurobion", "becosule", "liv 52", "liv52",
    "himalaya", "strepsils", "eno", "pudin hara", "lacto calamine", "boroline", "dettol", "thyronorm", "eltroxin",
    "glycomet gp1", "glycomet gp2", "janumet", "galvus", "istamet", "amaryl", "glimy", "lantus", "mixtard",
    "montair", "montair lc", "montair fx", "levolin", "foracort", "budecort", "seroflo", "asthalin", "deriphyllin",
    "atarax", "avil", "cetrizine", "cetirizine", "okacet", "altraday", "zerodol", "zerodol p", "zerodol sp",
    "hifenac", "voveran", "dynapar", "meftal", "meftal spas", "cyclopam", "drotin", "buscopan", "ondem", "emeset",
    "vomikind", "domstal", "perinorm", "dulcolax", "cremaffin", "duphalac", "lomotil", "sporlac", "bifilac",
    "enterogermina", "electral", "ors", "folvite", "orofer", "autrin", "dexorange", "shelcal 500", "uprise d3",
    "calcirol", "tayo", "gemer", "zoryl", "januvia", "trajenta", "forxiga", "jardiance", "istavel", "gluconorm",
    "amlodac", "amlokind", "stamlo", "telmikind", "losar", "losartan", "aten", "concor", "met xl", "nebicard",
    "clopitab", "deplatt", "atorva", "storvas", "rosuvas", "tonact", "lipikind", "ecosprin av", "clopilet",
    "warfarin", "acitrom", "nexpro", "rabium", "razo", "rablet", "pan", "pantop", "omez d", "ganaton", "librax",
    "nexito plus", "lonazep", "petril", "alprax", "restyl", "etizola", "pregabalin", "gabapin", "lyrica",
    "maxgalin", "nurokind", "rejunex", "methycobal", "optineuron", "supradyn", "a to z", "revital", "becosules z",
}


def _soundex(word: str) -> str:
    word = re.sub(r"[^a-z]", "", word.lower())
    if not word:
        return ""
    codes = {**dict.fromkeys("bfpv", "1"), **dict.fromkeys("cgjkqsxz", "2"), **dict.fromkeys("dt", "3"),
             "l": "4", **dict.fromkeys("mn", "5"), "r": "6"}
    first = word[0]
    out = first.upper()
    prev = codes.get(first, "")
    for ch in word[1:]:
        c = codes.get(ch, "")
        if c and c != prev:
            out += c
        if ch not in "hw":
            prev = c
        if len(out) == 4:
            break
    return (out + "000")[:4]


def _dmetaphone(word: str) -> str:
    """Compact Double-Metaphone-style primary code (pure Python)."""
    w = re.sub(r"[^a-z]", "", word.lower())
    if not w:
        return ""
    w = w.replace("ph", "f").replace("ck", "k").replace("cq", "k").replace("q", "k").replace("x", "ks")
    w = w.replace("wr", "r").replace("kn", "n").replace("gn", "n").replace("wh", "w")
    w = w.replace("sch", "sk").replace("sh", "x").replace("ch", "x").replace("th", "0").replace("gh", "")
    w = re.sub(r"c(?=[eiy])", "s", w).replace("c", "k")
    w = w.replace("z", "s").replace("v", "f").replace("w", "f").replace("j", "j")
    w = re.sub(r"[aeiouy]", "", w[0]) .join([w[0], ""]) if False else w[0] + re.sub(r"[aeiouyhw]", "", w[1:])
    out = []
    for ch in w:
        if not out or out[-1] != ch:
            out.append(ch)
    return "".join(out)


def _ratio(a: str, b: str) -> float:
    return difflib.SequenceMatcher(None, a, b).ratio() * 100.0


def _compact(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", str(s).lower())


def _split_name_parts(raw: str) -> Dict[str, Any]:
    """Split an OCR drug string into leading form, core name tokens, and form family."""
    s = str(raw or "").strip()
    lead_form = None
    m = _LEADING_FORM_RE.match(s)
    if m:
        lead_form = m.group(0).strip().rstrip(".").lower()
        s = s[m.end():]
    s = _clean_text(s).lower().replace("-", " ")
    s = re.sub(r"(?<=\d)(?=[a-z])|(?<=[a-z])(?=\d)", " ", s)
    toks = s.split()
    forms = set()
    if lead_form and lead_form in _FORM_FAMILY:
        forms.add(_FORM_FAMILY[lead_form])
    core = []
    for t in toks:
        if t in _TRAILING_FORM_WORDS and core:
            if t in _FORM_FAMILY:
                forms.add(_FORM_FAMILY[t])
            continue
        core.append(t)
    return {"core_tokens": core, "core": " ".join(core), "forms": forms, "lead_form": lead_form}


def _catalog_forms(name: str) -> set:
    forms = set()
    for t in _clean_text(name).lower().split():
        if t in _FORM_FAMILY:
            forms.add(_FORM_FAMILY[t])
    return forms


def _strip_catalog_form_suffix(name: str) -> str:
    toks = str(name or "").split()
    while len(toks) > 1 and toks[-1].lower().strip("().") in (_TRAILING_FORM_WORDS | {"sr", "pr", "mr", "er", "xr", "cr", "dr"}):
        toks.pop()
    return " ".join(toks)


def _numbers(s: Optional[str]) -> List[float]:
    if not s:
        return []
    t = str(s).lower().replace(",", "")
    vals = []
    for m in re.finditer(r"(\d+(?:\.\d+)?)\s*(k)?", t):
        v = float(m.group(1))
        if m.group(2):
            v *= 1000.0
        vals.append(v)
    return vals


# ---------------------------------------------------------------------------
# SKU-strength polish (v2.1): pick the SKU of a multi-SKU brand whose strength
# matches the strength written on the prescription, including "combined" brand
# numbers such as Augmentin 625 == Amoxycillin 500mg + Clavulanic Acid 125mg.
# ---------------------------------------------------------------------------
_QTY_RE = re.compile(
    r"(\d+(?:\.\d+)?)\s*(k\b|mcg|µg|ug|mg|gm|gms|g|ml|iu|units?|u\b|%)?",
    re.IGNORECASE,
)
_UNIT_FAMILY = {
    "mcg": ("mass", 0.001), "µg": ("mass", 0.001), "ug": ("mass", 0.001),
    "mg": ("mass", 1.0), "g": ("mass", 1000.0), "gm": ("mass", 1000.0), "gms": ("mass", 1000.0),
    "iu": ("iu", 1.0), "unit": ("iu", 1.0), "units": ("iu", 1.0), "u": ("iu", 1.0), "k": ("iu", 1000.0),
    "%": ("pct", 1.0),
}
_NAME_NUM_RE = re.compile(r"(?<![\d.])(\d+(?:\.\d+)?)\s*(k\b|mcg|mg|gm|g|iu)?(?![\d])", re.IGNORECASE)


def _quantities(text: Optional[str]) -> List[Tuple[float, Optional[str], Optional[str], float]]:
    """Return [(value_in_base_unit, family, raw_unit, raw_value)] for every strength number.
    Concentration denominators are skipped: "457mg/5ml" -> [457mg], "100mg/ml" -> [100mg]."""
    if text is None:
        return []
    t = str(text).lower().replace(",", "")
    out = []
    for m in _QTY_RE.finditer(t):
        v = float(m.group(1))
        u = (m.group(2) or "").lower() or None
        before = t[:m.start()].rstrip()
        if before.endswith("/") and u in {"ml", "g", "gm"}:
            continue  # denominator of a concentration
        if u and u in _UNIT_FAMILY:
            fam, mult = _UNIT_FAMILY[u]
            out.append((v * mult, fam, u, v))
        else:
            out.append((v, None, u, v))
    return out


def _close(a: float, b: float) -> bool:
    return abs(a - b) <= 0.01 * max(abs(a), abs(b), 1e-9)


def _units_compatible(qf: Optional[str], sf: Optional[str]) -> bool:
    # A bare number written on a prescription (e.g. "Cabgolin 0.25", "Thyronorm 50") has no unit.
    return qf is None or sf is None or qf == sf


def _qty_equal(a, b) -> bool:
    """Compare (base_value, family, raw_unit, raw_value). If either side has no unit, compare the
    numbers as written (Thyronorm "50" == 50mcg); otherwise compare base units (0.05mg == 50mcg)."""
    if a[1] is None or b[1] is None:
        return _close(a[3], b[3])
    return a[1] == b[1] and _close(a[0], b[0])


def _sku_name_numbers(name: str) -> List[Tuple[float, Optional[str], Optional[str]]]:
    out = []
    for m in _NAME_NUM_RE.finditer(str(name).lower()):
        v = float(m.group(1))
        u = (m.group(2) or "").lower() or None
        if u == "k":
            out.append((v * 1000.0, "iu", "k"))
        elif u and u in _UNIT_FAMILY:
            fam, mult = _UNIT_FAMILY[u]
            out.append((v * mult, fam, u))
        else:
            out.append((v, None, None))
    return [(bv, fam, u, float(m.group(1))) for (bv, fam, u), m in zip(out, _NAME_NUM_RE.finditer(str(name).lower()))]


def _strength_matches_sku(written, sku_components, sku_name_numbers) -> Optional[str]:
    """'exact' if the written strength equals the SKU strength (single value or component-wise),
    'combined' if one written number equals the sum of the SKU's salt components
    (Augmentin 625 = 500 + 125) or a strength number printed in the SKU name, else None."""
    if not written or not sku_components:
        return None
    if len(written) == 1:
        w = written[0]
        if len(sku_components) == 1:
            return "exact" if _qty_equal(w, sku_components[0]) else None
        for comp in sku_components:
            if _qty_equal(w, comp):
                return "exact"
        fams = {c[1] for c in sku_components if c[1]}
        if len(fams) <= 1:
            total = sum(c[0] for c in sku_components)
            raw_total = sum(c[3] for c in sku_components)
            sfam = next(iter(fams)) if fams else None
            if _qty_equal(w, (total, sfam, None, raw_total)):
                return "combined"
        for nn in sku_name_numbers:
            if _qty_equal(w, nn):
                return "combined"
        return None
    # Multi-part written strength, e.g. "500mg + 125mg" or "500/125"
    if len(written) == len(sku_components):
        ws = sorted(written, key=lambda x: x[0])
        ss = sorted(sku_components, key=lambda x: x[0])
        if all(_qty_equal(a, b) for a, b in zip(ws, ss)):
            return "exact"
    return None


_COUNT_STRENGTH_RE = re.compile(r"\b\d+(?:\.\d+)?\s*(?:tabs?|tablets?|caps?|capsules?|tsp|teaspoons?|drops?|puffs?|sachets?)\b")

class FormularyMatcher:
    def __init__(self, index: Optional[Dict[str, Any]] = None):
        self.index = index if index is not None else build_index()
        self.sku_map = self.index["sku_map"]
        self.all_keys = self.index["all_keys"]
        self.stem_strengths = self.index["stem_strengths"]
        self.stem_salts = self.index["stem_salts"]
        self.stem_canonical = self.index["stem_canonical"]
        self.all_stems = self.index["all_stems"]

    def _is_high_risk(self, text: str, salt: str = "") -> bool:
        blob = f"{text} {salt}".lower()
        return any(kw in blob for kw in HIGH_RISK_KEYWORDS)

    def _match_v1(self, raw_drug_text: str, provided_strength: Optional[str] = None) -> Dict[str, Any]:
        cleaned = _normalize_search_key(raw_drug_text)
        # Separate gp2 -> gp 2 for better matching
        cleaned = re.sub(r"\bgp(\d)", r"gp \1", cleaned)
        if not cleaned:
            return {
                "raw_input": raw_drug_text,
                "matched": False,
                "canonical_brand": None,
                "generic_salt": None,
                "rxcui": None,
                "match_score": 0.0,
                "strength": provided_strength,
                "dose_action": "require_manual_review",
                "strength_options": [],
                "high_risk": False,
                "verification_tray": True,
            }

        # Detect if user/OCR provided a strength in raw text or provided_strength
        explicit_strength = provided_strength or _extract_strength_from_name(raw_drug_text)
        has_bare_num = bool(BARE_NUM_RE.search(cleaned))

        # Exact hit first
        if cleaned in self.sku_map:
            hit_key, score = cleaned, 100.0
        else:
            # Fast fuzzy search on SKU keys with popular Indian OPD brand tie-breaking
            TOP_BRANDS = {"telma", "dolo", "pan", "glycomet", "azithral", "augmentin", "montair", "ecosprin",
                          "atorva", "thyronorm", "lantus", "glimy", "amaryl", "shelcal", "crocin", "calpol",
                          "allegra", "levolin", "clopilet", "stamlo", "amlokind", "metxl", "concor", "janumet",
                          "galvus", "forxiga", "jardiance", "rosuvas", "crestor", "pantocid", "razo", "omez",
                          "moxikind", "taxim", "cepodem", "ciplox", "monocef", "zerodol", "combiflam", "meftal"}
            candidates = process.extract(cleaned, self.all_keys, scorer=fuzz.QRatio, score_cutoff=68, limit=8)
            res = None
            if candidates:
                best_score = candidates[0][1]
                # Prefer popular Indian brand if within 1.5 points of top fuzzy score
                res = candidates[0]
                for cand in candidates:
                    if cand[1] >= best_score - 1.5:
                        first_tok = cand[0].split()[0] if cand[0] else ""
                        if first_tok in TOP_BRANDS:
                            res = cand
                            break
            if res is None:
                res_stem = process.extractOne(cleaned, self.all_stems, scorer=fuzz.QRatio, score_cutoff=68)
                if res_stem is None:
                    return {
                        "raw_input": raw_drug_text,
                        "matched": False,
                        "canonical_brand": None,
                        "generic_salt": None,
                        "rxcui": None,
                        "match_score": 0.0,
                        "strength": explicit_strength,
                        "dose_action": "require_manual_review",
                        "strength_options": [],
                        "high_risk": self._is_high_risk(raw_drug_text),
                        "verification_tray": True,
                    }
                stem_key, score, _ = res_stem
                canon = self.stem_canonical[stem_key]
                salt = self.stem_salts.get(stem_key, "")
                options = self.stem_strengths.get(stem_key, [])
                high_risk = self._is_high_risk(canon, salt)
                return self._apply_dose_policy(
                    raw_drug_text, canon, stem_key, salt, None, score, explicit_strength, has_bare_num, options, high_risk
                )
            hit_key, score, _ = res

        sku = self.sku_map[hit_key]
        stem = sku["brand_stem"]
        options = self.stem_strengths.get(stem, [])
        high_risk = self._is_high_risk(sku["canonical_name"], sku["generic_salt"])

        # If raw input had NO strength and NO bare number, do NOT silently inherit SKU strength if multi-strength or high-risk
        if not explicit_strength and not has_bare_num:
            return self._apply_dose_policy(
                raw_drug_text, sku["canonical_name"], stem, sku["generic_salt"], sku["rxcui"],
                score, None, False, options, high_risk, single_sku_strength=sku["strength"]
            )

        resolved_strength = explicit_strength or sku["strength"]
        needs_tray = (score < 86.0) or (high_risk and not explicit_strength and not has_bare_num)
        return {
            "raw_input": raw_drug_text,
            "matched": True,
            "canonical_brand": sku["canonical_name"],
            "generic_salt": sku["generic_salt"],
            "rxcui": sku["rxcui"],
            "match_score": round(float(score), 1),
            "strength": resolved_strength,
            "dose_action": "verified_from_rx" if not needs_tray else "confirm_ocr_match",
            "strength_options": options[:6],
            "high_risk": high_risk,
            "verification_tray": needs_tray,
        }


    # ---------------- v2 helpers ----------------
    def _build_v2_lookups(self) -> None:
        self._stem_by_compact: Dict[str, str] = {}
        for s in self.all_stems:
            c = _compact(s)
            if c and c not in self._stem_by_compact:
                self._stem_by_compact[c] = s
        self._sku_by_compact: Dict[str, str] = {}
        for k in self.all_keys:
            c = _compact(k)
            if c and c not in self._sku_by_compact:
                self._sku_by_compact[c] = k
        self._common_compact = {_compact(b) for b in COMMON_INDIAN_BRANDS}
        self._phonetic_buckets: Dict[str, List[str]] = defaultdict(list)
        for s in self.all_stems:
            first = _compact(s.split()[0]) if s.split() else ""
            if len(first) >= 4:
                self._phonetic_buckets[_dmetaphone(first)].append(s)
        self._phonetic_bucket_keys = list(self._phonetic_buckets.keys())

    def _ensure_v2(self) -> None:
        if not hasattr(self, "_stem_by_compact"):
            self._build_v2_lookups()

    def _lookup_known_brand(self, core_tokens: List[str]) -> Optional[str]:
        """Return the catalog stem if the core name is itself a known Indian brand (exact membership)."""
        if not core_tokens:
            return None
        variants = [" ".join(core_tokens)]
        # Drop trailing strength numbers/units: "telma 40", "dolo 650 mg", "rantac 150"
        trimmed = list(core_tokens)
        while len(trimmed) > 1 and re.fullmatch(r"\d+(?:\.\d+)?|mg|mcg|ml|gm|g|iu|k|%|units?", trimmed[-1]):
            trimmed.pop()
        variants.append(" ".join(trimmed))
        # Drop trailing form words left in core ("betadine gargle" keeps gargle -> try without it)
        no_form = [t for t in trimmed if t not in _TRAILING_FORM_WORDS and t not in _FORM_FAMILY]
        if no_form:
            variants.append(" ".join(no_form))
        for v in variants:
            c = _compact(v)
            if not c:
                continue
            if c in self._stem_by_compact:
                return self._stem_by_compact[c]
            if c in self._common_compact:
                return v
            if c in self._sku_by_compact:
                sku = self.sku_map[self._sku_by_compact[c]]
                return sku.get("brand_stem") or v
        # Brand followed only by a strength inside the catalog stem, e.g. "lantus solostar" -> "lantus solostar 100iu/ml"
        c = _compact(" ".join(trimmed))
        if len(c) >= 6:
            for cs, stem in self._stem_by_compact.items():
                if cs.startswith(c) and re.fullmatch(r"\d.*", cs[len(c):] or "x"):
                    return stem
        return None

    def _stem_options(self, stem: str) -> List[str]:
        opts = self.stem_strengths.get(stem)
        if opts is None:
            alt = self._stem_by_compact.get(_compact(stem))
            opts = self.stem_strengths.get(alt, []) if alt else []
        return [o for o in (opts or []) if o and str(o).strip().upper() not in {"NA", "NA + NA"}]

    def check_brand_strength_consistency(self, stem: Optional[str], strength: Optional[str]) -> Dict[str, Any]:
        """Flag strengths that are impossible for the brand (e.g. Telma 650mg) -> Verification Tray."""
        if not stem or not strength:
            return {"checked": False, "consistent": True, "valid_strengths": []}
        st = str(strength).lower()
        if re.search(r"\b(tabs?|tablets?|caps?|capsules?|drops?|ml|tsp|units?)\b", st) and not re.search(r"\d\s*(mg|mcg|gm|g|iu|%)", st):
            return {"checked": False, "consistent": True, "valid_strengths": []}
        opts = self._stem_options(stem)
        given = _numbers(st)
        if not opts or not given:
            return {"checked": False, "consistent": True, "valid_strengths": opts}
        valid_nums = set()
        for o in opts:
            valid_nums.update(_numbers(o))
        if not valid_nums:
            return {"checked": False, "consistent": True, "valid_strengths": opts}
        # 'k' notation (60K = 60000 IU) and gm<->mg equivalence
        expanded = set(given)
        for g in given:
            expanded.update({g * 1000.0, g / 1000.0})
        ok = any(any(abs(g - v) <= 0.01 * max(1.0, v) for v in valid_nums) for g in expanded)
        # Strength embedded in the brand name itself (e.g. Dolo 650) counts as valid
        ok = ok or any(any(abs(g - v) <= 0.01 * max(1.0, v) for v in _numbers(stem)) for g in expanded)
        return {"checked": True, "consistent": bool(ok), "valid_strengths": opts[:8]}

    def _phonetic_candidates(self, core: str, limit: int = 6) -> List[Tuple[str, float]]:
        self._ensure_v2()
        first = _compact(core.split()[0]) if core.split() else ""
        if len(first) < 4:
            return []
        code = _dmetaphone(first)
        pool = list(self._phonetic_buckets.get(code, []))
        if not pool:
            close = difflib.get_close_matches(code, self._phonetic_bucket_keys, n=3, cutoff=0.8)
            for c in close:
                pool.extend(self._phonetic_buckets[c])
        scored = []
        for stem in pool:
            sfirst = _compact(stem.split()[0])
            sim = _ratio(_compact(core), _compact(stem))
            if _soundex(first) == _soundex(sfirst):
                sim += 3.0
            scored.append((stem, min(sim, 100.0)))
        scored.sort(key=lambda x: -x[1])
        return scored[:limit]

    def _snap_is_safe(self, raw: str, candidate: str, score: float, phonetic: bool = False) -> Tuple[bool, str]:
        parts = _split_name_parts(raw)
        core = parts["core"]
        cand_clean = _strip_catalog_form_suffix(candidate).lower().replace("-", " ")
        cand_tokens = _clean_text(cand_clean).lower().split()
        core_tokens = parts["core_tokens"]
        if not core_tokens or not cand_tokens:
            return False, "empty"
        # Cross-formulation swap guard (e.g. tablet -> injection / syrup)
        qf, cf = parts["forms"], _catalog_forms(candidate)
        if qf and cf and not (qf & cf):
            return False, "cross_formulation"
        # Do not add variant/strength suffixes that were not written (Allegra -> Allegra-M, Nexito -> Nexito 5)
        core_set = set(core_tokens)
        extra = [t for t in cand_tokens if t not in core_set]
        for t in extra:
            if t in _VARIANT_TOKENS or re.fullmatch(r"\d+(?:\.\d+)?(?:mg|mcg|ml|gm|g|iu|k)?", t):
                # allow if the number was written in the raw text
                if re.fullmatch(r"\d+(?:\.\d+)?(?:mg|mcg|ml|gm|g|iu|k)?", t) and re.sub(r"[a-z%]", "", t) in _compact(raw):
                    continue
                return False, "adds_variant_or_strength"
        # Token-structure guard: a snap may only fix spelling inside tokens. It must not drop a
        # written token (Ambrolite S -> Ambrolite, Flexon-MR -> Flexon) or add a new word
        # (Calcimax -> Calcimax ISO, Nasivion Paed Nasal -> Nasivion Care Nasal).
        def _sig(tokens):
            return [t for t in tokens if t not in _TRAILING_FORM_WORDS and t not in {"sr", "pr", "mr", "er", "xr", "cr"} or t in _VARIANT_TOKENS]
        q_sig = [t for t in core_tokens if t not in _TRAILING_FORM_WORDS]
        c_sig = [t for t in cand_tokens if t not in _TRAILING_FORM_WORDS]
        if len(q_sig) != len(c_sig):
            return False, "token_count_changed"
        for qt, ct in zip(q_sig, c_sig):
            if qt == ct:
                continue
            if _compact(qt) == _compact(ct):
                continue
            # variant letters (s, m, d ...) must be preserved exactly
            if qt in _VARIANT_TOKENS or ct in _VARIANT_TOKENS:
                return False, "variant_token_changed"
            qc, cc = _compact(qt), _compact(ct)
            if len(qc) <= 5 and qc != cc:
                # allow a single internal-letter OCR confusion (Tebma -> Telma); reject changes to the
                # first/last letter or length (Celin -> Clin), which usually mean a different brand
                internal_sub = (len(qc) == len(cc) and len(qc) >= 4 and qc[0] == cc[0] and qc[-1] == cc[-1]
                                and sum(1 for x, y in zip(qc, cc) if x != y) == 1)
                if not internal_sub:
                    return False, "short_token_changed"
            if _ratio(qc, cc) < 80.0:
                return False, "token_spelling_too_different"
            # Same-length tokens that differ only in the final letter are usually distinct brands
            # (Spasmin vs Spasmid), so keep the model's reading and let the doctor confirm.
            if len(qc) == len(cc) and qc[:-1] == cc[:-1] and qc != cc:
                return False, "final_letter_substitution"
        # First letter must agree for OCR confusions; prefix of the brand must be close
        if _compact(core_tokens[0])[:1] != _compact(cand_tokens[0])[:1]:
            return False, "first_letter_mismatch"
        sim = _ratio(_compact(core), _compact(" ".join(cand_tokens)))
        first_sim = _ratio(_compact(core_tokens[0]), _compact(cand_tokens[0]))
        if len(_compact(core_tokens[0])) <= 5:
            need_first, need_sim = 80.0, 80.0
        else:
            need_first, need_sim = 84.0, 84.0
        if phonetic:
            need_first -= 4.0
        if first_sim < need_first or (sim < need_sim and score < 92.0):
            return False, f"low_similarity(first={first_sim:.0f},full={sim:.0f})"
        if score < 84.0 and not phonetic:
            return False, "low_score"
        return True, "ok"

    def _apply_dose_policy(
        self,
        raw_input: str,
        canonical_brand: str,
        stem: str,
        salt: str,
        rxcui: Optional[str],
        score: float,
        explicit_strength: Optional[str],
        has_bare_num: bool,
        options: List[str],
        high_risk: bool,
        single_sku_strength: Optional[str] = None,
    ) -> Dict[str, Any]:
        # Missing-dose safety rule: NEVER guess for high-risk or multi-strength drugs!
        if high_risk or len(options) > 1:
            return {
                "raw_input": raw_input,
                "matched": True,
                "canonical_brand": canonical_brand,
                "generic_salt": salt,
                "rxcui": rxcui,
                "match_score": round(float(score), 1),
                "strength": None,  # NEVER GUESS
                "dose_action": "require_one_tap_picker",
                "strength_options": options[:8],
                "high_risk": high_risk,
                "verification_tray": True,
            }
        # Single-strength non-high-risk drug -> auto-suggest default strength
        suggested = options[0] if options else single_sku_strength
        return {
            "raw_input": raw_input,
            "matched": True,
            "canonical_brand": canonical_brand,
            "generic_salt": salt,
            "rxcui": rxcui,
            "match_score": round(float(score), 1),
            "strength": suggested,
            "dose_action": "auto_suggest_single_strength",
            "strength_options": options[:4],
            "high_risk": False,
            "verification_tray": score < 86.0,
        }




    def match(self, raw_drug_text: str, provided_strength: Optional[str] = None) -> Dict[str, Any]:
        """v2 conservative formulary match.

        1) If the predicted brand is itself a known Indian brand (exact stem membership), keep the
           model's clean name and never snap to a look-alike variant/formulation.
        2) Otherwise snap only when the candidate is very similar, keeps the first letter, does not
           change dosage form, and does not add variant/strength suffixes that were not written.
        3) Phonetic (Double-Metaphone-style + Soundex) fallback for handwriting misspellings.
        4) Brand-strength consistency check flags impossible strengths to the Verification Tray.
        """
        self._ensure_v2()
        raw = "" if raw_drug_text is None else str(raw_drug_text)
        parts = _split_name_parts(raw)
        core_tokens = parts["core_tokens"]
        explicit_strength = provided_strength or _extract_strength_from_name(raw)

        known_stem = self._lookup_known_brand(core_tokens)
        if known_stem is not None:
            stem_key = known_stem if known_stem in self.stem_strengths else self._stem_by_compact.get(_compact(known_stem), known_stem)
            salt = self.stem_salts.get(stem_key, "") or self.stem_salts.get(known_stem, "")
            options = self._stem_options(stem_key)
            high_risk = self._is_high_risk(raw, salt) or self._is_high_risk(known_stem, salt)
            clean_name = raw.strip()  # keep the model's own written name exactly
            rxcui = None
            res: Dict[str, Any]
            if explicit_strength or any(re.fullmatch(r"\d+(?:\.\d+)?", t) for t in core_tokens):
                bare = None
                if not explicit_strength:
                    nums = [t for t in core_tokens if re.fullmatch(r"\d+(?:\.\d+)?", t)]
                    bare = nums[-1] if nums else None
                res = {
                    "raw_input": raw_drug_text,
                    "matched": True,
                    "canonical_brand": clean_name,
                    "generic_salt": salt or None,
                    "rxcui": rxcui,
                    "match_score": 100.0,
                    "strength": explicit_strength or bare,
                    "dose_action": "verified_from_rx",
                    "strength_options": options[:6],
                    "high_risk": high_risk,
                    "verification_tray": False,
                }
            else:
                res = self._apply_dose_policy(
                    raw_drug_text, clean_name, stem_key, salt, rxcui, 100.0, None, False, options, high_risk,
                )
                res["canonical_brand"] = clean_name
            res["match_method"] = "exact_known_brand"
            res["formulary_stem"] = stem_key
            return self._attach_strength_check(res, stem_key, provided_strength or explicit_strength)

        # Not a known brand: run legacy fuzzy matcher, then apply conservative acceptance rules.
        legacy = self._match_v1(raw_drug_text, provided_strength=provided_strength)
        accepted = False
        reason = "no_legacy_match"
        if legacy.get("matched") and legacy.get("canonical_brand"):
            accepted, reason = self._snap_is_safe(raw, legacy["canonical_brand"], float(legacy.get("match_score") or 0.0))
        if accepted:
            legacy["canonical_brand"] = _strip_catalog_form_suffix(legacy["canonical_brand"])
            legacy["match_method"] = "fuzzy_snap"
            stem_key = _brand_stem(legacy["canonical_brand"])
            return self._attach_strength_check(legacy, stem_key, provided_strength or explicit_strength)

        # Phonetic fallback: only RECORD phonetic candidates for the Verification Tray; never rename
        # automatically (cached MIRAGE re-score showed phonetic renames such as Celin -> Cylin hurt accuracy).
        phonetic_suggestions = [{"stem": st, "similarity": round(float(sm), 1)} for st, sm in self._phonetic_candidates(parts["core"], limit=3)]
        best_ph = None
        if False:  # automatic phonetic renaming disabled in v2
            for stem, sim in self._phonetic_candidates(parts["core"]):
                ok, why = self._snap_is_safe(raw, self.stem_canonical.get(stem, stem), sim, phonetic=True)
                if ok and sim >= 80.0:
                    best_ph = (stem, sim)
                    break
        if best_ph is not None:
            stem, sim = best_ph
            canon = _strip_catalog_form_suffix(self.stem_canonical.get(stem, stem))
            salt = self.stem_salts.get(stem, "")
            options = self._stem_options(stem)
            high_risk = self._is_high_risk(canon, salt)
            has_bare = bool(BARE_NUM_RE.search(parts["core"]))
            if not explicit_strength and not has_bare:
                res = self._apply_dose_policy(raw_drug_text, canon, stem, salt, None, sim, None, False, options, high_risk)
            else:
                res = {
                    "raw_input": raw_drug_text, "matched": True, "canonical_brand": canon, "generic_salt": salt or None,
                    "rxcui": None, "match_score": round(float(sim), 1), "strength": explicit_strength,
                    "dose_action": "verified_from_rx" if sim >= 86.0 else "confirm_ocr_match",
                    "strength_options": options[:6], "high_risk": high_risk, "verification_tray": sim < 86.0,
                }
            res["match_method"] = "phonetic_snap"
            return self._attach_strength_check(res, stem, provided_strength or explicit_strength)

        # Unsafe or no snap: keep the model's own name; route to Verification Tray for doctor review.
        keep_name = raw.strip()
        res = {
            "raw_input": raw_drug_text,
            "matched": False,
            "canonical_brand": keep_name or None,
            "generic_salt": None,
            "rxcui": None,
            "match_score": round(float(legacy.get("match_score") or 0.0), 1) if legacy.get("matched") else 0.0,
            "strength": explicit_strength,
            "dose_action": "require_manual_review",
            "strength_options": [],
            "high_risk": self._is_high_risk(raw),
            "verification_tray": True,
            "match_method": "kept_model_name",
            "snap_rejected_reason": reason,
            "rejected_candidate": legacy.get("canonical_brand") if legacy.get("matched") else None,
            "phonetic_suggestions": locals().get("phonetic_suggestions", []),
        }
        return res

    # ---------------- SKU-strength polish (v2.1) ----------------
    def _build_sku_family_index(self) -> None:
        self._skus_by_stem: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
        for sku in self.sku_map.values():
            self._skus_by_stem[sku.get("brand_stem") or ""].append(sku)
        self._stems_by_first: Dict[str, List[str]] = defaultdict(list)
        for stem in self._skus_by_stem:
            first = _compact(stem.split()[0]) if stem.split() else ""
            if first:
                self._stems_by_first[first].append(stem)

    @staticmethod
    def _ingredients(salt: str) -> frozenset:
        parts = re.split(r"\+", str(salt or "").lower())
        out = set()
        for p_ in parts:
            name = re.sub(r"\(.*?\)", " ", p_)
            name = re.sub(r"[^a-z ]", " ", name)
            name = " ".join(w for w in name.split() if w not in {"natural", "micronized"})
            if name:
                out.add(name)
        return frozenset(out)

    def _family_skus(self, stem: str) -> List[Dict[str, Any]]:
        """SKUs of the brand stem plus sibling stems of the same brand family
        (e.g. 'augmentin' + 'augmentin duo' + 'augmentin es')."""
        if not hasattr(self, "_skus_by_stem"):
            self._build_sku_family_index()
        toks = stem.split()
        if not toks:
            return []
        first = _compact(toks[0])
        base = _compact(stem)
        own = list(self._skus_by_stem.get(stem, []))
        own_ing = set()
        for sku in own:
            own_ing |= set(self._ingredients(sku.get("generic_salt") or ""))
        out: List[Dict[str, Any]] = list(own)
        for other in self._stems_by_first.get(first, []):
            if other == stem:
                continue
            oc = _compact(other)
            if not (oc.startswith(base) or base.startswith(oc)):
                continue
            for sku in self._skus_by_stem[other]:
                ing = self._ingredients(sku.get("generic_salt") or "")
                # sibling SKUs only count if they contain the same active ingredient(s)
                # (keeps Rantac -> Ranitidine, not Rantac-R Rabeprazole)
                if not own_ing or (ing and ing <= own_ing) or (ing and own_ing <= ing):
                    out.append(sku)
        return out

    def select_sku_by_strength(self, stem: Optional[str], written_strength: Optional[str],
                               raw_name: str = "") -> Dict[str, Any]:
        """Pick the SKU whose strength (exact or combined salt sum) matches the written strength."""
        res: Dict[str, Any] = {"checked": False, "matched": False, "match_type": None, "sku": None, "candidates": 0}
        if not stem or not written_strength:
            return res
        written = _quantities(written_strength)
        if not written:
            return res
        skus = self._family_skus(stem)
        if not skus:
            return res
        res["checked"] = True
        res["candidates"] = len(skus)
        matches = []
        for sku in skus:
            comps = _quantities(sku.get("strength")) or _quantities(_extract_strength_from_salt(sku.get("generic_salt") or ""))
            kind = _strength_matches_sku(written, comps, _sku_name_numbers(sku.get("canonical_name", "")))
            if kind:
                matches.append((kind, sku))
        if not matches:
            return res
        forms = _catalog_forms(raw_name) if raw_name else set()

        def rank(item):
            kind, sku = item
            sku_forms = _catalog_forms(sku.get("canonical_name", ""))
            form_ok = (not forms) or (not sku_forms) or bool(forms & sku_forms)
            return (kind == "exact", sku.get("brand_stem") == stem, form_ok)

        matches.sort(key=rank, reverse=True)
        kind, sku = matches[0]
        res.update({"matched": True, "match_type": kind, "sku": sku})
        return res

    def _written_strength(self, res: Dict[str, Any], provided_strength: Optional[str]) -> Optional[str]:
        """Strength actually written on the prescription: the provided strength field, a unit-bearing
        strength in the name, or a bare number in the name (Cabgolin 0.25, Thyronorm 50, Deviry 60k)."""
        if provided_strength is not None and str(provided_strength).strip():
            ps = str(provided_strength)
            if _COUNT_STRENGTH_RE.search(ps.lower()) and not re.search(r"\d\s*(mg|mcg|µg|ug|gm|g|iu|%)", ps.lower()):
                return None  # "1 tab" / "2 tablets" is a quantity, not a strength
            return ps
        raw = str(res.get("raw_input") or "")
        explicit = _extract_strength_from_name(raw)
        if explicit:
            return explicit
        toks = _split_name_parts(raw)["core_tokens"]
        for i, t in enumerate(toks):
            if i == 0:
                continue
            if re.fullmatch(r"\d+(?:\.\d+)?", t):
                nxt = toks[i + 1] if i + 1 < len(toks) else ""
                return f"{t}k" if nxt == "k" else t
        return None

    def _attach_strength_check(self, res: Dict[str, Any], stem: Optional[str], strength: Optional[str]) -> Dict[str, Any]:
        written = self._written_strength(res, strength)
        chk = self.check_brand_strength_consistency(stem, written)
        res["strength_consistency_checked"] = chk["checked"]
        res["strength_consistent"] = chk["consistent"]
        res["valid_strengths"] = chk["valid_strengths"]
        res["written_strength"] = written
        res["sku_strength_match"] = None
        res["matched_sku"] = None
        if written and stem and res.get("matched"):
            sel = self.select_sku_by_strength(stem, written, str(res.get("raw_input") or ""))
            if sel["matched"]:
                sku = sel["sku"]
                # Show the salt of the SKU that matches the written strength, not the first SKU
                # stored for the brand (Cabgolin 0.25 -> 0.25mg, Thyronorm 50 -> 50mcg).
                res["generic_salt"] = sku.get("generic_salt") or res.get("generic_salt")
                res["matched_sku"] = sku.get("canonical_name")
                res["sku_strength_match"] = sel["match_type"]
                res["strength_consistency_checked"] = True
                res["strength_consistent"] = True
                res.pop("strength_conflict", None)
            elif sel["checked"] and self._stem_options(stem) and not chk["consistent"]:
                # Written strength matches no SKU of this brand (e.g. Deviry 60k) -> Verification Tray.
                # If the legacy check already accepted the strength, keep that verdict.
                res["strength_consistency_checked"] = True
                res["strength_consistent"] = False
        if res["strength_consistency_checked"] and not res["strength_consistent"]:
            res["verification_tray"] = True
            res["strength_conflict"] = True
        return res

    def evaluate_medication_safety(
        self,
        raw_drug_name: str,
        strength: Optional[str] = None,
        drug_name_confidence: float = 1.0,
        strength_confidence: Optional[float] = None,
    ) -> Dict[str, Any]:
        """Run formulary snap + explicit safety triage (needs_verification, verification_reason, one-tap picker)."""
        res = self.match(raw_drug_name, provided_strength=strength)
        reasons = []
        if not res["matched"] or res["match_score"] < 82.0 or drug_name_confidence < 0.85:
            reasons.append("low_confidence_drug_name")
        if res["dose_action"] == "require_one_tap_picker":
            reasons.append("multi_strength_picker_required")
            if not strength:
                reasons.append("missing_strength")
        elif res["strength"] is None:
            reasons.append("missing_strength")
        elif strength is None and res["dose_action"] == "auto_suggest_single_strength":
            reasons.append("missing_strength")

        if strength_confidence is not None and strength_confidence < 0.85 and "missing_strength" not in reasons:
            reasons.append("missing_strength")

        if res.get("strength_conflict"):
            reasons.append("invalid_brand_strength")

        primary_reason = None
        for prio in ("invalid_brand_strength", "multi_strength_picker_required", "low_confidence_drug_name", "missing_strength"):
            if prio in reasons:
                primary_reason = prio
                break

        single_standard = (res["dose_action"] == "auto_suggest_single_strength") or (
            len(res.get("strength_options") or []) == 1 and not res.get("high_risk", False)
        )
        needs_ver = bool(primary_reason is not None or res.get("verification_tray", False))
        res["needs_verification"] = needs_ver
        res["verification_reason"] = primary_reason
        res["all_verification_reasons"] = reasons
        res["single_standard_strength"] = single_standard
        res["verification_tray"] = needs_ver
        return res


def run_unit_tests():
    matcher = FormularyMatcher()
    test_cases = [
        ("Tebma 40", None),
        ("Glycomt GP2", None),
        ("Azithrl 500", None),
        ("Augmentn 625 Duo", None),
        ("Montar FX", None),
        ("Pan DSR", None),
        ("Glimy", None),            # High-risk multi-strength, missing dose -> NEVER GUESS
        ("Lantus Solostar", None),  # High-risk insulin, missing dose -> NEVER GUESS
        ("Thyronorm", None),        # High-risk multi-strength -> NEVER GUESS
        ("Warf", None),             # High-risk warfarin -> NEVER GUESS
        ("Dolo 650mg", "650mg"),
    ]
    print("\n=== FORMULARY MATCHER UNIT TESTS ===")
    for raw, strength in test_cases:
        res = matcher.match(raw, provided_strength=strength)
        print(
            f"  {raw:20s} -> {str(res['canonical_brand']):30s} | salt={str(res['generic_salt'])[:36]:36s} "
            f"| score={res['match_score']:5.1f} | str={str(res['strength']):10s} | action={res['dose_action']} | tray={res['verification_tray']}"
        )

    # Assertions on key safety invariants
    glimy = matcher.match("Glimy")
    assert glimy["strength"] is None and glimy["dose_action"] == "require_one_tap_picker" and glimy["verification_tray"] is True, f"Glimy failed safety rule: {glimy}"
    lantus = matcher.match("Lantus Solostar")
    assert lantus["strength"] is None and lantus["dose_action"] == "require_one_tap_picker" and lantus["verification_tray"] is True, f"Lantus failed safety rule: {lantus}"
    tebma = matcher.match("Tebma 40")
    assert tebma["matched"] and "telma" in tebma["canonical_brand"].lower(), f"Tebma 40 failed snap: {tebma}"
    azith = matcher.match("Azithrl 500")
    assert azith["matched"] and "azithral" in azith["canonical_brand"].lower(), f"Azithrl 500 failed snap: {azith}"
    gly = matcher.match("Glycomt GP2")
    assert gly["matched"] and "glycomet" in gly["canonical_brand"].lower(), f"Glycomt GP2 failed snap: {gly}"
    thy = matcher.match("Thyronorm")
    assert thy["matched"] and "thyronorm" in thy["canonical_brand"].lower() and thy["strength"] is None and thy["verification_tray"] is True, f"Thyronorm failed: {thy}"
    dolo = matcher.match("Dolo 650mg", "650mg")
    assert dolo["matched"] and "dolo" in dolo["canonical_brand"].lower(), f"Dolo failed: {dolo}"
    # Verify explicit safety triage flags
    s_glimy = matcher.evaluate_medication_safety("Glimy", strength=None, drug_name_confidence=0.92, strength_confidence=0.0)
    assert s_glimy["needs_verification"] is True and s_glimy["verification_reason"] == "multi_strength_picker_required" and s_glimy["strength"] is None, s_glimy
    s_met = matcher.evaluate_medication_safety("Glycomet", strength=None, drug_name_confidence=0.90, strength_confidence=0.0)
    assert s_met["needs_verification"] is True and s_met["verification_reason"] == "multi_strength_picker_required" and s_met["strength"] is None, s_met
    s_low = matcher.evaluate_medication_safety("XyzUnknwn", strength="500mg", drug_name_confidence=0.45, strength_confidence=0.90)
    assert s_low["needs_verification"] is True and s_low["verification_reason"] == "low_confidence_drug_name", s_low
    s_single = matcher.evaluate_medication_safety("Montar FX", strength=None, drug_name_confidence=0.93, strength_confidence=0.0)
    assert s_single["single_standard_strength"] is True and s_single["dose_action"] == "auto_suggest_single_strength", s_single
    print("\nALL FORMULARY SAFETY & SNAP ASSERTIONS PASSED!")


if __name__ == "__main__":
    run_unit_tests()

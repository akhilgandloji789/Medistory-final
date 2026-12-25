#!/usr/bin/env python3
"""
Grounded Medistory Voice Assistant: patient-scoped brief, query router, TTS hook, demo seed.
"""
from __future__ import annotations

import asyncio
import hashlib
import io
import json
import os
import re
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

from clinical_engine import (
    compute_clinical_facts,
    correct_stt_drug_names,
    facts_for_llm,
    verify_citation_ids,
)

SUPPORTED_LANGUAGES = ("en-IN", "hi-IN", "te-IN")
GEMINI_MODEL = os.environ.get("MEDISTORY_GEMINI_MODEL", "gemini-3.5-flash-lite")
DEMO_PATIENT_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7"
DECOY_PATIENT_ID = "0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0"
ELEVENLABS_MODEL = "eleven_flash_v2_5"
ELEVENLABS_VOICE_ID = os.environ.get("ELEVENLABS_VOICE_ID", "21m00Tcm4TlvDq8ikWAM")
EDGE_TTS_VOICES = {
    "en-IN": os.environ.get("EDGE_TTS_VOICE_EN", "en-IN-NeerjaNeural"),
    "hi-IN": os.environ.get("EDGE_TTS_VOICE_HI", "hi-IN-SwaraNeural"),
    "te-IN": os.environ.get("EDGE_TTS_VOICE_TE", "te-IN-ShrutiNeural"),
}
GTTS_LANG = {"en-IN": "en", "hi-IN": "hi", "te-IN": "te"}

router = APIRouter(prefix="/api/voice", tags=["voice"])

# In-process cache; also persisted in SQLite so restarts keep zero-LLM repeats.
_MEMORY_CACHE: Dict[str, Dict[str, Any]] = {}


def _db_path() -> Path:
    override = os.environ.get("MEDISTORY_DB_PATH")
    if override:
        return Path(override)
    return Path(__file__).resolve().parent / "transcript_cache.db"


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(_db_path())
    conn.row_factory = sqlite3.Row
    return conn


def ensure_voice_tables() -> None:
    conn = sqlite3.connect(_db_path())
    conn.execute("""
        CREATE TABLE IF NOT EXISTS voice_response_cache (
            cache_key TEXT PRIMARY KEY,
            patient_id TEXT NOT NULL,
            kind TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
    """)
    conn.commit()
    conn.close()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def normalize_language(language: Optional[str]) -> str:
    lang = (language or "en-IN").strip()
    aliases = {
        "en": "en-IN", "en-in": "en-IN", "english": "en-IN",
        "hi": "hi-IN", "hi-in": "hi-IN", "hindi": "hi-IN", "हिंदी": "hi-IN",
        "te": "te-IN", "te-in": "te-IN", "telugu": "te-IN", "తెలుగు": "te-IN",
    }
    mapped = aliases.get(lang.lower(), lang)
    if mapped not in SUPPORTED_LANGUAGES:
        raise HTTPException(status_code=400, detail="language must be one of en-IN, hi-IN, te-IN")
    return mapped


def normalize_query(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip().lower())


def _cache_get(key: str) -> Optional[Dict[str, Any]]:
    if key in _MEMORY_CACHE:
        payload = dict(_MEMORY_CACHE[key])
        payload["from_cache"] = True
        return payload
    conn = _connect()
    row = conn.execute("SELECT payload_json FROM voice_response_cache WHERE cache_key = ?", (key,)).fetchone()
    conn.close()
    if not row:
        return None
    payload = json.loads(row["payload_json"])
    _MEMORY_CACHE[key] = payload
    out = dict(payload)
    out["from_cache"] = True
    return out


def _cache_put(key: str, patient_id: str, kind: str, payload: Dict[str, Any]) -> None:
    stored = dict(payload)
    stored["from_cache"] = False
    _MEMORY_CACHE[key] = stored
    conn = sqlite3.connect(_db_path())
    conn.execute(
        "INSERT OR REPLACE INTO voice_response_cache (cache_key, patient_id, kind, payload_json, created_at) VALUES (?, ?, ?, ?, ?)",
        (key, patient_id, kind, json.dumps(stored, ensure_ascii=False), _now()),
    )
    conn.commit()
    conn.close()


def fetch_patient_rows(patient_id: str) -> List[Dict[str, Any]]:
    """Strict patient_id fetch. Never search by name or across patients."""
    if not patient_id or not str(patient_id).strip():
        raise HTTPException(status_code=400, detail="patient_id is required")
    conn = _connect()
    cols = {r[1] for r in conn.execute("PRAGMA table_info(prescription_transcripts)").fetchall()}
    if "patient_id" not in cols:
        conn.close()
        return []
    rows = conn.execute(
        "SELECT * FROM prescription_transcripts WHERE patient_id = ? ORDER BY created_at ASC",
        (str(patient_id).strip(),),
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def _try_matcher():
    try:
        from formulary_matcher import FormularyMatcher
        return FormularyMatcher()
    except Exception:
        return None


def load_facts(patient_id: str) -> Dict[str, Any]:
    rows = fetch_patient_rows(patient_id)
    if not rows:
        raise HTTPException(status_code=404, detail="No prescription records found for this patient_id")
    return compute_clinical_facts(rows, patient_id, matcher=_try_matcher())


def _brief_cache_key(patient_id: str, latest: str, language: str) -> str:
    return hashlib.sha256(f"brief|{patient_id}|{latest}|{language}".encode("utf-8")).hexdigest()


def _query_cache_key(patient_id: str, latest: str, query: str, language: str) -> str:
    return hashlib.sha256(f"query|{patient_id}|{latest}|{query}|{language}".encode("utf-8")).hexdigest()


I18N = {
    "en-IN": {
        "documented": "Documented Conditions",
        "indicated": "Medication-Indicated Context",
        "changes": "Recent Dose Changes",
        "alerts": "Verification / Duplicate-Salt Alerts",
        "none_documented": "No written diagnosis is recorded on this patient's verified prescriptions.",
        "none_indicated": "No additional medication-indicated context.",
        "none_changes": "No dose or brand changes are recorded.",
        "none_alerts": "No Verification Tray or duplicate-salt alerts.",
        "missing": "That information is not recorded in the patient's verified timeline.",
        "intro": "Pre-visit brief for this patient only.",
        "no_diagnose": "This assistant does not diagnose or prescribe.",
    },
    "hi-IN": {
        "documented": "दर्ज निदान",
        "indicated": "दवा-आधारित संदर्भ",
        "changes": "हाल की खुराक में बदलाव",
        "alerts": "सत्यापन / एक ही साल्ट अलर्ट",
        "none_documented": "इस मरीज के सत्यापित पर्चे पर कोई लिखा निदान दर्ज नहीं है।",
        "none_indicated": "कोई अतिरिक्त दवा-आधारित संदर्भ नहीं है।",
        "none_changes": "खुराक या ब्रांड में कोई बदलाव दर्ज नहीं है।",
        "none_alerts": "वेरिफिकेशन ट्रे या डुप्लिकेट-साल्ट अलर्ट नहीं है।",
        "missing": "यह जानकारी मरीज की सत्यापित टाइमलाइन में दर्ज नहीं है।",
        "intro": "केवल इसी मरीज का प्री-विजिट ब्रीफ।",
        "no_diagnose": "यह सहायक निदान या दवा नहीं लिखता।",
    },
    "te-IN": {
        "documented": "నమోదైన నిర్ధారణలు",
        "indicated": "మందుల ఆధారిత సందర్భం",
        "changes": "ఇటీవలి మోతాదు మార్పులు",
        "alerts": "ధృవీకరణ / ఒకే సాల్ట్ హెచ్చరికలు",
        "none_documented": "ఈ రోగి ధృవీకరించిన ప్రిస్క్రిప్షన్లలో రాతపూర్వక నిర్ధారణ నమోదు కాలేదు.",
        "none_indicated": "అదనపు మందుల-ఆధారిత సందర్భం లేదు.",
        "none_changes": "మోతాదు లేదా బ్రాండ్ మార్పులు నమోదు కాలేదు.",
        "none_alerts": "వెరిఫికేషన్ ట్రే లేదా డూప్లికేట్-సాల్ట్ హెచ్చరికలు లేవు.",
        "missing": "ఈ సమాచారం రోగి ధృవీకరించిన టైమ్‌లైన్‌లో నమోదు కాలేదు.",
        "intro": "ఈ రోగికి మాత్రమే ప్రీ-విజిట్ బ్రీఫ్.",
        "no_diagnose": "ఈ సహాయకుడు నిర్ధారణ లేదా మందులు సూచించదు.",
    },
}


def _localize_documented(item: Dict[str, Any], language: str) -> str:
    cond = item["condition"]
    date = item["prescription_date"]
    if language == "hi-IN":
        return f"{cond} (लिखा गया {date})"
    if language == "te-IN":
        return f"{cond} (రాయబడింది {date})"
    return f"{cond} (written {date})"


def _localize_indicated(item: Dict[str, Any], language: str) -> str:
    therapy = item.get("context") or "therapy"
    date = item.get("prescription_date")
    brand = item.get("drug_name") or "medicine"
    if language == "hi-IN":
        therapy_hi = {
            "glucose-lowering therapy": "रक्त शर्करा कम करने वाली दवा",
            "thyroid hormone therapy": "थायरॉइड हार्मोन थेरेपी",
            "antihypertensive therapy": "रक्तचाप की दवा",
        }.get(therapy, therapy)
        return f"{date} के पर्चे पर {brand} के अनुसार {therapy_hi} चल रही है; फ़ाइल पर कोई लिखा निदान नहीं है"
    if language == "te-IN":
        therapy_te = {
            "glucose-lowering therapy": "రక్తంలో చక్కెర తగ్గించే చికిత్స",
            "thyroid hormone therapy": "థైరాయిడ్ హార్మోన్ చికిత్స",
            "antihypertensive therapy": "రక్తపోటు చికిత్స",
        }.get(therapy, therapy)
        return f"{date} ప్రిస్క్రిప్షన్ ప్రకారం {brand}తో {therapy_te} నడుస్తోంది; ఫైల్‌లో రాతపూర్వక నిర్ధారణ లేదు"
    return item.get("statement") or ""


def _localize_dose_change(change: Dict[str, Any], language: str) -> str:
    brand = change.get("brand")
    src = change.get("from_strength") or "unspecified"
    dst = change.get("to_strength") or "unspecified"
    if language == "hi-IN":
        return f"{brand}: {change['from_date']} को {src} → {change['to_date']} को {dst}"
    if language == "te-IN":
        return f"{brand}: {change['from_date']}న {src} → {change['to_date']}న {dst}"
    return f"{brand}: {src} on {change['from_date']} → {dst} on {change['to_date']}"


def _localize_brand_change(change: Dict[str, Any], language: str) -> str:
    if language == "hi-IN":
        return f"{change['salt']}: {change.get('from_brand')} ({change['from_date']}) → {change.get('to_brand')} ({change['to_date']})"
    if language == "te-IN":
        return f"{change['salt']}: {change.get('from_brand')} ({change['from_date']}) → {change.get('to_brand')} ({change['to_date']})"
    return f"{change['salt']}: {change.get('from_brand')} ({change['from_date']}) → {change.get('to_brand')} ({change['to_date']})"


def _localize_alert(alert: Dict[str, Any], language: str) -> str:
    if alert.get("kind") == "same_salt_duplicate_brand":
        brands = ", ".join(b.get("drug_name") or "?" for b in alert.get("brands") or [])
        salt = alert.get("salt")
        if language == "hi-IN":
            return f"एक ही साल्ट अलर्ट: {brands} दोनों में {salt} है।"
        if language == "te-IN":
            return f"ఒకే సాల్ట్ హెచ్చరిక: {brands} రెండింటిలో {salt} ఉంది."
        return alert.get("message") or ""
    date = alert.get("prescription_date")
    names = ", ".join(i.get("drug_name") for i in (alert.get("items") or []) if i.get("drug_name")) or "item"
    if language == "hi-IN":
        return f"वेरिफिकेशन ट्रे: {date} के पर्चे पर {names} की पुष्टि बाकी है।"
    if language == "te-IN":
        return f"వెరిఫికేషన్ ట్రే: {date} ప్రిస్క్రిప్షన్‌లో {names} నిర్ధారణ పెండింగ్‌లో ఉంది."
    return alert.get("message") or ""


def build_brief(facts: Dict[str, Any], language: str) -> Dict[str, Any]:
    t = I18N[language]
    documented = facts.get("documented_conditions") or []
    indicated = facts.get("medication_indicated_context") or []
    changes = facts.get("dose_brand_changes") or []
    alerts = (facts.get("verification_alerts") or []) + (facts.get("same_salt_duplicates") or [])

    documented_lines = [
        _localize_documented(d, language) for d in documented
    ] or [t["none_documented"]]
    indicated_lines = [_localize_indicated(i, language) for i in indicated] or [t["none_indicated"]]
    change_lines = []
    for c in changes:
        if c["kind"] == "dose_change":
            change_lines.append(_localize_dose_change(c, language))
        else:
            change_lines.append(_localize_brand_change(c, language))
    if not change_lines:
        change_lines = [t["none_changes"]]
    alert_lines = [_localize_alert(a, language) for a in alerts] or [t["none_alerts"]]

    citation_ids = []
    for group in (documented, indicated, changes, alerts):
        for item in group:
            for cid in item.get("citation_ids") or []:
                if cid not in citation_ids:
                    citation_ids.append(cid)
    citation_ids = verify_citation_ids(citation_ids or facts.get("citation_ids"), facts)

    brief_text = " ".join([
        t["intro"],
        f"{t['documented']}: " + "; ".join(documented_lines) + ".",
        f"{t['indicated']}: " + "; ".join(indicated_lines) + ".",
        f"{t['changes']}: " + "; ".join(change_lines) + ".",
        f"{t['alerts']}: " + "; ".join(alert_lines) + ".",
        t["no_diagnose"],
    ])
    return {
        "patient_id": facts["patient_id"],
        "language": language,
        "brief_text": brief_text,
        "spoken_text": brief_text,
        "sections": {
            "documented_conditions": documented_lines,
            "medication_indicated_context": indicated_lines,
            "recent_dose_changes": change_lines,
            "verification_duplicate_salt_alerts": alert_lines,
        },
        "citation_ids": citation_ids,
        "duration_hint_seconds": 20,
        "latest_updated_at": facts.get("latest_updated_at"),
        "engine": "deterministic",
        "from_cache": False,
    }


ACTION_PATTERNS: List[Tuple[str, Tuple[str, ...]]] = [
    ("open_reports", (
        "open reports", "show reports", "open the reports", "view reports",
        "रिपोर्ट खोलो", "रिपोर्ट दिखाओ", "రిపోర్టులు తెరువు", "రిపోర్ట్స్ చూపించు",
    )),
    ("guide_upload", (
        "guide upload", "how to upload", "upload prescription", "upload a prescription",
        "प्रिस्क्रिप्शन अपलोड", "अपलोड कैसे करें", "అప్‌లోడ్ ఎలా", "ప్రిస్క్రిప్షన్ అప్‌లోడ్",
    )),
    ("read_verified_rx", (
        "read verified", "read the verified", "read prescription", "read verified rx",
        "सत्यापित पर्चा पढ़ो", "वेरिफाइड प्रिस्क्रिप्शन", "ధృవీకరించిన ప్రిస్క్రిప్షన్ చదువు",
    )),
    ("ask_timeline", (
        "ask timeline", "show timeline", "dose timeline", "medication timeline",
        "टाइमलाइन", "खुराक इतिहास", "టైమ్‌లైన్", "మోతాదు చరిత్ర",
    )),
    ("switch_language", (
        "switch language", "switch to hindi", "switch to telugu", "switch to english",
        "speak hindi", "speak telugu", "speak english",
        "हिंदी में", "तेलुगु में", "अंग्रेजी में",
        "హిందీలో", "తెలుగులో", "ఇంగ్లీషులో",
    )),
]


def route_voice_action(query_text: str) -> Optional[Dict[str, Any]]:
    q = normalize_query(query_text)
    if not q:
        return None
    for action, phrases in ACTION_PATTERNS:
        if any(p in q for p in phrases):
            payload: Dict[str, Any] = {"type": action}
            if action == "switch_language":
                if any(x in q for x in ("hindi", "हिंदी", "హిందీ")):
                    payload["language"] = "hi-IN"
                elif any(x in q for x in ("telugu", "तेलुगु", "తెలుగు")):
                    payload["language"] = "te-IN"
                else:
                    payload["language"] = "en-IN"
            return payload
    return None


def _action_answer(action: Dict[str, Any], facts: Dict[str, Any], language: str) -> Dict[str, Any]:
    t = I18N[language]
    kind = action["type"]
    citations: List[str] = []
    if kind == "open_reports":
        text = {
            "en-IN": "Opening this patient's prescription reports.",
            "hi-IN": "इस मरीज की प्रिस्क्रिप्शन रिपोर्ट खोल रहा हूँ।",
            "te-IN": "ఈ రోగి ప్రిస్క్రిప్షన్ రిపోర్టులు తెరుస్తున్నాను.",
        }[language]
        citations = list(facts.get("citation_ids") or [])
    elif kind == "guide_upload":
        text = {
            "en-IN": "Use the image file picker to upload a prescription photo. Camera capture is not used.",
            "hi-IN": "प्रिस्क्रिप्शन फोटो अपलोड करने के लिए इमेज फ़ाइल चुनें। कैमरा उपयोग नहीं होता।",
            "te-IN": "ప్రిస్క్రిప్షన్ ఫోటో అప్‌లోడ్ చేయడానికి ఇమేజ్ ఫైల్ ఎంచుకోండి. కెమెరా ఉపయోగించబడదు.",
        }[language]
    elif kind == "read_verified_rx":
        verified = [r for r in facts.get("records") or [] if r.get("status") == "doctor_verified"]
        if not verified:
            text = t["missing"]
        else:
            rec = verified[-1]
            bits = []
            for m in rec.get("medications") or []:
                bits.append(f"{m.get('drug_name')} {m.get('strength') or 'strength pending'} {m.get('frequency') or ''}".strip())
            text = f"Verified prescription dated {rec['prescription_date']}: " + "; ".join(bits)
            citations = [rec["transcript_id"]]
    elif kind == "ask_timeline":
        lines = []
        for c in facts.get("dose_brand_changes") or []:
            if c["kind"] == "dose_change":
                lines.append(f"{c['brand']} {c.get('from_strength')} ({c['from_date']}) to {c.get('to_strength')} ({c['to_date']})")
                citations.extend(c.get("citation_ids") or [])
        if not lines:
            for rec in facts.get("records") or []:
                meds = ", ".join(f"{m.get('drug_name')} {m.get('strength') or ''}".strip() for m in rec.get("medications") or [])
                lines.append(f"{rec['prescription_date']}: {meds}")
                citations.append(rec["transcript_id"])
        text = "Medication timeline: " + "; ".join(lines) if lines else t["missing"]
    else:
        lang = action.get("language") or language
        text = {
            "en-IN": f"Language switched to {lang}.",
            "hi-IN": f"भाषा {lang} पर सेट की गई।",
            "te-IN": f"భాష {lang}కి మార్చబడింది.",
        }[language]
    citations = verify_citation_ids(citations, facts)
    return {
        "patient_id": facts["patient_id"],
        "answer_text": text,
        "spoken_text": text,
        "language": action.get("language") or language,
        "action": action,
        "citation_ids": citations,
        "engine": "action_router",
        "from_cache": False,
    }


def deterministic_answer(query_text: str, facts: Dict[str, Any], language: str) -> Dict[str, Any]:
    t = I18N[language]
    q = normalize_query(query_text)
    citations: List[str] = []
    answer = ""

    if any(k in q for k in ("duplicate", "same salt", "same-salt", "telmikind", "एक ही साल्ट", "ఒకే సాల్ట్")):
        dups = facts.get("same_salt_duplicates") or []
        if dups:
            answer = " ".join(d["message"] for d in dups)
            for d in dups:
                citations.extend(d.get("citation_ids") or [])
        else:
            answer = t["missing"]
    elif any(k in q for k in ("condition", "diagnos", "hypothyroid", "hypertension", "diabetes", "निदान", "నిర్ధారణ")):
        docs = facts.get("documented_conditions") or []
        indicated = facts.get("medication_indicated_context") or []
        parts = []
        if docs:
            parts.append("Documented: " + "; ".join(d["condition"] for d in docs))
            for d in docs:
                citations.extend(d.get("citation_ids") or [])
        else:
            parts.append(t["none_documented"])
        if indicated:
            parts.append("Medication-indicated context: " + "; ".join(i["statement"] for i in indicated))
            for i in indicated:
                citations.extend(i.get("citation_ids") or [])
        answer = " ".join(parts)
    elif any(k in q for k in ("verif", "tray", "pending", "needs verification", "सत्यापन", "ధృవీకరణ")):
        alerts = facts.get("verification_alerts") or []
        if alerts:
            answer = " ".join(a["message"] for a in alerts)
            for a in alerts:
                citations.extend(a.get("citation_ids") or [])
        else:
            answer = t["none_alerts"]
    elif any(k in q for k in ("timeline", "dose change", "changed", "history", "खुराक", "మోతాదు")):
        changes = facts.get("dose_brand_changes") or []
        if changes:
            bits = []
            for c in changes:
                if c["kind"] == "dose_change":
                    bits.append(f"{c['brand']} changed from {c.get('from_strength')} ({c['from_date']}) to {c.get('to_strength')} ({c['to_date']})")
                else:
                    bits.append(f"{c['salt']} brand changed from {c.get('from_brand')} to {c.get('to_brand')}")
                citations.extend(c.get("citation_ids") or [])
            answer = " ".join(bits)
        else:
            answer = t["missing"]
    else:
        # Drug-specific lookup against this patient's lexicon only.
        hit = None
        for med in facts.get("current_regimen") or []:
            name = (med.get("drug_name") or "").lower()
            stem = (med.get("brand_stem") or "").lower()
            if name and name in q or stem and stem in q:
                hit = med
                break
        if hit:
            strength = hit.get("strength") or "strength not recorded"
            answer = (
                f"{hit.get('drug_name')} is recorded at {strength}, frequency {hit.get('frequency') or 'not recorded'}, "
                f"on prescription dated {hit.get('prescription_date')}."
            )
            if hit.get("needs_verification"):
                answer += " This item is still in the Verification Tray and is not doctor-confirmed."
            citations.append(hit["transcript_id"])
        elif any(k in q for k in ("allerg", "lab", "hba1c", "blood pressure reading", "weight", "prescribed", "dose of")):
            answer = t["missing"]
        else:
            # Default: short grounded snapshot, never invent.
            brief = build_brief(facts, language)
            answer = brief["brief_text"]
            citations = brief["citation_ids"]

    citations = verify_citation_ids(citations, facts)
    if not citations and facts.get("citation_ids") and answer != t["missing"]:
        citations = list(facts["citation_ids"][:1])
    answer = f"{answer} {t['no_diagnose']}".strip()
    return {
        "patient_id": facts["patient_id"],
        "answer_text": answer,
        "spoken_text": answer,
        "language": language,
        "action": None,
        "citation_ids": citations,
        "engine": "deterministic",
        "from_cache": False,
    }


def _gemini_available() -> bool:
    return bool(os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY"))


def call_gemini_grounded(query_text: str, facts: Dict[str, Any], language: str) -> Optional[Dict[str, Any]]:
    if not _gemini_available():
        return None
    try:
        from google import genai
        from google.genai import types
    except Exception:
        return None
    api_key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    system = (
        "You are the Medistory clinical voice assistant for Indian OPD handoff. "
        "Answer ONLY from the supplied patient facts JSON. "
        "Never diagnose, never prescribe, never invent labs, allergies, or conditions. "
        "If a diagnosis is not written on a prescription, you may only mention medication-indicated context. "
        "Every clinical claim must include citation_ids from allowed_citation_ids. "
        "If the data is missing, say it is not recorded in the patient's verified timeline. "
        f"Reply in language {language} as JSON: "
        '{"answer_text": string, "citation_ids": [string]}.'
    )
    payload = {
        "query": query_text,
        "facts": facts_for_llm(facts),
    }
    try:
        client = genai.Client(api_key=api_key)
        resp = client.models.generate_content(
            model=GEMINI_MODEL,
            contents=json.dumps(payload, ensure_ascii=False),
            config=types.GenerateContentConfig(
                system_instruction=system,
                response_mime_type="application/json",
                temperature=0,
            ),
        )
        text = resp.text or ""
        data = json.loads(text[text.find("{"): text.rfind("}") + 1] if "{" in text else text)
        if not isinstance(data, dict) or not data.get("answer_text"):
            return None
        return data
    except Exception as e:
        err = str(e)
        if any(s in err for s in ("429", "RESOURCE_EXHAUSTED", "quota", "rate")):
            return None
        return None


def grounded_query(patient_id: str, query_text: str, language: str) -> Dict[str, Any]:
    facts = load_facts(patient_id)
    correction = correct_stt_drug_names(query_text, [
        {"medications": rec.get("medications") or [], "patient_id": patient_id}
        for rec in facts.get("records") or []
    ])
    # Rebuild records-like lexicon source from facts records (already patient scoped).
    corrected = correction["corrected_query"]
    action = route_voice_action(corrected) or route_voice_action(query_text)
    if action:
        result = _action_answer(action, facts, language)
        result["corrected_query"] = corrected
        result["stt_corrections"] = correction["corrections"]
        result["latest_updated_at"] = facts.get("latest_updated_at")
        return result

    cache_key = _query_cache_key(patient_id, facts.get("latest_updated_at") or "", normalize_query(corrected), language)
    cached = _cache_get(cache_key)
    if cached:
        cached["corrected_query"] = corrected
        cached["stt_corrections"] = correction["corrections"]
        return cached

    gemini = call_gemini_grounded(corrected, facts, language)
    if gemini:
        verified = verify_citation_ids(gemini.get("citation_ids") or [], facts)
        if not verified:
            result = deterministic_answer(corrected, facts, language)
            result["engine"] = "deterministic_after_citation_reject"
        else:
            result = {
                "patient_id": patient_id,
                "answer_text": str(gemini["answer_text"]).strip(),
                "spoken_text": str(gemini["answer_text"]).strip(),
                "language": language,
                "action": None,
                "citation_ids": verified,
                "engine": "gemini",
                "from_cache": False,
            }
    else:
        result = deterministic_answer(corrected, facts, language)

    result["citation_ids"] = verify_citation_ids(result.get("citation_ids") or [], facts)
    result["corrected_query"] = corrected
    result["stt_corrections"] = correction["corrections"]
    result["latest_updated_at"] = facts.get("latest_updated_at")
    _cache_put(cache_key, patient_id, "query", result)
    return result


def _med(
    idx: int,
    name: str,
    salt: str,
    strength: Optional[str],
    freq: str,
    duration: str,
    verified: bool,
    needs: bool = False,
    reason: Optional[str] = None,
) -> Dict[str, Any]:
    return {
        "med_index": idx,
        "raw_drug_name": name,
        "drug_name": name,
        "generic_salt": salt,
        "strength": strength,
        "frequency": freq,
        "duration": duration,
        "confidence": 1.0 if verified else 0.55,
        "drug_name_confidence": 0.96,
        "strength_confidence": 0.0 if strength is None else 0.95,
        "frequency_confidence": 0.94,
        "duration_confidence": 0.93,
        "needs_verification": needs,
        "verification_reason": reason,
        "doctor_verified": verified,
        "source_region": f"Line {idx + 1}",
    }


def demo_prescriptions() -> List[Dict[str, Any]]:
    """Realistic 2023-2026 timeline for the hackathon demo patient."""
    return [
        {
            "id": "rx-demo-2023-thyronorm",
            "date": "2023-04-10",
            "status": "doctor_verified",
            "documented_conditions": ["Hypothyroidism"],
            "clinic": "Deccan Care Clinic, Hyderabad",
            "medications": [
                _med(0, "Thyronorm", "Levothyroxine", "25mcg", "1-0-0", "90 days", True),
            ],
        },
        {
            "id": "rx-demo-2024-dose-up",
            "date": "2024-08-22",
            "status": "doctor_verified",
            "documented_conditions": ["Hypothyroidism", "Hypertension"],
            "clinic": "Deccan Care Clinic, Hyderabad",
            "medications": [
                _med(0, "Thyronorm", "Levothyroxine", "50mcg", "1-0-0", "90 days", True),
                _med(1, "Telma 40", "Telmisartan", "40mg", "1-0-0", "30 days", True),
            ],
        },
        {
            "id": "rx-demo-2025-duplicate-salt",
            "date": "2025-12-05",
            "status": "doctor_verified",
            "documented_conditions": ["Hypertension"],
            "clinic": "Shanthi Diabetes & Heart Centre, Chennai",
            "medications": [
                _med(0, "Thyronorm", "Levothyroxine", "50mcg", "1-0-0", "90 days", True),
                _med(1, "Telma 40", "Telmisartan", "40mg", "1-0-0", "30 days", True),
                _med(2, "Telmikind 40", "Telmisartan", "40mg", "0-0-1", "30 days", True),
            ],
        },
        {
            "id": "rx-demo-2026-tray",
            "date": "2026-02-14",
            "status": "needs_verification",
            "documented_conditions": [],
            "clinic": "Arogya Care Polyclinic, Pune",
            "medications": [
                _med(0, "Glimy", "Glimepiride", None, "1-0-0 AC", "30 days", False, True, "multi_strength_picker_required"),
            ],
        },
    ]


def _insert_transcript(conn: sqlite3.Connection, patient_id: str, rx: Dict[str, Any], label: str) -> None:
    now = f"{rx['date']}T09:30:00+00:00"
    payload = {
        "prescription_date": rx["date"],
        "documented_conditions": rx["documented_conditions"],
        "clinic": rx["clinic"],
        "patient_label": label,
        "medications": rx["medications"],
    }
    blob = json.dumps(payload, ensure_ascii=False)
    conn.execute(
        """INSERT OR REPLACE INTO prescription_transcripts
           (id, patient_id, perceptual_hash, image_sha256, status, model_version,
            base_extraction_json, raw_ai_extraction_json, active_transcript_json,
            hit_count, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)""",
        (
            rx["id"], patient_id, hashlib.sha256(rx["id"].encode()).hexdigest()[:16],
            hashlib.sha256(blob.encode()).hexdigest(), rx["status"], "demo-seed-voice-v1",
            blob, blob, blob, now, now,
        ),
    )
    conn.execute(
        """INSERT INTO prescription_audit_log
           (transcript_id, actor_type, action, before_json, after_json, diff_summary, created_at)
           VALUES (?, 'doctor', 'verification_tray_confirm', NULL, ?, ?, ?)""",
        (rx["id"], blob, f"Demo seed {rx['date']} ({rx['status']})", now),
    )


class VoiceQueryRequest(BaseModel):
    patient_id: str
    query_text: str
    language: str = "en-IN"


class VoiceTTSRequest(BaseModel):
    text: str
    language: str = "en-IN"


class SeedDemoRequest(BaseModel):
    reset: bool = True


@router.get("/brief/{patient_id}")
def voice_brief(patient_id: str, language: str = "en-IN"):
    ensure_voice_tables()
    lang = normalize_language(language)
    facts = load_facts(patient_id)
    key = _brief_cache_key(patient_id, facts.get("latest_updated_at") or "", lang)
    cached = _cache_get(key)
    if cached:
        return cached
    brief = build_brief(facts, lang)
    brief["citation_ids"] = verify_citation_ids(brief["citation_ids"], facts)
    _cache_put(key, patient_id, "brief", brief)
    return brief


@router.post("/query")
def voice_query(req: VoiceQueryRequest):
    ensure_voice_tables()
    lang = normalize_language(req.language)
    if not (req.query_text or "").strip():
        raise HTTPException(status_code=400, detail="query_text is required")
    return grounded_query(req.patient_id, req.query_text, lang)


def _audio_response(audio: bytes, provider: str, language: str) -> Response:
    return Response(
        content=audio,
        media_type="audio/mpeg",
        headers={
            "X-TTS-Provider": provider,
            "X-TTS-Language": language,
            "Cache-Control": "no-store",
        },
    )


def synthesize_elevenlabs(text: str) -> Optional[bytes]:
    api_key = os.environ.get("ELEVENLABS_API_KEY")
    if not api_key:
        return None
    try:
        import urllib.request
        body = json.dumps({
            "text": text,
            "model_id": ELEVENLABS_MODEL,
            "voice_settings": {"stability": 0.4, "similarity_boost": 0.7},
        }).encode("utf-8")
        request = urllib.request.Request(
            f"https://api.elevenlabs.io/v1/text-to-speech/{ELEVENLABS_VOICE_ID}",
            data=body,
            headers={
                "xi-api-key": api_key,
                "Content-Type": "application/json",
                "Accept": "audio/mpeg",
            },
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=30) as resp:
            audio = resp.read()
        return audio or None
    except Exception:
        return None


async def synthesize_edge_tts(text: str, language: str) -> Optional[bytes]:
    try:
        import edge_tts
    except ImportError:
        return None
    voice = EDGE_TTS_VOICES.get(language, EDGE_TTS_VOICES["en-IN"])
    try:
        communicate = edge_tts.Communicate(text, voice)
        buf = io.BytesIO()
        async for chunk in communicate.stream():
            if chunk.get("type") == "audio" and chunk.get("data"):
                buf.write(chunk["data"])
        audio = buf.getvalue()
        return audio or None
    except Exception:
        return None


def synthesize_gtts(text: str, language: str) -> Optional[bytes]:
    try:
        from gtts import gTTS
    except ImportError:
        return None
    try:
        buf = io.BytesIO()
        gTTS(text=text, lang=GTTS_LANG.get(language, "en")).write_to_fp(buf)
        audio = buf.getvalue()
        return audio or None
    except Exception:
        return None


def edge_tts_available() -> bool:
    try:
        import edge_tts  # noqa: F401
        return True
    except ImportError:
        return False


def gtts_available() -> bool:
    try:
        import gtts  # noqa: F401
        return True
    except ImportError:
        return False


@router.post("/tts")
async def voice_tts(req: VoiceTTSRequest):
    lang = normalize_language(req.language)
    text = (req.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="text is required")

    eleven = await asyncio.to_thread(synthesize_elevenlabs, text)
    if eleven:
        return _audio_response(eleven, "elevenlabs", lang)

    edge = await synthesize_edge_tts(text, lang)
    if edge:
        return _audio_response(edge, "edge-tts", lang)

    gtts_audio = await asyncio.to_thread(synthesize_gtts, text, lang)
    if gtts_audio:
        return _audio_response(gtts_audio, "gtts", lang)

    return {
        "provider": "browser",
        "use_browser_tts": True,
        "text": text,
        "language": lang,
        "model": None,
        "fallback_reason": "server_tts_unavailable",
    }


@router.post("/seed-demo")
def seed_demo(req: SeedDemoRequest = SeedDemoRequest()):
    ensure_voice_tables()
    conn = sqlite3.connect(_db_path())
    cols = {r[1] for r in conn.execute("PRAGMA table_info(prescription_transcripts)").fetchall()}
    if "patient_id" not in cols:
        conn.execute("ALTER TABLE prescription_transcripts ADD COLUMN patient_id TEXT")
    if req.reset:
        existing = conn.execute(
            "SELECT id FROM prescription_transcripts WHERE patient_id IN (?, ?)",
            (DEMO_PATIENT_ID, DECOY_PATIENT_ID),
        ).fetchall()
        for (tid,) in existing:
            conn.execute("DELETE FROM prescription_audit_log WHERE transcript_id = ?", (tid,))
        conn.execute(
            "DELETE FROM prescription_transcripts WHERE patient_id IN (?, ?)",
            (DEMO_PATIENT_ID, DECOY_PATIENT_ID),
        )
        conn.execute("DELETE FROM voice_response_cache WHERE patient_id IN (?, ?)", (DEMO_PATIENT_ID, DECOY_PATIENT_ID))
        _MEMORY_CACHE.clear()
    for rx in demo_prescriptions():
        _insert_transcript(conn, DEMO_PATIENT_ID, rx, "Lakshmi Devi")
    # Decoy patient exists so isolation tests and live demo can prove zero leakage.
    decoy = {
        "id": "rx-decoy-dolo",
        "date": "2025-06-01",
        "status": "doctor_verified",
        "documented_conditions": ["Fever"],
        "clinic": "Lifeline Family Clinic, Bengaluru",
        "medications": [_med(0, "Dolo 650", "Paracetamol", "650mg", "1-0-1", "3 days", True)],
    }
    _insert_transcript(conn, DECOY_PATIENT_ID, decoy, "Arjun Mehta")
    conn.commit()
    conn.close()
    facts = load_facts(DEMO_PATIENT_ID)
    return {
        "patient_id": DEMO_PATIENT_ID,
        "decoy_patient_id": DECOY_PATIENT_ID,
        "patient_label": "Lakshmi Devi",
        "prescriptions": [
            {"transcript_id": r["transcript_id"], "prescription_date": r["prescription_date"], "status": r["status"]}
            for r in facts["records"]
        ],
        "record_count": facts["record_count"],
        "seeded": True,
    }


# Imported by tests that want cache internals.
def clear_voice_cache() -> None:
    _MEMORY_CACHE.clear()
    try:
        conn = sqlite3.connect(_db_path())
        conn.execute("DELETE FROM voice_response_cache")
        conn.commit()
        conn.close()
    except sqlite3.Error:
        pass

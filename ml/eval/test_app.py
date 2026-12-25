#!/usr/bin/env python3
"""
Medistory Side-by-Side Prescription Evaluation & Verification Tray Web App.
Run (from the medistory-ml project folder):
  Windows:      python -m uvicorn test_app:app --app-dir eval --host 127.0.0.1 --port 8080
  macOS/Linux:  python3 -m uvicorn test_app:app --app-dir eval --host 127.0.0.1 --port 8080
Then open http://127.0.0.1:8080
"""
import hashlib
import io
import json
import os
import sqlite3
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import HTMLResponse, JSONResponse
from PIL import Image
from pydantic import BaseModel

# Cross-platform paths: repo root is the parent of eval/ (works on Windows, macOS, Linux).
BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR / "scripts"))
from formulary_matcher import FormularyMatcher

DB_PATH = BASE_DIR / "eval" / "transcript_cache.db"
HTML_PATH = BASE_DIR / "eval" / "index.html"
SAMPLE_IMG = BASE_DIR / "data" / "synthetic_rx" / "images" / "syn_rx_0000.jpg"
HAMMING_THRESHOLD = 6

app = FastAPI(title="Medistory Rx Evaluation & Verification Tray", version="1.1.0")
_matcher: Optional[FormularyMatcher] = None


def db_path() -> Path:
    override = os.environ.get("MEDISTORY_DB_PATH")
    return Path(override) if override else DB_PATH

def get_matcher() -> FormularyMatcher:
    global _matcher
    if _matcher is None:
        try:
            _matcher = FormularyMatcher()
        except (FileNotFoundError, RuntimeError) as e:
            raise HTTPException(status_code=503, detail=str(e))
    return _matcher

def init_db():
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS prescription_transcripts (
            id TEXT PRIMARY KEY,
            patient_id TEXT,
            perceptual_hash TEXT NOT NULL,
            image_sha256 TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT "ai_extracted",
            model_version TEXT NOT NULL,
            base_extraction_json TEXT NOT NULL,
            raw_ai_extraction_json TEXT NOT NULL,
            active_transcript_json TEXT NOT NULL,
            hit_count INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    """)
    cols = {r[1] for r in conn.execute("PRAGMA table_info(prescription_transcripts)").fetchall()}
    if "patient_id" not in cols:
        conn.execute("ALTER TABLE prescription_transcripts ADD COLUMN patient_id TEXT")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_rx_transcripts_patient ON prescription_transcripts (patient_id, created_at)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_rx_transcripts_patient_phash ON prescription_transcripts (patient_id, perceptual_hash)")
    conn.execute("""
        CREATE TABLE IF NOT EXISTS prescription_audit_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            transcript_id TEXT NOT NULL,
            actor_type TEXT NOT NULL,
            action TEXT NOT NULL,
            before_json TEXT,
            after_json TEXT NOT NULL,
            diff_summary TEXT,
            created_at TEXT NOT NULL
        )
    """)
    conn.commit()
    conn.close()
    sys.path.insert(0, str(BASE_DIR / "eval"))
    from voice_assistant import ensure_voice_tables
    ensure_voice_tables()

init_db()

def compute_dhash(img: Image.Image) -> str:
    gray = img.convert("L").resize((9, 8), Image.Resampling.LANCZOS)
    pixels = list(gray.getdata())
    bits = 0
    for row in range(8):
        offset = row * 9
        for col in range(8):
            bits = (bits << 1) | (1 if pixels[offset + col] > pixels[offset + col + 1] else 0)
    return f"{bits:016x}"

def hamming_distance(h1: str, h2: str) -> int:
    return (int(h1, 16) ^ int(h2, 16)).bit_count()

def lookup_cache(phash: str, patient_id: str) -> Optional[Tuple[Dict[str, Any], int]]:
    """Return a near-identical cached transcript for this patient_id only.

    Cache access is scoped by patient_id. A matching dHash stored for another
    patient, a null patient_id, or a missing patient_id must never be returned.
    """
    pid = str(patient_id or "").strip()
    if not pid:
        raise ValueError("patient_id is required")
    conn = sqlite3.connect(db_path())
    conn.row_factory = sqlite3.Row
    rows = conn.execute(
        "SELECT * FROM prescription_transcripts WHERE patient_id = ? ORDER BY updated_at DESC",
        (pid,),
    ).fetchall()
    best_row, best_dist = None, 999
    for r in rows:
        if str(r["patient_id"] or "") != pid:
            continue
        stored = r["perceptual_hash"]
        if not stored:
            continue
        try:
            d = hamming_distance(phash, stored)
        except (TypeError, ValueError):
            continue
        if d <= HAMMING_THRESHOLD and d < best_dist:
            best_row, best_dist = dict(r), d
    if best_row is not None:
        conn.execute(
            "UPDATE prescription_transcripts SET hit_count = hit_count + 1 WHERE id = ? AND patient_id = ?",
            (best_row["id"], pid),
        )
        conn.commit()
    conn.close()
    return (best_row, best_dist) if best_row else None

def get_audit_history(transcript_id: str) -> List[Dict[str, Any]]:
    conn = sqlite3.connect(db_path())
    conn.row_factory = sqlite3.Row
    rows = conn.execute(
        "SELECT id, actor_type, action, diff_summary, created_at FROM prescription_audit_log WHERE transcript_id = ? ORDER BY id ASC",
        (transcript_id,),
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]

def _png_bytes(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="PNG")
    return buf.getvalue()


def run_base_extraction(img: Image.Image, filename: str, api_key: Optional[str], raw_bytes: Optional[bytes] = None) -> Tuple[List[Dict[str, Any]], str]:
    if api_key:
        # Shared disk cache (eval/baseline_cache.json): the same image is never sent to Gemini twice.
        sys.path.insert(0, str(BASE_DIR / "eval"))
        from gemini_cache import extract_cached, image_sha256, DEFAULT_MODEL
        sha = image_sha256(raw_bytes) if raw_bytes is not None else image_sha256(_png_bytes(img))
        meds, meta = extract_cached(img, sha, model=DEFAULT_MODEL, record_id=filename)
        if meta["error"]:
            raise HTTPException(status_code=502, detail=f"Gemini extraction failed: {meta['error'][:300]}")
        tag = "disk-cache" if meta["from_cache"] else "live"
        return meds, f"{DEFAULT_MODEL}-{tag}"
    demo_meds = [
        {"drug_name": "Tebma 40", "generic_salt": None, "strength": "40mg", "frequency": "1-0-0", "duration": "30 days", "confidence": 0.89, "drug_name_confidence": 0.87, "strength_confidence": 0.95, "frequency_confidence": 0.92, "duration_confidence": 0.90, "source_region": "Line 1 (y: 335-420)"},
        {"drug_name": "Glimy", "generic_salt": None, "strength": None, "frequency": "1-0-0 AC", "duration": "30 days", "confidence": 0.42, "drug_name_confidence": 0.91, "strength_confidence": 0.0, "frequency_confidence": 0.88, "duration_confidence": 0.86, "source_region": "Line 2 (y: 440-525)"},
        {"drug_name": "Montar FX", "generic_salt": None, "strength": None, "frequency": "0-0-1 HS", "duration": "10 days", "confidence": 0.68, "drug_name_confidence": 0.89, "strength_confidence": 0.0, "frequency_confidence": 0.91, "duration_confidence": 0.88, "source_region": "Line 3 (y: 545-630)"},
        {"drug_name": "Glycomt", "generic_salt": None, "strength": None, "frequency": "1-0-1 PC", "duration": "30 days", "confidence": 0.48, "drug_name_confidence": 0.78, "strength_confidence": 0.0, "frequency_confidence": 0.87, "duration_confidence": 0.85, "source_region": "Line 4 (y: 650-735)"},
    ]
    return demo_meds, "demo-local-simulator (set GEMINI_API_KEY for live Gemini)"

def run_formulary_safety_pipeline(base_meds: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    matcher = get_matcher()
    enriched = []
    for idx, m in enumerate(base_meds):
        d_conf = float(m.get("drug_name_confidence", m.get("confidence", 0.85)))
        s_conf = float(m.get("strength_confidence", 0.0 if not m.get("strength") else m.get("confidence", 0.85)))
        f_conf = float(m.get("frequency_confidence", m.get("confidence", 0.85)))
        du_conf = float(m.get("duration_confidence", m.get("confidence", 0.85)))
        safety = matcher.evaluate_medication_safety(
            m.get("drug_name", ""),
            strength=m.get("strength"),
            drug_name_confidence=d_conf,
            strength_confidence=s_conf,
        )
        snapped_brand = safety["canonical_brand"] if (safety["matched"] and safety["match_score"] >= 80.0) else m.get("drug_name")
        snapped_salt = safety["generic_salt"] or m.get("generic_salt")
        resolved_strength = m.get("strength")
        suggested_strength = safety["strength"] if (not resolved_strength and safety["dose_action"] == "auto_suggest_single_strength") else None
        enriched.append({
            "med_index": idx,
            "raw_drug_name": m.get("drug_name"),
            "drug_name": snapped_brand,
            "generic_salt": snapped_salt,
            "rxcui": safety.get("rxcui"),
            "strength": resolved_strength,
            "suggested_strength": suggested_strength,
            "frequency": m.get("frequency"),
            "duration": m.get("duration"),
            "source_region": m.get("source_region", f"Line {idx + 1}"),
            "confidence": round(float(m.get("confidence", min(d_conf, s_conf if resolved_strength else d_conf))), 2),
            "drug_name_confidence": round(max(d_conf, safety["match_score"] / 100.0 if safety["matched"] else d_conf), 2),
            "strength_confidence": round(s_conf, 2),
            "frequency_confidence": round(f_conf, 2),
            "duration_confidence": round(du_conf, 2),
            "formulary_match_score": safety["match_score"],
            "dose_action": safety["dose_action"],
            "single_standard_strength": safety["single_standard_strength"],
            "high_risk": safety["high_risk"],
            "strength_options": safety["strength_options"],
            "needs_verification": safety["needs_verification"],
            "verification_reason": safety["verification_reason"],
            "doctor_verified": False,
        })
    return enriched

class VerifyEditRequest(BaseModel):
    transcript_id: str
    med_index: int
    strength: Optional[str] = None
    drug_name: Optional[str] = None
    frequency: Optional[str] = None
    duration: Optional[str] = None
    action: str = "strength_picker_select"
    actor_type: str = "doctor"

@app.get("/health")
def health():
    return {
        "status": "ok",
        "gemini_api_key_configured": bool(os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")),
        "formulary_loaded": _matcher is not None,
        "formulary_index_present": (BASE_DIR / "prepared" / "formulary_index.pkl").exists(),
        "sample_image_present": SAMPLE_IMG.exists(),
        "cache_db": str(db_path()),
        "elevenlabs_configured": bool(os.environ.get("ELEVENLABS_API_KEY")),
        "edge_tts_available": __import__("voice_assistant").edge_tts_available(),
        "gtts_available": __import__("voice_assistant").gtts_available(),
        "voice_languages": ["en-IN", "hi-IN", "te-IN"],
    }

@app.post("/api/extract")
async def extract_prescription(
    file: Optional[UploadFile] = File(None),
    use_sample: bool = Form(False),
    bypass_cache: bool = Form(False),
    patient_id: Optional[str] = Form(None),
):
    t0 = time.perf_counter()
    if use_sample:
        if not SAMPLE_IMG.exists():
            raise HTTPException(
                status_code=404,
                detail="The bundled sample prescription is not available on this machine. Please choose a prescription image file and click 'Upload & Compare' instead.",
            )
        raw_bytes = SAMPLE_IMG.read_bytes()
        fname = SAMPLE_IMG.name
    elif file is not None:
        raw_bytes = await file.read()
        fname = file.filename or "upload.jpg"
    else:
        raise HTTPException(status_code=400, detail="Provide a prescription image or set use_sample=true")
    try:
        img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid image: {e}")
    phash = compute_dhash(img)
    sha256 = hashlib.sha256(raw_bytes).hexdigest()
    pid = (patient_id or "").strip() or None
    # Cache lookup is allowed only with an explicit patient_id so a dHash hit
    # cannot return another patient's transcript.
    if not bypass_cache and pid:
        hit = lookup_cache(phash, pid)
        if hit is not None:
            row, dist = hit
            latency_ms = round((time.perf_counter() - t0) * 1000, 1)
            return JSONResponse({
                "transcript_id": row["id"],
                "cache_status": "cached",
                "cache_badge": "Cached (instant)",
                "hamming_distance": dist,
                "perceptual_hash": phash,
                "status": row["status"],
                "model_version": row["model_version"],
                "hit_count": row["hit_count"] + 1,
                "latency_ms": latency_ms,
                "base_extraction": json.loads(row["base_extraction_json"]),
                "raw_ai_extraction": json.loads(row["raw_ai_extraction_json"]),
                "active_transcript": json.loads(row["active_transcript_json"]),
                "patient_id": row.get("patient_id"),
                "audit_history": get_audit_history(row["id"]),
            })
    api_key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    base_meds, model_ver = run_base_extraction(img, fname, api_key, raw_bytes)
    enriched = run_formulary_safety_pipeline(base_meds)
    status = "needs_verification" if any(m["needs_verification"] for m in enriched) else "ai_extracted"
    tid = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    conn = sqlite3.connect(db_path())
    conn.execute(
        "INSERT INTO prescription_transcripts (id, patient_id, perceptual_hash, image_sha256, status, model_version, base_extraction_json, raw_ai_extraction_json, active_transcript_json, hit_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
        (tid, pid, phash, sha256, status, model_ver, json.dumps(base_meds), json.dumps(enriched), json.dumps(enriched), now, now),
    )
    conn.execute(
        "INSERT INTO prescription_audit_log (transcript_id, actor_type, action, before_json, after_json, diff_summary, created_at) VALUES (?, 'ai_pipeline', 'initial_extraction', NULL, ?, ?, ?)",
        (tid, json.dumps(enriched), f"Initial extraction ({len(enriched)} meds, model={model_ver})", now),
    )
    conn.commit()
    conn.close()
    latency_ms = round((time.perf_counter() - t0) * 1000, 1)
    return JSONResponse({
        "transcript_id": tid,
        "cache_status": "fresh",
        "cache_badge": "Fresh extraction",
        "hamming_distance": 0,
        "perceptual_hash": phash,
        "status": status,
        "model_version": model_ver,
        "hit_count": 1,
        "latency_ms": latency_ms,
        "base_extraction": base_meds,
        "raw_ai_extraction": enriched,
        "active_transcript": enriched,
        "patient_id": pid,
        "audit_history": get_audit_history(tid),
    })

@app.post("/api/verify")
def verify_and_update_cache(req: VerifyEditRequest):
    conn = sqlite3.connect(db_path())
    conn.row_factory = sqlite3.Row
    row = conn.execute("SELECT * FROM prescription_transcripts WHERE id = ?", (req.transcript_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Transcript not found")
    payload = json.loads(row["active_transcript_json"])
    wrapped = isinstance(payload, dict)
    active = payload.get("medications") if wrapped else payload
    if not isinstance(active, list) or req.med_index < 0 or req.med_index >= len(active):
        conn.close()
        raise HTTPException(status_code=400, detail="Invalid med_index")
    before = json.loads(json.dumps(active[req.med_index]))
    target = active[req.med_index]
    changes = []
    if req.strength is not None:
        changes.append(f"strength: {target.get('strength')} -> {req.strength}")
        target["strength"] = req.strength
        target["strength_confidence"] = 1.0
    if req.drug_name is not None:
        changes.append(f"drug_name: {target.get('drug_name')} -> {req.drug_name}")
        target["drug_name"] = req.drug_name
        target["drug_name_confidence"] = 1.0
    if req.frequency is not None:
        changes.append(f"frequency: {target.get('frequency')} -> {req.frequency}")
        target["frequency"] = req.frequency
        target["frequency_confidence"] = 1.0
    if req.duration is not None:
        changes.append(f"duration: {target.get('duration')} -> {req.duration}")
        target["duration"] = req.duration
        target["duration_confidence"] = 1.0
    target["needs_verification"] = False
    target["verification_reason"] = None
    target["doctor_verified"] = True
    target["confidence"] = 1.0
    new_status = "needs_verification" if any(m.get("needs_verification") for m in active) else "doctor_verified"
    now = datetime.now(timezone.utc).isoformat()
    diff_summary = f"Med #{req.med_index + 1} ({target['drug_name']}): " + (", ".join(changes) if changes else "Confirmed")
    stored = payload if wrapped else active
    if wrapped:
        payload["medications"] = active
        stored = payload
    conn.execute("UPDATE prescription_transcripts SET active_transcript_json = ?, status = ?, updated_at = ? WHERE id = ?", (json.dumps(stored), new_status, now, req.transcript_id))
    conn.execute("INSERT INTO prescription_audit_log (transcript_id, actor_type, action, before_json, after_json, diff_summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", (req.transcript_id, req.actor_type, req.action, json.dumps(before), json.dumps(target), diff_summary, now))
    conn.commit()
    conn.close()
    return {"transcript_id": req.transcript_id, "status": new_status, "active_transcript": active, "audit_history": get_audit_history(req.transcript_id)}

@app.get("/api/patients/{patient_id}/transcripts")
def patient_transcripts(patient_id: str):
    """Return only this patient's prescription rows. Never search by name."""
    if not patient_id.strip():
        raise HTTPException(status_code=400, detail="patient_id is required")
    conn = sqlite3.connect(db_path())
    conn.row_factory = sqlite3.Row
    rows = conn.execute(
        "SELECT id, patient_id, status, model_version, active_transcript_json, created_at, updated_at FROM prescription_transcripts WHERE patient_id = ? ORDER BY created_at ASC",
        (patient_id.strip(),),
    ).fetchall()
    conn.close()
    transcripts = []
    for row in rows:
        payload = json.loads(row["active_transcript_json"])
        if isinstance(payload, dict):
            meds = payload.get("medications") or []
            prescription_date = payload.get("prescription_date")
            documented = payload.get("documented_conditions") or []
            clinic = payload.get("clinic")
        else:
            meds = payload if isinstance(payload, list) else []
            prescription_date = None
            documented = []
            clinic = None
        transcripts.append({
            "transcript_id": row["id"],
            "patient_id": row["patient_id"],
            "status": row["status"],
            "model_version": row["model_version"],
            "prescription_date": prescription_date,
            "documented_conditions": documented,
            "clinic": clinic,
            "medications": meds,
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        })
    return {"patient_id": patient_id, "transcripts": transcripts}


@app.get("/", response_class=HTMLResponse)
def index():
    if not HTML_PATH.exists():
        raise HTTPException(status_code=500, detail=f"UI file missing: {HTML_PATH}. Make sure eval/index.html is present in the project.")
    return HTMLResponse(HTML_PATH.read_text(encoding="utf-8"))


sys.path.insert(0, str(BASE_DIR / "eval"))
from voice_assistant import router as voice_router
app.include_router(voice_router)


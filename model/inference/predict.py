#!/usr/bin/env python3
"""Standalone Medistory prescription extraction with the fine-tuned Qwen2.5-VL QLoRA adapters.

Examples:
  python inference/predict.py --image path/to/rx.jpg
  python inference/predict.py --image path/to/rx.jpg --adapter run2_ckpt300
  python inference/predict.py --image path/to/rx.jpg --formulary --out result.json

Decision support only. Output must be reviewed by a healthcare professional.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

REPO_ROOT = Path(__file__).resolve().parent.parent
ADAPTERS = {
    "step457": REPO_ROOT / "adapters" / "step457",
    "run2_ckpt300": REPO_ROOT / "adapters" / "run2_ckpt300",
}
FORMULARY_INDEX = REPO_ROOT / "formulary" / "formulary_index.pkl"
FENCE = chr(96) * 3

# Exact prompts used in prepared/unsloth_train_v2.jsonl (full-page prescription task).
SYS_PROMPT = (
    "You are Medistory Clinical OCR, an Indian medical prescription extraction model. "
    "Extract every prescribed medication into strict JSON with schema: "
    '{"medications": [{"drug_name": string, "generic_salt": string|null, "strength": string|null, '
    '"frequency": string|null, "duration": string|null, "confidence": float, '
    '"drug_name_confidence": float, "strength_confidence": float, "frequency_confidence": float, '
    '"duration_confidence": float, "needs_verification": bool, "verification_reason": string|null}]}. '
    "CRITICAL SAFETY RULES: (1) If a dose/strength is missing or illegible on the prescription, "
    "set strength to null, strength_confidence <= 0.4, needs_verification to true, and "
    "verification_reason to 'missing_strength' (or 'multi_strength_picker_required' for "
    "high-risk/multi-strength drugs like insulin, glimepiride, metformin, warfarin). "
    "NEVER guess a missing dose. (2) If a drug/tablet name is unclear or low confidence (<0.85), "
    "set needs_verification to true and verification_reason to 'low_confidence_drug_name'."
)
USER_PROMPT = (
    "Extract all medications from this Indian handwritten prescription image into strict JSON. "
    "Do not hallucinate missing strengths."
)

MED_FIELDS = [
    "drug_name", "generic_salt", "strength", "frequency", "duration", "confidence",
    "drug_name_confidence", "strength_confidence", "frequency_confidence",
    "duration_confidence", "needs_verification", "verification_reason",
]


def _strip_fences(text: str) -> str:
    text = (text or "").strip()
    if text.startswith(FENCE):
        text = text[len(FENCE):]
        if text[:4].lower() == "json":
            text = text[4:]
    if text.endswith(FENCE):
        text = text[: -len(FENCE)]
    return text.strip()


def _coerce_med(obj: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(obj, dict):
        return None
    med = dict(obj)
    if med.get("drug_name") is None and "name" in obj:
        med["drug_name"] = obj["name"]
    for k in MED_FIELDS:
        med.setdefault(k, None)
    return med


def _salvage_objects(text: str) -> List[Dict[str, Any]]:
    """Recover complete {...} medication objects from truncated or malformed JSON."""
    objs: List[Dict[str, Any]] = []
    stack: List[int] = []
    in_str = False
    esc = False
    for i, ch in enumerate(text):
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == "{":
            stack.append(i)
        elif ch == "}" and stack:
            start = stack.pop()
            try:
                obj = json.loads(text[start:i + 1])
            except Exception:
                continue
            if isinstance(obj, dict) and ("drug_name" in obj or "name" in obj) and "medications" not in obj:
                objs.append(obj)
    return objs


def parse_meds_salvage(decoded: str) -> Dict[str, Any]:
    """Parse model output into medications, recovering from fences, bare arrays and truncation."""
    text = _strip_fences(decoded)
    parsed: Any = None
    candidates = [text]
    lo, hi = text.find("{"), text.rfind("}")
    if lo != -1 and hi > lo:
        candidates.append(text[lo:hi + 1])
    lo, hi = text.find("["), text.rfind("]")
    if lo != -1 and hi > lo:
        candidates.append(text[lo:hi + 1])
    for c in candidates:
        try:
            parsed = json.loads(c)
            break
        except Exception:
            continue

    meds: List[Dict[str, Any]] = []
    salvaged = False
    if isinstance(parsed, dict) and isinstance(parsed.get("medications"), list):
        meds = [m for m in (_coerce_med(x) for x in parsed["medications"]) if m]
    elif isinstance(parsed, list):
        meds = [m for m in (_coerce_med(x) for x in parsed) if m]
        salvaged = True
    elif isinstance(parsed, dict) and ("drug_name" in parsed or "name" in parsed):
        meds = [_coerce_med(parsed)]
        salvaged = True
    else:
        meds = [m for m in (_coerce_med(x) for x in _salvage_objects(text)) if m]
        salvaged = True
    return {"medications": meds, "salvaged": salvaged}


def _missing(v: Any) -> bool:
    return v is None or (isinstance(v, str) and v.strip().lower() in {"", "null", "none", "n/a", "na"})


def enforce_safety(meds: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Never present a missing strength as known; route uncertain lines to verification."""
    for m in meds:
        if _missing(m.get("strength")):
            m["strength"] = None
            m["needs_verification"] = True
            if not m.get("verification_reason"):
                m["verification_reason"] = "missing_strength"
        try:
            dnc = float(m.get("drug_name_confidence", m.get("confidence", 1.0)))
        except (TypeError, ValueError):
            dnc = 0.0
        if dnc < 0.85:
            m["needs_verification"] = True
            if not m.get("verification_reason"):
                m["verification_reason"] = "low_confidence_drug_name"
    return meds


def apply_formulary(meds: List[Dict[str, Any]], index_path: Path) -> List[Dict[str, Any]]:
    if not index_path.exists():
        raise FileNotFoundError(
            f"Formulary index not found at {index_path}. Run: python scripts/setup_weights.py"
        )
    sys.path.insert(0, str(REPO_ROOT / "scripts"))
    import formulary_matcher as fm  # noqa: E402

    fm.CACHE_PKL = index_path
    matcher = fm.FormularyMatcher(fm.build_index())
    out = []
    for m in meds:
        strength = None if _missing(m.get("strength")) else m.get("strength")
        try:
            dnc = float(m.get("drug_name_confidence", m.get("confidence", 1.0)))
        except (TypeError, ValueError):
            dnc = 0.0
        try:
            sc = m.get("strength_confidence")
            sc = None if sc is None else float(sc)
        except (TypeError, ValueError):
            sc = None
        safety = matcher.evaluate_medication_safety(
            str(m.get("drug_name") or ""), strength=strength,
            drug_name_confidence=dnc, strength_confidence=sc,
        )
        enriched = dict(m)
        enriched["formulary"] = {
            k: safety.get(k)
            for k in (
                "matched", "matched_brand", "match_score", "generic_salt", "salt", "strength",
                "dose_action", "strength_options", "high_risk", "needs_verification",
                "verification_reason", "all_verification_reasons", "phonetic_candidates",
                "strength_conflict",
            )
            if k in safety
        }
        # The matcher never fills in a strength the prescription did not show.
        if strength is None:
            enriched["strength"] = None
        if safety.get("needs_verification"):
            enriched["needs_verification"] = True
            if not enriched.get("verification_reason"):
                enriched["verification_reason"] = safety.get("verification_reason")
        out.append(enriched)
    return out


def load_model(adapter_dir: Path):
    weights = adapter_dir / "adapter_model.safetensors"
    if not weights.exists():
        raise FileNotFoundError(
            f"Adapter weights missing: {weights}\nRun: python scripts/setup_weights.py"
        )
    from unsloth import FastVisionModel

    model, tokenizer = FastVisionModel.from_pretrained(str(adapter_dir), load_in_4bit=True)
    FastVisionModel.for_inference(model)
    return model, tokenizer


def run_inference(model, tokenizer, image_path: Path, max_new_tokens: int = 1536) -> str:
    import torch
    from PIL import Image

    img = Image.open(image_path).convert("RGB")
    img.thumbnail((1024, 1024))
    messages = [
        {"role": "system", "content": [{"type": "text", "text": SYS_PROMPT}]},
        {"role": "user", "content": [{"type": "image"}, {"type": "text", "text": USER_PROMPT}]},
    ]
    input_text = tokenizer.apply_chat_template(messages, add_generation_prompt=True)
    inputs = tokenizer(img, input_text, add_special_tokens=False, return_tensors="pt").to(model.device)
    with torch.no_grad():
        out = model.generate(**inputs, max_new_tokens=max_new_tokens, do_sample=False, use_cache=True)
    return tokenizer.decode(out[0][inputs["input_ids"].shape[1]:], skip_special_tokens=True)


def main() -> int:
    ap = argparse.ArgumentParser(description="Medistory Qwen2.5-VL prescription extraction")
    ap.add_argument("--image", required=True, help="Prescription image file (file upload only)")
    ap.add_argument("--adapter", choices=sorted(ADAPTERS), default="step457",
                    help="step457 = production benchmarked adapter (default); run2_ckpt300 = Run 2 checkpoint")
    ap.add_argument("--adapter-dir", default=None, help="Override the adapter directory")
    ap.add_argument("--formulary", action="store_true", help="Run Formulary Matcher v2 on extracted lines")
    ap.add_argument("--formulary-index", default=str(FORMULARY_INDEX))
    ap.add_argument("--max-new-tokens", type=int, default=1536)
    ap.add_argument("--out", default=None, help="Write JSON result here (default: stdout)")
    ap.add_argument("--include-raw", action="store_true", help="Include the raw model text")
    args = ap.parse_args()

    image_path = Path(args.image)
    if not image_path.is_file():
        print(f"Image not found: {image_path}", file=sys.stderr)
        return 2
    adapter_dir = Path(args.adapter_dir) if args.adapter_dir else ADAPTERS[args.adapter]

    model, tokenizer = load_model(adapter_dir)
    decoded = run_inference(model, tokenizer, image_path, args.max_new_tokens)
    parsed = parse_meds_salvage(decoded)
    meds = enforce_safety(parsed["medications"])
    if args.formulary:
        meds = apply_formulary(meds, Path(args.formulary_index))

    result: Dict[str, Any] = {
        "image": str(image_path),
        "adapter": args.adapter if not args.adapter_dir else str(adapter_dir),
        "formulary_matcher_v2": bool(args.formulary),
        "json_salvaged": parsed["salvaged"],
        "medications": meds,
        "disclaimer": "Decision support only. A healthcare professional must verify every line before clinical use.",
    }
    if args.include_raw:
        result["raw_output"] = decoded
    text = json.dumps(result, indent=2, ensure_ascii=False)
    if args.out:
        Path(args.out).write_text(text, encoding="utf-8")
        print(f"Saved -> {args.out}")
    else:
        print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

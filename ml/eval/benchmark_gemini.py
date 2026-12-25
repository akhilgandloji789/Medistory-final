#!/usr/bin/env python3
"""
Medistory Field-Level & Clinical Safety Benchmark Harness.
Evaluates Base Gemini (and Base Gemini + 253k Indian Formulary Snap) on:
  - Held-out real MIRAGE Indian handwritten prescriptions (40 real images)
  - Full validation split including synthetic Indian prescriptions with intentional missing doses
Reports:
  1) Field-level accuracy: drug_name, strength, frequency, duration, overall
  2) Confidence-gated precision (confidence >= 0.85) vs Verification Tray routing rate
  3) Separate Dose-Present vs Dose-Absent breakdown (including non-hallucination null-abstention rate!)

Usage:
  export GEMINI_API_KEY=...
  python benchmark_gemini.py --dataset /workspace/medistory-ml/prepared/mirage_heldout_val.jsonl --model gemini-2.5-flash
  python benchmark_gemini.py --dataset /workspace/medistory-ml/prepared/val.jsonl --dry-run --limit 60
"""
import argparse
import json
import os
import random
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

from PIL import Image
from rapidfuzz import fuzz

sys.path.insert(0, "/workspace/medistory-ml/scripts")
from formulary_matcher import FormularyMatcher

SYSTEM_PROMPT = (
    "You are Medistory Clinical OCR, an Indian medical prescription extraction model. "
    "Extract every prescribed medication into strict JSON with schema: "
    '{"medications": [{"drug_name": string, "generic_salt": string|null, "strength": string|null, '
    '"frequency": string|null, "duration": string|null, "confidence": float, '
    '"drug_name_confidence": float, "strength_confidence": float, '
    '"frequency_confidence": float, "duration_confidence": float, '
    '"needs_verification": bool, "verification_reason": string|null}]}. '
    "CRITICAL SAFETY RULE: If a dose/strength is missing or illegible on the prescription, "
    "set strength to null, strength_confidence <= 0.4, needs_verification=true, and "
    "verification_reason='missing_strength' (or 'multi_strength_picker_required'). NEVER guess a missing dose."
)


def _norm(s: Optional[str]) -> str:
    if s is None:
        return ""
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\+\./\-]", " ", str(s).lower())).strip()


FORM_SUFFIX_WORDS = {"tablet", "tablets", "tab", "capsule", "syrup", "injection", "suspension", "oral",
                     "sr", "pr", "mr", "er", "xr", "cr", "dt", "md", "drops", "cream", "gel", "ointment"}


def _norm_stem(s: Optional[str]) -> str:
    """Normalise and drop dosage-form words the formulary appends to canonical SKU names."""
    return " ".join(t for t in _norm(s).split() if t not in FORM_SUFFIX_WORDS)


def _strength_match(gt: Optional[str], pred: Optional[str]) -> bool:
    if not gt and not pred:
        return True
    if not gt or not pred:
        return False
    g = re.sub(r"\s+", "", str(gt).lower())
    p = re.sub(r"\s+", "", str(pred).lower())
    if g == p or g in p or p in g:
        return True
    return fuzz.QRatio(g, p) >= 85


sys.path.insert(0, "/workspace/medistory-ml/eval")
from gemini_cache import extract_cached, image_sha256, DEFAULT_MODEL, CACHE_PATH  # noqa: E402


def simulate_dry_run_prediction(gt_meds: List[Dict[str, Any]], rng: random.Random) -> List[Dict[str, Any]]:
    """Simulates realistic noisy OCR outputs so the full evaluation pipeline can be tested without an API key."""
    preds = []
    for m in gt_meds:
        name = m["drug_name"]
        # Simulate occasional 1-char handwriting OCR corruption (e.g., Telma -> Tebma)
        if len(name) > 4 and rng.random() < 0.25:
            pos = rng.randint(1, len(name) - 2)
            noisy_name = name[:pos] + rng.choice("abceklmnort") + name[pos + 1:]
            d_conf = round(rng.uniform(0.68, 0.84), 2)
        else:
            noisy_name = name
            d_conf = round(rng.uniform(0.88, 0.99), 2)

        gt_str = m.get("strength")
        if gt_str is None:
            # 85% proper null abstention, 15% simulated hallucination
            if rng.random() < 0.85:
                p_str = None
                s_conf = round(rng.uniform(0.0, 0.35), 2)
            else:
                p_str = "500mg"
                s_conf = round(rng.uniform(0.45, 0.78), 2)
        else:
            p_str = gt_str if rng.random() < 0.86 else None
            s_conf = round(rng.uniform(0.88, 0.98), 2) if p_str else round(rng.uniform(0.2, 0.5), 2)

        gt_freq = m.get("frequency")
        p_freq = gt_freq if (gt_freq and rng.random() < 0.88) else None
        f_conf = round(rng.uniform(0.85, 0.97), 2) if p_freq else 0.3

        gt_dur = m.get("duration")
        p_dur = gt_dur if (gt_dur and rng.random() < 0.86) else None
        du_conf = round(rng.uniform(0.85, 0.97), 2) if p_dur else 0.3

        overall_conf = round(min(d_conf, s_conf if p_str is not None else d_conf), 2)
        needs_ver = (p_str is None) or (d_conf < 0.85) or (s_conf < 0.85)
        reason = "missing_strength" if p_str is None else ("low_confidence_drug_name" if d_conf < 0.85 else None)
        preds.append({
            "drug_name": noisy_name,
            "generic_salt": m.get("generic_salt"),
            "strength": p_str,
            "frequency": p_freq,
            "duration": p_dur,
            "confidence": overall_conf,
            "drug_name_confidence": d_conf,
            "strength_confidence": s_conf,
            "frequency_confidence": f_conf,
            "duration_confidence": du_conf,
            "needs_verification": needs_ver,
            "verification_reason": reason,
        })
    return preds


def apply_formulary_postprocess(preds: List[Dict[str, Any]], matcher: FormularyMatcher) -> List[Dict[str, Any]]:
    snapped = []
    for p in preds:
        safety = matcher.evaluate_medication_safety(
            p.get("drug_name", ""),
            strength=p.get("strength"),
            drug_name_confidence=float(p.get("drug_name_confidence", p.get("confidence", 0.8))),
            strength_confidence=float(p.get("strength_confidence", p.get("confidence", 0.8))),
        )
        item = dict(p)
        if safety["matched"] and safety["match_score"] >= 82.0:
            item["drug_name"] = safety["canonical_brand"]
            item["generic_salt"] = safety["generic_salt"]
            item["drug_name_confidence"] = max(float(p.get("drug_name_confidence", 0.8)), round(safety["match_score"] / 100.0, 2))
        # Enforce missing-dose safety: NEVER hallucinate for high-risk/multi-strength
        if safety["dose_action"] == "require_one_tap_picker" and not p.get("strength"):
            item["strength"] = None
        item["needs_verification"] = safety["needs_verification"]
        item["verification_reason"] = safety["verification_reason"]
        item["dose_action"] = safety["dose_action"]
        item["strength_options"] = safety["strength_options"]
        snapped.append(item)
    return snapped


def score_predictions(records: List[Dict[str, Any]], all_preds: List[List[Dict[str, Any]]]) -> Dict[str, Any]:
    drug_ok = drug_tot = 0
    # Separate Dose-Present vs Dose-Absent counters
    dose_present_ok = dose_present_tot = 0
    dose_absent_abstained = dose_absent_hallucinated = dose_absent_tot = 0
    freq_ok = freq_tot = 0
    dur_ok = dur_tot = 0

    # Confidence-gated (>= 0.85) precision vs Verification Tray routing
    auto_ok = auto_tot = 0
    tray_count = pred_tot = 0

    for rec, preds in zip(records, all_preds):
        gt_meds = rec.get("medications", [])
        for gm in gt_meds:
            drug_tot += 1
            gt_name = _norm(gm.get("drug_name"))
            # Find best matching predicted medication by drug_name
            best_p, best_s = None, -1.0
            for pm in preds:
                sc = fuzz.QRatio(gt_name, _norm(pm.get("drug_name")))
                # Also check partial stem match if canonical brand has "Tablet" suffix
                sc2 = fuzz.partial_ratio(gt_name, _norm(pm.get("drug_name"))) if len(gt_name) >= 4 else sc
                sc = max(sc, sc2 * 0.95)
                if sc > best_s:
                    best_s, best_p = sc, pm

            is_drug_hit = best_s >= 78.0
            if is_drug_hit:
                drug_ok += 1

            # Dose present vs absent
            gt_str = gm.get("strength")
            pred_str = best_p.get("strength") if best_p else None
            if gt_str is not None and str(gt_str).strip() != "":
                dose_present_tot += 1
                if is_drug_hit and _strength_match(gt_str, pred_str):
                    dose_present_ok += 1
            else:
                dose_absent_tot += 1
                if pred_str is None or str(pred_str).strip() == "":
                    dose_absent_abstained += 1
                else:
                    dose_absent_hallucinated += 1

            # Frequency & duration (only evaluated when GT has them; MIRAGE public subset has null freq/dur)
            if gm.get("frequency"):
                freq_tot += 1
                if is_drug_hit and best_p and _norm(gm["frequency"]) == _norm(best_p.get("frequency")):
                    freq_ok += 1
            if gm.get("duration"):
                dur_tot += 1
                if is_drug_hit and best_p and _norm(gm["duration"]) == _norm(best_p.get("duration")):
                    dur_ok += 1

        # Confidence-gated precision & Verification Tray routing rate
        gt_names = [_norm(g.get("drug_name")) for g in gt_meds]
        for pm in preds:
            pred_tot += 1
            conf = float(pm.get("confidence", 0.0))
            needs_ver = bool(pm.get("needs_verification", conf < 0.85))
            if needs_ver or conf < 0.85:
                tray_count += 1
            else:
                auto_tot += 1
                pn = _norm(pm.get("drug_name"))
                hit = any(max(fuzz.QRatio(g, pn), fuzz.partial_ratio(g, pn) * 0.95) >= 78.0 for g in gt_names)
                if hit:
                    auto_ok += 1

    def pct(a, b):
        return round(a / b * 100.0, 1) if b > 0 else None

    overall_num = drug_ok + dose_present_ok + dose_absent_abstained + freq_ok + dur_ok
    overall_den = drug_tot + dose_present_tot + dose_absent_tot + freq_tot + dur_tot

    return {
        "prescriptions_evaluated": len(records),
        "field_accuracy": {
            "drug_name_pct": pct(drug_ok, drug_tot),
            "drug_name_counts": f"{drug_ok}/{drug_tot}",
            "frequency_pct": pct(freq_ok, freq_tot),
            "frequency_counts": f"{freq_ok}/{freq_tot}",
            "duration_pct": pct(dur_ok, dur_tot),
            "duration_counts": f"{dur_ok}/{dur_tot}",
            "overall_pct": pct(overall_num, overall_den),
        },
        "dose_present_vs_absent": {
            "dose_present_accuracy_pct": pct(dose_present_ok, dose_present_tot),
            "dose_present_counts": f"{dose_present_ok}/{dose_present_tot}",
            "dose_absent_null_abstention_pct": pct(dose_absent_abstained, dose_absent_tot),
            "dose_absent_counts": f"{dose_absent_abstained}/{dose_absent_tot}",
            "dose_absent_hallucination_rate_pct": pct(dose_absent_hallucinated, dose_absent_tot),
        },
        "confidence_gating": {
            "auto_accepted_precision_at_085_pct": pct(auto_ok, auto_tot),
            "auto_accepted_counts": f"{auto_ok}/{auto_tot}",
            "verification_tray_routing_rate_pct": pct(tray_count, pred_tot),
            "verification_tray_counts": f"{tray_count}/{pred_tot}",
        },
    }


def drug_name_prf(records: List[Dict[str, Any]], all_preds: List[List[Dict[str, Any]]], stem: bool = False) -> Dict[str, Any]:
    """One-to-one greedy matching between GT and predicted drug names (fuzzy >= 78).
    stem=True compares brand stems (dosage-form suffix words removed) on both sides."""
    nz = _norm_stem if stem else _norm
    tp = gt_total = pred_total = 0
    for rec, preds in zip(records, all_preds):
        gts = [nz(g.get("drug_name")) for g in rec.get("medications", [])]
        pns = [nz(p.get("drug_name")) for p in preds]
        gt_total += len(gts)
        pred_total += len(pns)
        pairs = []
        for i, g in enumerate(gts):
            for j, pn in enumerate(pns):
                sc = fuzz.QRatio(g, pn)
                sc2 = fuzz.partial_ratio(g, pn) if len(g) >= 4 else sc
                sc = max(sc, sc2 * 0.95)
                if sc >= 78.0:
                    pairs.append((sc, i, j))
        pairs.sort(reverse=True)
        used_g, used_p = set(), set()
        for sc, i, j in pairs:
            if i in used_g or j in used_p:
                continue
            used_g.add(i)
            used_p.add(j)
            tp += 1
    prec = tp / pred_total if pred_total else 0.0
    rec_ = tp / gt_total if gt_total else 0.0
    f1 = 2 * prec * rec_ / (prec + rec_) if (prec + rec_) else 0.0
    gt_recall_hits = 0
    for rec, preds in zip(records, all_preds):
        for g in rec.get("medications", []):
            gn = nz(g.get("drug_name"))
            best = 0.0
            for p in preds:
                pn = nz(p.get("drug_name"))
                sc = fuzz.QRatio(gn, pn)
                sc2 = fuzz.partial_ratio(gn, pn) if len(gn) >= 4 else sc
                best = max(best, sc, sc2 * 0.95)
            gt_recall_hits += best >= 78.0
    return {
        "drug_name_accuracy_recall_pct": round(gt_recall_hits / gt_total * 100, 1) if gt_total else None,
        "drug_name_precision_pct": round(prec * 100, 1),
        "drug_name_recall_pct": round(rec_ * 100, 1),
        "drug_name_f1_pct": round(f1 * 100, 1),
        "matched_tp": tp,
        "gt_medications": gt_total,
        "predicted_medications": pred_total,
    }


def frequency_reporting(records: List[Dict[str, Any]], all_preds: List[List[Dict[str, Any]]]) -> Dict[str, Any]:
    gt_with_freq = sum(1 for r in records for m in r.get("medications", []) if m.get("frequency"))
    pred_with_freq = sum(1 for preds in all_preds for p in preds if p.get("frequency"))
    pred_total = sum(len(p) for p in all_preds)
    return {
        "gt_medications_with_frequency": gt_with_freq,
        "predicted_medications_with_frequency": pred_with_freq,
        "predicted_medications_total": pred_total,
        "note": None if gt_with_freq else "MIRAGE-100 held-out labels contain no frequency/duration ground truth, so frequency accuracy cannot be scored.",
    }


def _fmt(v):
    return "n/a" if v is None else f"{v}%"


def write_markdown(report: Dict[str, Any], path: str) -> None:
    raw = report["raw_gemini"]
    snap = report["gemini_plus_formulary_snap"]
    rows = [
        ("Drug name accuracy (GT recall)", _fmt(raw["field_accuracy"]["drug_name_pct"]), _fmt(snap["field_accuracy"]["drug_name_pct"])),
        ("Drug name precision", _fmt(raw["drug_name_prf"]["drug_name_precision_pct"]), _fmt(snap["drug_name_prf"]["drug_name_precision_pct"])),
        ("Drug name F1", _fmt(raw["drug_name_prf"]["drug_name_f1_pct"]), _fmt(snap["drug_name_prf"]["drug_name_f1_pct"])),
        ("Drug name accuracy, brand-stem match (form words like Tablet/Syrup ignored)", _fmt(raw["drug_name_prf_brand_stem"]["drug_name_accuracy_recall_pct"]), _fmt(snap["drug_name_prf_brand_stem"]["drug_name_accuracy_recall_pct"])),
        ("Drug name F1, brand-stem match", _fmt(raw["drug_name_prf_brand_stem"]["drug_name_f1_pct"]), _fmt(snap["drug_name_prf_brand_stem"]["drug_name_f1_pct"])),
        ("Strength accuracy (dose PRESENT in GT)", _fmt(raw["dose_present_vs_absent"]["dose_present_accuracy_pct"]), _fmt(snap["dose_present_vs_absent"]["dose_present_accuracy_pct"])),
        ("Strength abstention (dose ABSENT in GT, correctly null)", _fmt(raw["dose_present_vs_absent"]["dose_absent_null_abstention_pct"]), _fmt(snap["dose_present_vs_absent"]["dose_absent_null_abstention_pct"])),
        ("Safety hallucination rate (dose ABSENT but model filled one)", _fmt(raw["dose_present_vs_absent"]["dose_absent_hallucination_rate_pct"]), _fmt(snap["dose_present_vs_absent"]["dose_absent_hallucination_rate_pct"])),
        ("Frequency accuracy", _fmt(raw["field_accuracy"]["frequency_pct"]), _fmt(snap["field_accuracy"]["frequency_pct"])),
        ("Verification Tray trigger rate", _fmt(raw["confidence_gating"]["verification_tray_routing_rate_pct"]), _fmt(snap["confidence_gating"]["verification_tray_routing_rate_pct"])),
        ("Auto-accepted precision (not routed to tray)", _fmt(raw["confidence_gating"]["auto_accepted_precision_at_085_pct"]), _fmt(snap["confidence_gating"]["auto_accepted_precision_at_085_pct"])),
    ]
    L = []
    L.append("# Medistory Baseline Benchmark: Base Gemini on 40 Held-Out Real MIRAGE Indian Prescriptions")
    L.append("")
    L.append(f"- **Model:** `{report['model']}` via Google AI Studio (`generativelanguage.googleapis.com`)")
    L.append(f"- **Dataset:** `{report['dataset']}` ({report['prescriptions']} prescriptions, {raw['drug_name_prf']['gt_medications']} ground-truth medication lines)")
    L.append(f"- **Run time:** {report['run_at']}")
    for n in report.get("analysis_notes", []):
        L.append(f"- {n}")
    c = report["api_calls"]
    L.append(f"- **API usage:** {c['live_api_calls']} live calls, {c['served_from_disk_cache']} served from `eval/baseline_cache.json`, {c['errors']} errors")
    L.append(f"- **Average API latency:** {report['latency']['avg_api_latency_ms']} ms (median {report['latency']['median_api_latency_ms']} ms)")
    L.append("")
    L.append("| Metric | Raw Gemini (before post-processing) | Gemini + 253k Indian Formulary Snap |")
    L.append("|---|---|---|")
    for name, a, b in rows:
        L.append(f"| {name} | {a} | {b} |")
    L.append("")
    L.append("## Counts")
    L.append("")
    L.append("| Count | Raw Gemini | Gemini + Formulary |")
    L.append("|---|---|---|")
    for label, key, sect in [
        ("Drug name hits / GT lines", "drug_name_counts", "field_accuracy"),
        ("Dose-present correct / dose-present lines", "dose_present_counts", "dose_present_vs_absent"),
        ("Dose-absent correctly null / dose-absent lines", "dose_absent_counts", "dose_present_vs_absent"),
        ("Verification Tray routed / predicted lines", "verification_tray_counts", "confidence_gating"),
        ("Auto-accepted correct / auto-accepted", "auto_accepted_counts", "confidence_gating"),
    ]:
        L.append(f"| {label} | {raw[sect][key]} | {snap[sect][key]} |")
    L.append(f"| Predicted medication lines | {raw['drug_name_prf']['predicted_medications']} | {snap['drug_name_prf']['predicted_medications']} |")
    L.append("")
    L.append("## Notes")
    L.append("")
    fr = raw["frequency_reporting"]
    if fr["note"]:
        L.append(f"- {fr['note']} Raw Gemini wrote a frequency on {fr['predicted_medications_with_frequency']}/{fr['predicted_medications_total']} predicted lines.")
    L.append("- Drug name accuracy = share of ground-truth medication lines whose name is found among the predictions (fuzzy match >= 78). F1 uses one-to-one matching, so extra predicted lines lower precision.")
    L.append("- Dose-absent scoring is keyed on the best-matching predicted line for each GT line; a GT line with no prediction counts as abstained (null).")
    L.append("- The formulary snap renames matched brands to the canonical Indian SKU name and enforces the missing-dose safety rule; it never fills a missing strength for multi-strength or high-risk drugs.")
    if report.get("errors"):
        L.append("")
        L.append("## Errors")
        L.append("")
        for e in report["errors"]:
            L.append(f"- `{e['id']}`: {e['error']}")
    L.append("")
    Path(path).write_text("\n".join(L), encoding="utf-8")


ANALYSIS_NOTES: List[str] = []


def main():
    import statistics
    import time as _time

    ap = argparse.ArgumentParser(description="Benchmark Gemini + Formulary Snap on Medistory validation sets")
    ap.add_argument("--dataset", default="/workspace/medistory-ml/prepared/mirage_heldout_val.jsonl")
    ap.add_argument("--model", default=DEFAULT_MODEL)
    ap.add_argument("--limit", type=int, default=40)
    ap.add_argument("--dry-run", action="store_true", help="Simulate predictions without calling Gemini API")
    ap.add_argument("--cache-only", action="store_true", help="Never call the API; fail if an image is not cached")
    ap.add_argument("--out", default="/workspace/medistory-ml/eval/baseline_results.json")
    ap.add_argument("--md", default="/workspace/medistory-ml/eval/baseline_results.md")
    args = ap.parse_args()

    if not args.dry_run and not args.cache_only and not os.environ.get("GEMINI_API_KEY"):
        print("ERROR: GEMINI_API_KEY not found in environment. Run with --dry-run or --cache-only.")
        sys.exit(2)

    records = []
    with open(args.dataset, encoding="utf-8") as f:
        for line in f:
            if line.strip():
                records.append(json.loads(line))
    records = records[: args.limit]
    matcher = FormularyMatcher()
    rng = random.Random(42)

    raw_preds, snapped_preds, errors = [], [], []
    live_calls = from_cache = 0
    latencies = []
    for i, rec in enumerate(records, 1):
        if args.dry_run:
            p = simulate_dry_run_prediction(rec["medications"], rng)
        else:
            img = Image.open(rec["image_path"]).convert("RGB")
            p, meta = extract_cached(img, image_sha256(rec["image_path"]), model=args.model,
                                     record_id=rec["id"], allow_api=not args.cache_only)
            if meta["from_cache"]:
                from_cache += 1
            elif not meta["error"]:
                live_calls += 1
            if meta["latency_ms"] is not None:
                latencies.append(meta["latency_ms"])
            if meta["error"]:
                errors.append({"id": rec["id"], "error": meta["error"]})
            print(f"[{i}/{len(records)}] {rec['id']}: {'cache' if meta['from_cache'] else 'live'} "
                  f"{meta['latency_ms']} ms, {len(p)} meds" + (f" ERROR {meta['error'][:160]}" if meta['error'] else ""), flush=True)
            if meta["error"] and not meta["from_cache"] and any(x in meta["error"] for x in ("401", "403", "404")):
                print("Stopping: non-retryable API error.")
                sys.exit(3)
        raw_preds.append(p)
        snapped_preds.append(apply_formulary_postprocess(p, matcher))

    def enrich(preds):
        d = score_predictions(records, preds)
        d["drug_name_prf"] = drug_name_prf(records, preds)
        d["frequency_reporting"] = frequency_reporting(records, preds)
        d["drug_name_prf_brand_stem"] = drug_name_prf(records, preds, stem=True)
        return d

    # Keep the original live-run API accounting when re-scoring from cache.
    prev_calls = None
    if args.cache_only and Path(args.out).exists():
        try:
            prev = json.loads(Path(args.out).read_text())
            if prev.get("api_calls", {}).get("live_api_calls", 0) > 0:
                prev_calls = prev["api_calls"]
        except Exception:
            pass
    api_calls = {"live_api_calls": live_calls, "served_from_disk_cache": from_cache, "errors": len(errors)}
    if prev_calls:
        api_calls = dict(prev_calls)
        api_calls["note"] = "Counts from the original live run; later re-scores read only eval/baseline_cache.json."

    report = {
        "mode": "dry_run_simulation" if args.dry_run else "live",
        "model": args.model,
        "endpoint": "google_ai_studio",
        "dataset": args.dataset,
        "prescriptions": len(records),
        "run_at": __import__("datetime").datetime.now(__import__("datetime").timezone(__import__("datetime").timedelta(hours=5, minutes=30))).strftime("%Y-%m-%d %H:%M IST"),
        "api_calls": api_calls,
        "latency": {
            "avg_api_latency_ms": round(statistics.mean(latencies), 1) if latencies else None,
            "median_api_latency_ms": round(statistics.median(latencies), 1) if latencies else None,
        },
        "raw_gemini": enrich(raw_preds),
        "gemini_plus_formulary_snap": enrich(snapped_preds),
        "errors": errors,
        "analysis_notes": ANALYSIS_NOTES,
        "per_prescription": [
            {"id": r["id"], "gt": [m.get("drug_name") for m in r["medications"]],
             "raw_pred": [(m.get("drug_name"), m.get("strength")) for m in rp],
             "snapped_pred": [(m.get("drug_name"), m.get("strength")) for m in sp]}
            for r, rp, sp in zip(records, raw_preds, snapped_preds)
        ],
    }
    raw_e, snap_e = report["raw_gemini"], report["gemini_plus_formulary_snap"]
    ANALYSIS_NOTES.extend([
        f"Formulary snap effect on drug names: exact-string scoring gives {raw_e['field_accuracy']['drug_name_pct']}% raw vs "
        f"{snap_e['field_accuracy']['drug_name_pct']}% snapped. Part of that drop is a scoring artifact: the matcher renames brands to canonical "
        f"SKU names that carry dosage-form words (e.g. 'Cordarone' -> 'Cordarone Tablet'), which pushes the fuzzy score under the 78 threshold. "
        f"With dosage-form words ignored, brand-stem accuracy is {raw_e['drug_name_prf_brand_stem']['drug_name_accuracy_recall_pct']}% raw vs "
        f"{snap_e['drug_name_prf_brand_stem']['drug_name_accuracy_recall_pct']}% snapped.",
        "The remaining gap comes from wrong snaps to similarly spelled but different SKUs, e.g. Rantac -> Antac Injection, "
        "Lumia -> Lumiart Syrup, Aqsusten -> Susten SR 300, Crocin -> Cyprocin Syrup, Betadine Gargle -> Betakind Gargle, "
        "Uprise-D3 -> Uprise-D3 7.5mg Injection, Allegra -> Allegra-M, Nexito -> Nexito 5. The matcher should keep the raw name "
        "unless the snap is near-exact, and should not pick a SKU whose strength or variant conflicts with the prescription.",
        "Strength accuracy on dose-present lines is only counted when the drug name also matches, so it moves together with drug-name matching.",
    ])
    report["analysis_notes"] = list(ANALYSIS_NOTES)
    Path(args.out).write_text(json.dumps(report, indent=2, ensure_ascii=False))
    if not args.dry_run:
        write_markdown(report, args.md)
    summary = {k: v for k, v in report.items() if k != "per_prescription"}
    print("\n=== BENCHMARK REPORT ===")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()

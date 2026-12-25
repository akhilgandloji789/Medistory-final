#!/usr/bin/env python3
"""Re-score the cached 40 held-out MIRAGE Gemini responses with the v2 formulary matcher.
ZERO live API calls: reads eval/baseline_cache.json only (never writes it) and reuses the
scoring functions from eval/benchmark_gemini.py without modifying that file.
Outputs: eval/rescore_v2_results.json
"""
import json
import sys
from pathlib import Path

BASE = Path("/workspace/medistory-ml")
sys.path.insert(0, str(BASE / "eval"))
sys.path.insert(0, str(BASE / "scripts"))

import benchmark_gemini as bg  # noqa: E402  (read-only import)
from gemini_cache import load_cache, parse_medications, image_sha256, cache_key, DEFAULT_MODEL  # noqa: E402
from formulary_matcher import FormularyMatcher  # noqa: E402

records = [json.loads(l) for l in open(BASE / "prepared" / "mirage_heldout_val.jsonl") if l.strip()][:40]
cache = load_cache()
matcher = FormularyMatcher()

raw_preds, snapped_preds, missing = [], [], []
for rec in records:
    entry = cache.get(cache_key(DEFAULT_MODEL, image_sha256(rec["image_path"])))
    if entry is None or not entry.get("raw_text"):
        missing.append(rec["id"])
        raw_preds.append([])
    else:
        raw_preds.append(parse_medications(entry["raw_text"]))
    snapped_preds.append(bg.apply_formulary_postprocess(raw_preds[-1], matcher))


def enrich(preds):
    d = bg.score_predictions(records, preds)
    d["drug_name_prf"] = bg.drug_name_prf(records, preds)
    d["drug_name_prf_brand_stem"] = bg.drug_name_prf(records, preds, stem=True)
    return d


raw, snap = enrich(raw_preds), enrich(snapped_preds)


def row(label, getter):
    return label, getter(raw), getter(snap)


rows = [
    row("Drug name accuracy (GT recall)", lambda d: d["field_accuracy"]["drug_name_pct"]),
    row("Drug name F1", lambda d: d["drug_name_prf"]["drug_name_f1_pct"]),
    row("Drug name accuracy, brand-stem", lambda d: d["drug_name_prf_brand_stem"]["drug_name_accuracy_recall_pct"]),
    row("Drug name F1, brand-stem", lambda d: d["drug_name_prf_brand_stem"]["drug_name_f1_pct"]),
    row("Strength accuracy (dose present)", lambda d: d["dose_present_vs_absent"]["dose_present_accuracy_pct"]),
    row("Dose-absent hallucination rate", lambda d: d["dose_present_vs_absent"]["dose_absent_hallucination_rate_pct"]),
    row("Verification Tray routing rate", lambda d: d["confidence_gating"]["verification_tray_routing_rate_pct"]),
    row("Auto-accepted precision", lambda d: d["confidence_gating"]["auto_accepted_precision_at_085_pct"]),
]
print(f"records={len(records)} missing_cache={missing}")
print(f"{'metric':36s} {'raw':>8s} {'v2 snap':>8s}")
for label, a, b in rows:
    print(f"{label:36s} {str(a):>8s} {str(b):>8s}")

changes = []
for rec, rp, sp in zip(records, raw_preds, snapped_preds):
    for a, b in zip(rp, sp):
        if (a.get("drug_name") or "") != (b.get("drug_name") or ""):
            changes.append({"id": rec["id"], "raw": a.get("drug_name"), "snapped": b.get("drug_name")})
print(f"drug names changed by v2 snap: {len(changes)}")
for c in changes[:40]:
    print("  ", c)

out = {
    "records": len(records),
    "missing_cache": missing,
    "live_api_calls": 0,
    "raw_gemini": raw,
    "gemini_plus_formulary_v2": snap,
    "renamed_drug_names": changes,
}
(BASE / "eval" / "rescore_v2_results.json").write_text(json.dumps(out, indent=2, ensure_ascii=False))

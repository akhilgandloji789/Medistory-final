#!/usr/bin/env python3
"""Final apples-to-apples benchmark on the 40 held-out real MIRAGE prescriptions (174 GT lines).
ZERO Gemini API calls: reads eval/baseline_cache.json (read-only) and eval/qwen_mirage_preds.json.
Scoring reuses eval/benchmark_gemini.py functions unchanged."""
import json
import sys
from pathlib import Path

BASE = Path("/workspace/medistory-ml")
sys.path.insert(0, str(BASE / "eval"))
sys.path.insert(0, str(BASE / "scripts"))

import benchmark_gemini as bg  # noqa: E402
from gemini_cache import load_cache, parse_medications, image_sha256, cache_key, DEFAULT_MODEL  # noqa: E402
from formulary_matcher import FormularyMatcher  # noqa: E402
from accuracy_boosters import ensemble_merge  # noqa: E402

records = [json.loads(l) for l in open(BASE / "prepared" / "mirage_heldout_val.jsonl") if l.strip()]
assert len(records) == 40
cache = load_cache()
qwen_rows = {r["id"]: r for r in json.load(open(BASE / "eval" / "qwen_mirage_preds.json"))}
matcher = FormularyMatcher()

gem_raw, qwen_raw, missing = [], [], []
for rec in records:
    e = cache.get(cache_key(DEFAULT_MODEL, image_sha256(rec["image_path"])))
    if e is None or not e.get("raw_text"):
        missing.append(rec["id"])
        gem_raw.append([])
    else:
        gem_raw.append(parse_medications(e["raw_text"]))
    qwen_raw.append(list(qwen_rows[rec["id"]]["predicted"]))
assert not missing, missing

gem_fm = [bg.apply_formulary_postprocess(p, matcher) for p in gem_raw]
qwen_fm = [bg.apply_formulary_postprocess(p, matcher) for p in qwen_raw]
ens = [ensemble_merge({"medications": q}, {"medications": g}, matcher)["medications"] for q, g in zip(qwen_raw, gem_raw)]
# Same ensemble but on formulary-snapped inputs (reported as a variant)
ens_fm = [ensemble_merge({"medications": q}, {"medications": g}, matcher)["medications"] for q, g in zip(qwen_fm, gem_fm)]


def enrich(preds):
    d = bg.score_predictions(records, preds)
    d["drug_name_prf"] = bg.drug_name_prf(records, preds)
    d["drug_name_prf_brand_stem"] = bg.drug_name_prf(records, preds, stem=True)
    return d


configs = {
    "raw_gemini": ("Raw Gemini (gemini-3.5-flash-lite)", gem_raw),
    "gemini_plus_formulary_v2_sku": ("Gemini + Formulary Matcher v2 (SKU-strength polish)", gem_fm),
    "qwen_qlora_raw": ("Fine-tuned Qwen2.5-VL-7B QLoRA alone (step 457)", qwen_raw),
    "qwen_qlora_plus_formulary_v2_sku": ("Fine-tuned Qwen2.5-VL-7B QLoRA + Formulary Matcher v2", qwen_fm),
    "ensemble_gemini_qwen_formulary_v2": ("Dual-Model Ensemble (Gemini + Qwen + Formulary Matcher v2)", ens),
    "ensemble_on_formulary_snapped_inputs": ("Ensemble variant: inputs pre-snapped by Formulary Matcher v2", ens_fm),
}
results = {k: {"label": lab, **enrich(p)} for k, (lab, p) in configs.items()}


def metrics(d):
    return {
        "brand_stem_drug_accuracy_pct": d["drug_name_prf_brand_stem"]["drug_name_accuracy_recall_pct"],
        "strict_drug_accuracy_pct": d["field_accuracy"]["drug_name_pct"],
        "strict_drug_accuracy_counts": d["field_accuracy"]["drug_name_counts"],
        "strength_accuracy_dose_present_pct": d["dose_present_vs_absent"]["dose_present_accuracy_pct"],
        "strength_accuracy_counts": d["dose_present_vs_absent"]["dose_present_counts"],
        "missing_dose_hallucination_rate_pct": d["dose_present_vs_absent"]["dose_absent_hallucination_rate_pct"],
        "auto_accept_precision_pct": d["confidence_gating"]["auto_accepted_precision_at_085_pct"],
        "auto_accept_counts": d["confidence_gating"]["auto_accepted_counts"],
        "verification_tray_trigger_rate_pct": d["confidence_gating"]["verification_tray_routing_rate_pct"],
        "verification_tray_counts": d["confidence_gating"]["verification_tray_counts"],
        "predicted_lines": d["drug_name_prf"]["predicted_medications"],
        "drug_name_precision_pct": d["drug_name_prf"]["drug_name_precision_pct"],
        "drug_name_f1_pct": d["drug_name_prf"]["drug_name_f1_pct"],
    }


summary = {k: {"label": v["label"], **metrics(v)} for k, v in results.items()}
hdr = f"{'config':58s} {'stem':>6s} {'strict':>7s} {'str':>6s} {'halluc':>7s} {'autoP':>6s} {'tray':>6s} {'pred':>5s}"
print(hdr)
for k, m in summary.items():
    print(f"{m['label'][:58]:58s} {m['brand_stem_drug_accuracy_pct']!s:>6s} {m['strict_drug_accuracy_pct']!s:>7s} "
          f"{m['strength_accuracy_dose_present_pct']!s:>6s} {m['missing_dose_hallucination_rate_pct']!s:>7s} "
          f"{m['auto_accept_precision_pct']!s:>6s} {m['verification_tray_trigger_rate_pct']!s:>6s} {m['predicted_lines']:>5d}")
    print("   counts:", m["strict_drug_accuracy_counts"], m["strength_accuracy_counts"], "auto", m["auto_accept_counts"], "tray", m["verification_tray_counts"])

out = {
    "dataset": "prepared/mirage_heldout_val.jsonl (40 held-out real MIRAGE prescriptions, 174 GT medication lines)",
    "gemini_api_calls": 0,
    "sources": {"gemini": "eval/baseline_cache.json (gemini-3.5-flash-lite, cached)", "qwen": "eval/qwen_mirage_preds.json (Colab, Drive)"},
    "scoring": "eval/benchmark_gemini.py score_predictions / drug_name_prf (unchanged); fuzzy >= 78",
    "summary": summary,
    "details": results,
}
(BASE / "eval" / "final_mirage_benchmark.json").write_text(json.dumps(out, indent=2, ensure_ascii=False))

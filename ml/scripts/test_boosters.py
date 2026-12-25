#!/usr/bin/env python3
"""Fast unit/integration tests for the 4 Medistory accuracy algorithms (no API calls)."""
import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, "/workspace/medistory-ml/scripts")
from formulary_matcher import FormularyMatcher  # noqa: E402
from accuracy_boosters import (  # noqa: E402
    ensemble_merge, preprocess_rx_image, run_conditional_tta, run_conditional_self_consistency, make_tta_variants,
)

BASE = Path("/workspace/medistory-ml")
results = []


def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + ((" | " + str(detail)) if detail else ""))


def med(name, strength=None, freq=None, conf=0.9):
    return {"drug_name": name, "strength": strength, "frequency": freq, "duration": None, "confidence": conf,
            "drug_name_confidence": conf}


def main():
    matcher = FormularyMatcher()

    # ---------- Algorithm #1: conservative v2 formulary matcher ----------
    for raw, bad in [("Crocin", "cyprocin"), ("Rantac", "antac"), ("Lumia", "lumiart"), ("Aqsusten", "susten"),
                     ("Betadine Gargle", "betakind"), ("Allegra", "allegra-m"), ("Nexito", "nexito 5"), ("Dolo", "dolo-t")]:
        r = matcher.match(raw)
        check(f"#1 keep known brand {raw!r}", not str(r["canonical_brand"]).lower().startswith(bad) and r["matched"], r["canonical_brand"])
    t = matcher.match("Tebma 40")
    check("#1 OCR misspelling Tebma 40 -> Telma", t["matched"] and "telma" in t["canonical_brand"].lower(), t["canonical_brand"])
    s = matcher.evaluate_medication_safety("Telma", strength="650mg")
    check("#1 impossible strength Telma 650mg -> tray", s["needs_verification"] and s["verification_reason"] == "invalid_brand_strength", s["verification_reason"])
    s2 = matcher.evaluate_medication_safety("Telma", strength="40mg")
    check("#1 valid strength Telma 40mg stays consistent", s2.get("strength_consistent") is True)
    g = matcher.match("Glimy")
    check("#1 backward compat: Glimy missing dose -> picker", g["strength"] is None and g["dose_action"] == "require_one_tap_picker")
    check("#1 phonetic suggestions available", isinstance(matcher.match("Celin").get("phonetic_suggestions"), list))

    # ---------- Algorithm #2: dual-model ensemble ----------
    qwen = {"medications": [med("Telma", "40mg", "1-0-0", 0.88), med("Dolo", "650mg", "1-0-1", 0.86),
                            med("Pan", None, "1-0-0", 0.9), med("Azithral", "500mg", "1-0-0", 0.8)]}
    gem = {"medications": [med("Telma 40", "40 mg", "1-0-0", 0.9), med("Dolo", "500mg", "1-0-1", 0.84),
                           med("Pan", None, "1-0-0", 0.9), med("Montair LC", None, "0-0-1", 0.82)]}
    ens = ensemble_merge(qwen, gem, matcher)
    by = {m["drug_name"]: m for m in ens["medications"]}
    telma = next(m for m in ens["medications"] if m["drug_name"].startswith("Telma"))
    check("#2 agreement boosts confidence + auto-approves", telma["decision"] == "auto_approve" and telma["confidence"] > 0.9,
          (telma["decision"], telma["confidence"]))
    dolo = by["Dolo"]
    check("#2 strength disagreement -> tray with both candidates",
          dolo["decision"] == "verification_tray" and dolo["verification_reason"] == "model_disagreement"
          and dolo["ensemble_candidates"]["qwen"]["strength"] == "650mg" and dolo["ensemble_candidates"]["gemini"]["strength"] == "500mg",
          dolo.get("disagreement_fields"))
    pan = by["Pan"]
    check("#2 agreed missing strength still routed to tray (never guess)", pan["decision"] == "verification_tray" and pan["strength"] is None)
    check("#2 single-model lines routed to tray",
          by["Azithral"]["ensemble_agreement"] == "qwen_only" and by["Montair LC"]["ensemble_agreement"] == "gemini_only")

    # ---------- Algorithm #3: preprocessing + conditional TTA ----------
    img = sorted((BASE / "data" / "mirage_100" / "images").glob("*.jpg"))[0]
    tmp = tempfile.mkdtemp(prefix="booster_test_")
    pp = preprocess_rx_image(str(img), out_dir=tmp)
    check("#3 preprocess writes CLAHE/deskew/deshadow outputs", all(Path(p).exists() for p in pp["outputs"].values()),
          pp["document_type"])
    variants = make_tta_variants(str(img), out_dir=tmp)
    check("#3 three TTA variants exist", len(variants) == 3 and all(Path(p).exists() for p in variants.values()))
    syn = sorted((BASE / "data" / "synthetic_rx" / "images").glob("*.jpg"))[0]
    pp2 = preprocess_rx_image(str(syn), out_dir=tmp)
    check("#3 printed-vs-handwritten detector returns label", pp2["document_type"]["label"] in {"printed", "handwritten"},
          pp2["document_type"])

    calls = {"n": 0}

    def confident_extract(path):
        calls["n"] += 1
        return {"medications": [med("Telma", "40mg", "1-0-0", 0.95)]}

    out = run_conditional_tta(str(img), confident_extract)
    check("#3 TTA skipped when pass-1 confident", out["booster_meta"]["tta_triggered"] is False and calls["n"] == 1)

    seq = [
        {"medications": [med("Telma", "20mg", "1-0-0", 0.6), med("Dolo", None, "1-0-1", 0.62)]},
        {"medications": [med("Telma", "40mg", "1-0-0", 0.7), med("Dolo", None, "1-0-1", 0.66)]},
        {"medications": [med("Telma", "40mg", "1-0-0", 0.68), med("Dolo", None, "1-0-1", 0.6)]},
    ]
    calls["n"] = 0

    def low_extract(path):
        r = seq[min(calls["n"], len(seq) - 1)]
        calls["n"] += 1
        return r

    out = run_conditional_tta(str(img), low_extract, out_dir=tmp)
    telma = next(m for m in out["medications"] if m["drug_name"] == "Telma")
    dolo = next(m for m in out["medications"] if m["drug_name"] == "Dolo")
    check("#3 TTA triggers on low confidence and votes 40mg (2 of 3)",
          out["booster_meta"]["tta_triggered"] is True and calls["n"] == 3 and telma["strength"] == "40mg", telma["strength"])
    check("#3 TTA keeps missing dose null when all variants read null", dolo["strength"] is None and dolo["needs_verification"])

    # ---------- Algorithm #4: conditional self-consistency ----------
    calls["n"] = 0
    out = run_conditional_self_consistency(str(img), confident_extract)
    check("#4 self-consistency skipped when pass-1 confident", out["booster_meta"]["self_consistency_triggered"] is False and calls["n"] == 1)

    temps = []
    samples = [
        {"medications": [med("Augmentin", "625mg", "1-0-1", 0.65)]},
        {"medications": [med("Augmentin", "625 mg", "1-0-1", 0.7)]},
        {"medications": [med("Augmentin", "500mg", "1-0-0", 0.6)]},
    ]
    state = {"i": 0}

    def sampled_extract(path, temperature=0.1):
        if temperature == 0.1:
            return {"medications": [med("Augmentin", "500mg", "1-0-1", 0.62)]}
        temps.append(temperature)
        r = samples[state["i"] % len(samples)]
        state["i"] += 1
        return r

    out = run_conditional_self_consistency(str(img), sampled_extract, n_samples=3, temp=0.3)
    aug = out["medications"][0]
    check("#4 self-consistency triggers, samples at temp=0.3, consensus 625mg",
          out["booster_meta"]["self_consistency_triggered"] and temps == [0.3, 0.3, 0.3] and aug["strength"] == "625mg",
          (temps, aug["strength"]))
    check("#4 agreement confidence reported", "agreement_confidence" in aug, aug.get("agreement_confidence"))

    # ---------- SKU-strength polish: multi-SKU brands pick the SKU matching the written strength ----------
    a = matcher.evaluate_medication_safety("Augmentin", strength="625mg")
    check("#5 Augmentin 625mg -> Augmentin 625 Duo SKU (500mg + 125mg combined), not invalid_brand_strength",
          a.get("strength_consistent") is True and a.get("verification_reason") != "invalid_brand_strength"
          and "500mg" in str(a.get("generic_salt")) and "125mg" in str(a.get("generic_salt")),
          (a.get("generic_salt"), a.get("matched_sku"), a.get("verification_reason")))
    a2 = matcher.evaluate_medication_safety("Augmentin 625 Duo", strength="625mg")
    check("#5 Augmentin 625 Duo 625mg consistent (combined salt sum)",
          a2.get("strength_consistent") is True and a2.get("verification_reason") != "invalid_brand_strength",
          (a2.get("generic_salt"), a2.get("verification_reason")))
    a3 = matcher.evaluate_medication_safety("Augmentin", strength="375mg")
    check("#5 Augmentin 375mg -> 250mg + 125mg SKU",
          a3.get("strength_consistent") is True and "250mg" in str(a3.get("generic_salt")), a3.get("generic_salt"))
    c = matcher.evaluate_medication_safety("Cabgolin", strength="0.25 mg")
    check("#5 Cabgolin 0.25 mg -> Cabergoline (0.25mg) salt, not 0.5mg",
          "0.25mg" in str(c.get("generic_salt")).replace(" ", "") and c.get("strength_consistent") is True,
          (c.get("generic_salt"), c.get("matched_sku")))
    c2 = matcher.evaluate_medication_safety("Cabgolin 0.25", strength=None)
    check("#5 Cabgolin 0.25 (strength in name) -> 0.25mg salt",
          "0.25mg" in str(c2.get("generic_salt")).replace(" ", ""), c2.get("generic_salt"))
    t = matcher.evaluate_medication_safety("Thyronorm", strength="50 mcg")
    check("#5 Thyronorm 50 mcg -> Thyroxine (50mcg) salt, not 137mcg",
          "50mcg" in str(t.get("generic_salt")).replace(" ", "") and t.get("strength_consistent") is True,
          (t.get("generic_salt"), t.get("matched_sku")))
    t2 = matcher.evaluate_medication_safety("Thyronorm 50", strength=None)
    check("#5 Thyronorm 50 (strength in name) -> 50mcg salt",
          "50mcg" in str(t2.get("generic_salt")).replace(" ", "") and t2.get("verification_reason") != "invalid_brand_strength",
          (t2.get("generic_salt"), t2.get("verification_reason")))
    for nm, st in (("Deviry", "60k"), ("Deviry 60k", None)):
        d = matcher.evaluate_medication_safety(nm, strength=st)
        check(f"#5 safety: {nm!r} strength={st!r} stays invalid_brand_strength",
              d.get("needs_verification") is True and d.get("verification_reason") == "invalid_brand_strength",
              (d.get("verification_reason"), d.get("generic_salt")))
    d10 = matcher.evaluate_medication_safety("Deviry", strength="10mg")
    check("#5 Deviry 10mg valid -> 10mg salt", "10mg" in str(d10.get("generic_salt")).replace(" ", "")
          and d10.get("strength_consistent") is True, d10.get("generic_salt"))

    failed = [n for n, ok in results if not ok]
    print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
    if failed:
        print("FAILED:", failed)
        sys.exit(1)
    print("ALL BOOSTER TESTS PASSED")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""
Medistory post-training accuracy boosters (Algorithms #2, #3, #4).

#2 ensemble_merge(qwen_result, gemini_result, formulary_matcher)
   Dual-model ensemble with agreement scoring. Lines where Qwen2.5-VL and Gemini agree on drug name,
   strength and frequency get boosted confidence and are auto-approved (unless a safety rule fires).
   Disagreements, and lines seen by only one model, go to the Verification Tray carrying both candidates.

#3 preprocess_rx_image(image_path) + run_conditional_tta(image_path, extract_fn, conf_threshold=0.80)
   Adaptive CLAHE contrast enhancement, deskew, de-shadow, printed-vs-handwritten detector.
   Conditional 3-variant test-time augmentation (original, CLAHE high-contrast, deskewed+sharpened)
   with field-level majority voting, run ONLY when pass-1 confidence is below the threshold.

#4 run_conditional_self_consistency(image_path, extract_fn, n_samples=3, temp=0.3, conf_threshold=0.80)
   Multiple sampled passes with field-level consensus and calibrated agreement confidence, only for
   low-confidence prescriptions.

All functions return the strict Medistory schema {"medications": [...]} plus a "booster_meta" dict.
Missing strengths stay null: voting never invents a dose that the majority did not read.
"""
from __future__ import annotations

import inspect
import re
import tempfile
from collections import Counter
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

try:
    import cv2
except ImportError:  # ensemble_merge does not need OpenCV; image boosters do.
    cv2 = None
try:
    import numpy as np
except ImportError:
    np = None
from rapidfuzz import fuzz

FORM_WORDS = {"tab", "tablet", "cap", "capsule", "syp", "syr", "syrup", "inj", "injection", "t", "susp", "drops"}
FIELDS = ("drug_name", "strength", "frequency", "duration")


def _meds(result: Any) -> List[Dict[str, Any]]:
    if result is None:
        return []
    if isinstance(result, list):
        return [m for m in result if isinstance(m, dict)]
    if isinstance(result, dict):
        meds = result.get("medications", [])
        return [m for m in meds if isinstance(m, dict)] if isinstance(meds, list) else []
    return []


def _norm_name(s: Any) -> str:
    if s is None:
        return ""
    t = re.sub(r"[^a-z0-9\+\-]", " ", str(s).lower())
    toks = [x for x in t.split() if x not in FORM_WORDS]
    name = " ".join(toks).strip()
    # drop trailing strength numbers written inside the name ("Telma 40" == "Telma") for agreement checks
    stripped = re.sub(r"(\s+\d+(?:\.\d+)?\s*(?:mg|mcg|ml|gm|g|iu|k)?)+$", "", name).strip()
    return stripped or name


def _norm_strength(s: Any) -> Optional[str]:
    if s is None or str(s).strip() == "" or str(s).strip().lower() in {"null", "none", "n/a"}:
        return None
    return str(s).lower().replace(" ", "")


def _norm_text(s: Any) -> Optional[str]:
    if s is None or str(s).strip() == "":
        return None
    return re.sub(r"\s+", "", str(s).lower())


def _name_sim(a: Any, b: Any) -> float:
    na, nb = _norm_name(a), _norm_name(b)
    if not na or not nb:
        return 0.0
    return float(fuzz.QRatio(na, nb))


def _conf(m: Dict[str, Any]) -> float:
    for k in ("confidence", "drug_name_confidence"):
        v = m.get(k)
        if isinstance(v, (int, float)):
            return float(v)
    return 0.5


def result_confidence(result: Any) -> float:
    """Overall confidence of an extraction = mean medication confidence (0 if nothing extracted)."""
    meds = _meds(result)
    if not meds:
        return 0.0
    return float(sum(_conf(m) for m in meds) / len(meds))


def _align(base: List[Dict[str, Any]], other: List[Dict[str, Any]], threshold: float = 75.0) -> Dict[int, int]:
    """Greedy one-to-one alignment of medication lines by drug-name similarity. Returns base_idx -> other_idx."""
    pairs = []
    for i, a in enumerate(base):
        for j, b in enumerate(other):
            s = _name_sim(a.get("drug_name"), b.get("drug_name"))
            if s >= threshold:
                pairs.append((s, i, j))
    pairs.sort(reverse=True)
    used_a, used_b, mapping = set(), set(), {}
    for s, i, j in pairs:
        if i in used_a or j in used_b:
            continue
        used_a.add(i)
        used_b.add(j)
        mapping[i] = j
    return mapping


def _call_extract(extract_fn: Callable, image_path: str, temperature: Optional[float] = None) -> Any:
    """Call the user's extract function; pass temperature only if the function accepts it."""
    if temperature is not None:
        try:
            params = inspect.signature(extract_fn).parameters
            if "temperature" in params or any(p.kind == p.VAR_KEYWORD for p in params.values()):
                return extract_fn(image_path, temperature=temperature)
        except (TypeError, ValueError):
            pass
    return extract_fn(image_path)


def _field_vote(values: List[Any], normalizer: Callable[[Any], Any]) -> Tuple[Any, float]:
    """Majority vote. Ties involving null resolve to null (never guess a dose). Returns (raw winner, fraction)."""
    if not values:
        return None, 0.0
    keys = [normalizer(v) for v in values]
    counts = Counter(keys)
    top_n = counts.most_common(1)[0][1]
    tied = [k for k, n in counts.items() if n == top_n]
    top_key = None if (len(tied) > 1 and None in tied) else tied[0]
    winner = next((v for v, k in zip(values, keys) if k == top_key), None)
    return winner, top_n / len(values)


def _vote_passes(passes: List[List[Dict[str, Any]]]) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Field-level majority voting across passes, anchored on pass-1 lines, plus lines seen by a majority of passes."""
    base = passes[0]
    maps = [_align(base, p) for p in passes[1:]]
    voted: List[Dict[str, Any]] = []
    agree_scores: List[float] = []
    for i, bm in enumerate(base):
        group = [bm] + [p[mp[i]] for p, mp in zip(passes[1:], maps) if i in mp]
        item = dict(bm)
        support = len(group) / len(passes)
        field_agree: Dict[str, float] = {}
        for f in FIELDS:
            vals = [g.get(f) for g in group]
            norm = _norm_strength if f == "strength" else (_norm_name if f == "drug_name" else _norm_text)
            win, frac = _field_vote(vals, norm)
            if f == "drug_name" and not win:
                win = bm.get("drug_name")
            item[f] = win
            field_agree[f] = round(frac, 2)
        core = [field_agree["drug_name"], field_agree["strength"]]
        if any(g.get("frequency") for g in group):
            core.append(field_agree["frequency"])
        mean_field = float(np.mean(core))
        conf = 0.5 * float(np.mean([_conf(g) for g in group])) + 0.5 * mean_field * (support ** 0.5)
        item["confidence"] = round(min(0.99, conf), 2)
        item["vote_support"] = round(support, 2)
        item["field_agreement"] = field_agree
        if support < 0.5:
            item["needs_verification"] = True
            item["verification_reason"] = "low_vote_support"
        elif item.get("strength") in (None, ""):
            item["needs_verification"] = True
            item["verification_reason"] = item.get("verification_reason") or "missing_strength"
        elif mean_field < 0.67:
            item["needs_verification"] = True
            item["verification_reason"] = "vote_disagreement"
        agree_scores.append(mean_field)
        voted.append(item)

    extra_added = 0
    for p in passes[1:]:
        for m in p:
            if any(_name_sim(m.get("drug_name"), v.get("drug_name")) >= 75 for v in voted):
                continue
            count = sum(1 for q in passes if any(_name_sim(m.get("drug_name"), x.get("drug_name")) >= 80 for x in q))
            if count >= (len(passes) // 2 + 1):
                item = dict(m)
                item["vote_support"] = round(count / len(passes), 2)
                item["needs_verification"] = True
                item["verification_reason"] = "found_by_majority_variants_only"
                voted.append(item)
                extra_added += 1
    meta = {"passes": len(passes),
            "mean_field_agreement": round(float(np.mean(agree_scores)), 3) if agree_scores else 0.0,
            "extra_lines_added": extra_added}
    return voted, meta


# ----------------------------------------------------------------------------- Algorithm #2
def ensemble_merge(qwen_result: Any, gemini_result: Any, formulary_matcher: Any = None) -> Dict[str, Any]:
    """Dual-model ensemble (fine-tuned Qwen2.5-VL + Gemini) with agreement scoring."""
    q_meds, g_meds = _meds(qwen_result), _meds(gemini_result)
    mapping = _align(q_meds, g_meds)
    used_g = set(mapping.values())
    merged: List[Dict[str, Any]] = []
    stats: Counter = Counter()

    def safety(m: Dict[str, Any]) -> Dict[str, Any]:
        if formulary_matcher is None:
            return {}
        try:
            return formulary_matcher.evaluate_medication_safety(
                m.get("drug_name") or "",
                strength=m.get("strength"),
                drug_name_confidence=float(m.get("drug_name_confidence", _conf(m))),
                strength_confidence=m.get("strength_confidence"),
            )
        except Exception:
            return {}

    for i, q in enumerate(q_meds):
        if i in mapping:
            g = g_meds[mapping[i]]
            name_agree = _name_sim(q.get("drug_name"), g.get("drug_name")) >= 85.0
            str_agree = _norm_strength(q.get("strength")) == _norm_strength(g.get("strength"))
            freq_agree = _norm_text(q.get("frequency")) == _norm_text(g.get("frequency"))
            item = dict(q)
            item["ensemble_candidates"] = {"qwen": {k: q.get(k) for k in FIELDS}, "gemini": {k: g.get(k) for k in FIELDS}}
            base_conf = max(_conf(q), _conf(g))
            sf = safety(item)
            if name_agree and str_agree and freq_agree:
                item["confidence"] = round(min(0.99, base_conf + 0.10), 2)
                item["ensemble_agreement"] = "full"
                reason = sf.get("verification_reason")
                strength_missing = item.get("strength") in (None, "")
                safety_block = bool(sf.get("needs_verification")) and reason in {
                    "invalid_brand_strength", "multi_strength_picker_required"}
                if strength_missing or safety_block:
                    item["needs_verification"] = True
                    item["verification_reason"] = ("missing_strength" if strength_missing else reason)
                    item["decision"] = "verification_tray"
                    stats["agreed_but_safety_flag"] += 1
                else:
                    item["needs_verification"] = False
                    item["verification_reason"] = None
                    item["decision"] = "auto_approve"
                    stats["full_agreement_auto_approved"] += 1
            else:
                disagreements = [f for f, ok in (("drug_name", name_agree), ("strength", str_agree),
                                                 ("frequency", freq_agree)) if not ok]
                if _conf(g) > _conf(q):
                    for k in FIELDS:
                        item[k] = g.get(k)
                # if the models disagree on strength and either abstained, keep null (never guess)
                if not str_agree and (q.get("strength") in (None, "") or g.get("strength") in (None, "")):
                    item["strength"] = None
                item["confidence"] = round(min(_conf(q), _conf(g)) * 0.8, 2)
                item["ensemble_agreement"] = "partial"
                item["disagreement_fields"] = disagreements
                item["needs_verification"] = True
                item["verification_reason"] = "model_disagreement"
                item["decision"] = "verification_tray"
                stats["disagreement"] += 1
            if sf:
                item["generic_salt"] = item.get("generic_salt") or sf.get("generic_salt")
                item["formulary_match_score"] = sf.get("match_score")
                item["strength_options"] = sf.get("strength_options", [])
            merged.append(item)
        else:
            item = dict(q)
            item["ensemble_agreement"] = "qwen_only"
            item["ensemble_candidates"] = {"qwen": {k: q.get(k) for k in FIELDS}, "gemini": None}
            item["confidence"] = round(_conf(q) * 0.75, 2)
            item["needs_verification"] = True
            item["verification_reason"] = "single_model_only"
            item["decision"] = "verification_tray"
            stats["qwen_only"] += 1
            merged.append(item)

    for j, g in enumerate(g_meds):
        if j in used_g:
            continue
        item = dict(g)
        item["ensemble_agreement"] = "gemini_only"
        item["ensemble_candidates"] = {"qwen": None, "gemini": {k: g.get(k) for k in FIELDS}}
        item["confidence"] = round(_conf(g) * 0.75, 2)
        item["needs_verification"] = True
        item["verification_reason"] = "single_model_only"
        item["decision"] = "verification_tray"
        stats["gemini_only"] += 1
        merged.append(item)

    return {"medications": merged,
            "booster_meta": {"algorithm": "dual_model_ensemble", **dict(stats),
                             "tray_lines": sum(1 for m in merged if m.get("decision") == "verification_tray")}}


# ----------------------------------------------------------------------------- Algorithm #3
def _load_bgr(image_path: str) -> np.ndarray:
    img = cv2.imread(str(image_path), cv2.IMREAD_COLOR)
    if img is None:
        raise FileNotFoundError("Cannot read image: " + str(image_path))
    return img


def deshadow(gray: np.ndarray) -> np.ndarray:
    """Remove illumination gradients / phone shadows by dividing by a large-kernel background estimate."""
    k = max(15, (min(gray.shape[:2]) // 20) | 1)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    background = cv2.morphologyEx(gray, cv2.MORPH_CLOSE, kernel)
    background = cv2.GaussianBlur(background, (0, 0), k / 3.0)
    return cv2.divide(gray, background, scale=255)


def estimate_skew_angle(gray: np.ndarray) -> float:
    """Estimate small page skew (degrees) from the dominant orientation of ink pixels."""
    inv = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV | cv2.THRESH_OTSU)[1]
    coords = cv2.findNonZero(inv)
    if coords is None or len(coords) < 50:
        return 0.0
    angle = cv2.minAreaRect(coords)[-1]
    if angle > 45:
        angle -= 90
    if angle < -45:
        angle += 90
    if abs(angle) > 15:
        return 0.0
    return float(angle)


def rotate_bound(img: np.ndarray, angle: float) -> np.ndarray:
    if abs(angle) < 0.2:
        return img
    h, w = img.shape[:2]
    M = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
    return cv2.warpAffine(img, M, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_CONSTANT,
                          borderValue=(255, 255, 255))


def detect_printed_vs_handwritten(gray: np.ndarray) -> Dict[str, Any]:
    """Heuristic routing: printed text has uniform stroke width and component heights; handwriting varies."""
    inv = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV | cv2.THRESH_OTSU)[1]
    dist = cv2.distanceTransform(inv, cv2.DIST_L2, 3)
    stroke_vals = dist[dist > 0.5]
    stroke_cv = float(np.std(stroke_vals) / (np.mean(stroke_vals) + 1e-6)) if stroke_vals.size else 0.0
    n_labels, _, stats, _ = cv2.connectedComponentsWithStats(inv, connectivity=8)
    heights = stats[1:, cv2.CC_STAT_HEIGHT] if n_labels > 1 else np.array([])
    heights = heights[heights > 3]
    height_cv = float(np.std(heights) / (np.mean(heights) + 1e-6)) if heights.size else 0.0
    score = 0.5 * stroke_cv + 0.5 * min(height_cv, 2.0) / 2.0
    return {"label": "handwritten" if score >= 0.45 else "printed", "variance_score": round(score, 3),
            "stroke_width_cv": round(stroke_cv, 3), "component_height_cv": round(height_cv, 3)}


def preprocess_rx_image(image_path: str, out_dir: Optional[str] = None, clip_limit: float = 2.5) -> Dict[str, Any]:
    """Adaptive preprocessing: de-shadow -> deskew -> CLAHE (stronger clip for handwritten pages)."""
    gray = cv2.cvtColor(_load_bgr(image_path), cv2.COLOR_BGR2GRAY)
    doc_type = detect_printed_vs_handwritten(gray)
    ds = deshadow(gray)
    angle = estimate_skew_angle(ds)
    desk = rotate_bound(ds, angle)
    clip = clip_limit + (1.0 if doc_type["label"] == "handwritten" else 0.0)
    clahe = cv2.createCLAHE(clipLimit=clip, tileGridSize=(8, 8)).apply(desk)
    out_dir_p = Path(out_dir) if out_dir else Path(tempfile.mkdtemp(prefix="medistory_prep_"))
    out_dir_p.mkdir(parents=True, exist_ok=True)
    stem = Path(image_path).stem
    outputs = {}
    for name, arr in (("deshadowed", ds), ("deskewed", desk), ("clahe", clahe)):
        p = out_dir_p / (stem + "_" + name + ".jpg")
        cv2.imwrite(str(p), arr, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
        outputs[name] = str(p)
    return {"input": str(image_path), "document_type": doc_type, "skew_angle_deg": round(angle, 2),
            "clahe_clip_limit": clip, "outputs": outputs, "processed_path": outputs["clahe"]}


def make_tta_variants(image_path: str, out_dir: Optional[str] = None) -> Dict[str, str]:
    """Three variants: original, CLAHE high-contrast, deskewed + sharpened."""
    gray = cv2.cvtColor(_load_bgr(image_path), cv2.COLOR_BGR2GRAY)
    out_dir_p = Path(out_dir) if out_dir else Path(tempfile.mkdtemp(prefix="medistory_tta_"))
    out_dir_p.mkdir(parents=True, exist_ok=True)
    stem = Path(image_path).stem
    high = cv2.createCLAHE(clipLimit=4.0, tileGridSize=(8, 8)).apply(deshadow(gray))
    desk = rotate_bound(gray, estimate_skew_angle(gray))
    blur = cv2.GaussianBlur(desk, (0, 0), 1.2)
    sharp = cv2.addWeighted(desk, 1.6, blur, -0.6, 0)
    paths = {"original": str(image_path)}
    for name, arr in (("clahe_high_contrast", high), ("deskewed_sharpened", sharp)):
        p = out_dir_p / (stem + "_" + name + ".jpg")
        cv2.imwrite(str(p), arr, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
        paths[name] = str(p)
    return paths


def run_conditional_tta(image_path: str, extract_fn: Callable, conf_threshold: float = 0.80,
                        out_dir: Optional[str] = None) -> Dict[str, Any]:
    """Conditional 3-variant TTA: extra variants + field voting only if pass-1 confidence < threshold."""
    first = _call_extract(extract_fn, str(image_path))
    c1 = result_confidence(first)
    if c1 >= conf_threshold:
        return {"medications": _meds(first),
                "booster_meta": {"algorithm": "conditional_tta", "tta_triggered": False,
                                 "pass1_confidence": round(c1, 3), "threshold": conf_threshold, "extraction_calls": 1}}
    variants = make_tta_variants(image_path, out_dir)
    passes = [_meds(first)]
    for name in ("clahe_high_contrast", "deskewed_sharpened"):
        passes.append(_meds(_call_extract(extract_fn, variants[name])))
    voted, meta = _vote_passes(passes)
    return {"medications": voted,
            "booster_meta": {"algorithm": "conditional_tta", "tta_triggered": True, "pass1_confidence": round(c1, 3),
                             "threshold": conf_threshold, "extraction_calls": 3, "variants": variants, **meta}}


# ----------------------------------------------------------------------------- Algorithm #4
def run_conditional_self_consistency(image_path: str, extract_fn: Callable, n_samples: int = 3, temp: float = 0.3,
                                     conf_threshold: float = 0.80) -> Dict[str, Any]:
    """Conditional self-consistency: confident pass 1 is returned as is; otherwise sample and vote."""
    first = _call_extract(extract_fn, str(image_path))
    c1 = result_confidence(first)
    if c1 >= conf_threshold:
        return {"medications": _meds(first),
                "booster_meta": {"algorithm": "conditional_self_consistency", "self_consistency_triggered": False,
                                 "pass1_confidence": round(c1, 3), "threshold": conf_threshold, "extraction_calls": 1}}
    passes = [_meds(_call_extract(extract_fn, str(image_path), temperature=temp)) for _ in range(max(1, n_samples))]
    voted, meta = _vote_passes(passes)
    for m in voted:
        agree = float(np.mean(list(m.get("field_agreement", {"drug_name": 1.0}).values())))
        m["agreement_confidence"] = round(agree * float(m.get("vote_support", 1.0)), 3)
        if m["agreement_confidence"] < 0.67:
            m["confidence"] = round(min(float(m.get("confidence", 0.5)), 0.5 + 0.5 * m["agreement_confidence"]), 2)
            m["needs_verification"] = True
            m["verification_reason"] = m.get("verification_reason") or "low_self_consistency"
    return {"medications": voted,
            "booster_meta": {"algorithm": "conditional_self_consistency", "self_consistency_triggered": True,
                             "pass1_confidence": round(c1, 3), "threshold": conf_threshold, "temperature": temp,
                             "extraction_calls": 1 + len(passes), **meta}}

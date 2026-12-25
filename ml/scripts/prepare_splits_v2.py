#!/usr/bin/env python3
"""
Build the expanded v2 QLoRA splits:
  prepared/unsloth_train_v2.jsonl
  prepared/unsloth_val_v2.jsonl
  prepared/split_summary_v2.json

TRAIN v2 = 3,500 synthetic Indian full-page Rx
         + 45 real MIRAGE train Rx (same 45 as v1)
         + 4,463 RxHandBD real South Asian handwritten word crops (Train_Set)
         + 10,000 synthetic Indian doctor-handwriting line images
           (HF nehaMe123/indian-doctor-handwriting-synthetic, train split)
VAL v2   = 40 strictly held-out real MIRAGE Rx (IDENTICAL to prepared/mirage_heldout_val.jsonl, never trained on)
         + 400 synthetic validation Rx (same 400 as v1)
         + 1,115 RxHandBD test word crops
         + 1,000 synthetic doctor-handwriting validation lines

Does not modify v1 split files or prepared/mirage_heldout_val.jsonl.
"""
import csv
import json
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, "/workspace/medistory-ml/scripts")
from prepare_splits import SYSTEM_PROMPT, enrich_med_schema  # noqa: E402
from formulary_matcher import FormularyMatcher  # noqa: E402

BASE = Path("/workspace/medistory-ml")
PREP = BASE / "prepared"

WORD_SYSTEM_PROMPT = (
    "You are Medistory Clinical OCR, an Indian medical handwriting reader. "
    "Transcribe the handwritten medicine word or line exactly as written, including any strength, "
    "and return strict JSON: {\"text\": string}. Do not guess letters that are not written."
)
WORD_USER_PROMPT = "Transcribe this handwritten prescription word/line image exactly into strict JSON."


def read_jsonl(p):
    return [json.loads(l) for l in open(p, encoding="utf-8") if l.strip()]


def page_record(rec):
    gt = json.dumps({"medications": rec["medications"]}, ensure_ascii=False)
    return {
        "id": rec["id"], "source": rec["source"], "image": rec["image_path"], "task": "full_page_rx",
        "messages": [
            {"role": "system", "content": [{"type": "text", "text": SYSTEM_PROMPT}]},
            {"role": "user", "content": [{"type": "image", "image": rec["image_path"]}, {"type": "text", "text":
                "Extract all medications from this Indian handwritten prescription image into strict JSON. Do not hallucinate missing strengths."}]},
            {"role": "assistant", "content": [{"type": "text", "text": gt}]},
        ],
    }


def word_record(rec_id, source, image_path, text):
    gt = json.dumps({"text": text}, ensure_ascii=False)
    return {
        "id": rec_id, "source": source, "image": str(image_path), "task": "word_crop_transcription",
        "messages": [
            {"role": "system", "content": [{"type": "text", "text": WORD_SYSTEM_PROMPT}]},
            {"role": "user", "content": [{"type": "image", "image": str(image_path)}, {"type": "text", "text": WORD_USER_PROMPT}]},
            {"role": "assistant", "content": [{"type": "text", "text": gt}]},
        ],
    }


def rxhandbd(split):
    root = BASE / "data" / "rxhandbd" / "extracted"
    csv_name, img_dir = ("Train_Label.csv", "Train_Set") if split == "train" else ("Test_Labels.csv", "Test_Set")
    out, missing = [], 0
    with open(root / csv_name, encoding="utf-8") as f:
        for row in csv.DictReader(f):
            img = root / img_dir / row["Images"].strip()
            if not img.exists():
                missing += 1
                continue
            text = row["Text"].strip()
            out.append(word_record(f"rxhandbd_{split}_{img.stem}", f"rxhandbd_word_{split}", img, text))
    return out, missing


def doctor_hw_lines(split):
    from datasets import load_from_disk
    ds = load_from_disk(str(BASE / "data" / "extra_candidates" / "doctor_hw_synthetic_hf"))[split]
    out_dir = BASE / "data" / "indian_doctor_hw_lines" / split
    out_dir.mkdir(parents=True, exist_ok=True)
    out = []
    for i, ex in enumerate(ds):
        p = out_dir / f"dhw_{split}_{i:05d}.jpg"
        if not p.exists():
            ex["image"].convert("RGB").save(p, format="JPEG", quality=92)
        out.append(word_record(f"dhw_{split}_{i:05d}", f"indian_doctor_hw_synthetic_line_{split}", p, ex["text"].strip()))
    return out


def main():
    matcher = FormularyMatcher()
    v1_train = read_jsonl(PREP / "train.jsonl")
    v1_val = read_jsonl(PREP / "val.jsonl")
    heldout = read_jsonl(PREP / "mirage_heldout_val.jsonl")

    mirage_train = [r for r in v1_train if r["source"] == "mirage_real_indian_rx"]
    syn_val_ids = {r["id"] for r in v1_val if r["source"] == "synthetic_indian_rx"}
    syn_val = [r for r in v1_val if r["source"] == "synthetic_indian_rx"]
    assert len(mirage_train) == 45, len(mirage_train)
    assert len(heldout) == 40 and all(r["source"] == "mirage_real_indian_rx" for r in heldout)
    heldout_ids = {r["id"] for r in heldout}
    assert not (heldout_ids & {r["id"] for r in mirage_train}), "held-out MIRAGE leaked into train"

    # All 3,500 synthetic pages: the original 1,600 train + 400 val + 1,500 newly generated (syn_rx_2000..3499) -> train,
    # keeping the same 400 synthetic validation pages as v1.
    manifest = read_jsonl(BASE / "data" / "synthetic_rx" / "manifest.jsonl")
    assert len(manifest) == 3500, len(manifest)
    old_enriched = {r["id"]: r for r in v1_train + v1_val if r["source"] == "synthetic_indian_rx"}
    syn_train = []
    for rec in manifest:
        if rec["id"] in syn_val_ids:
            continue
        if rec["id"] in old_enriched:
            syn_train.append(old_enriched[rec["id"]])
        else:
            rec = dict(rec)
            rec["medications"] = [enrich_med_schema(m, matcher) for m in rec["medications"]]
            syn_train.append(rec)
    assert len(syn_train) == 3100, len(syn_train)

    rx_tr, miss_tr = rxhandbd("train")
    rx_te, miss_te = rxhandbd("test")
    dhw_tr = doctor_hw_lines("train")
    dhw_va = doctor_hw_lines("validation")

    train = ([page_record(r) for r in mirage_train] + [page_record(r) for r in syn_train]
             + rx_tr + dhw_tr)
    val = ([page_record(r) for r in heldout] + [page_record(r) for r in syn_val]
           + rx_te + dhw_va)

    train_ids = {r["id"] for r in train}
    assert not (heldout_ids & train_ids)

    for name, rows in (("unsloth_train_v2.jsonl", train), ("unsloth_val_v2.jsonl", val)):
        (PREP / name).write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n", encoding="utf-8")

    summary = {
        "train_v2_total": len(train),
        "train_v2_breakdown": dict(Counter(r["source"] for r in train)),
        "val_v2_total": len(val),
        "val_v2_breakdown": dict(Counter(r["source"] for r in val)),
        "synthetic_total_generated": len(manifest),
        "synthetic_train_note": "3,100 synthetic train = original 1,600 + 1,500 new; the original 400 synthetic val pages stay in validation",
        "rxhandbd_missing_images": {"train": miss_tr, "test": miss_te},
        "mirage_heldout_in_train": len(heldout_ids & train_ids),
    }
    (PREP / "split_summary_v2.json").write_text(json.dumps(summary, indent=2))
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()

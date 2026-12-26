# Medistory Rx Model — Qwen2.5-VL-7B QLoRA for Indian Handwritten Prescription Extraction

Fine-tuned **Qwen2.5-VL-7B-Instruct** LoRA adapters that read an uploaded image of an Indian handwritten prescription and return every prescribed medication as strict JSON (drug name, generic salt, strength, frequency, duration, per-field confidence, and a verification flag). Includes **Formulary Matcher v2** (253,973 Indian Medicine Catalog SKUs), the training notebook, and the verified 40-prescription MIRAGE benchmark.

> **Clinical safety boundary.** This model is **decision support for healthcare professionals only**. It never makes an autonomous diagnosis, never prescribes, and never replaces a clinician's review. Every extracted line is meant to be checked by a qualified professional, and any line flagged `needs_verification` must go through the Verification Tray before use.

## Overview

| Item | Value |
|---|---|
| Task | Full-page handwritten Indian prescription → strict medications JSON |
| Base model | `unsloth/Qwen2.5-VL-7B-Instruct-bnb-4bit` |
| Method | QLoRA, 4-bit NF4 base, LoRA r=16, alpha=16, dropout=0.05, vision + language layers |
| Trainable parameters | 51,521,536 of 8.34B total (0.62%) |
| Input | Uploaded image file only (no live camera capture), resized to ≤ 1024 px on the long side |
| Output | `{"medications": [...]}` JSON, optionally enriched by Formulary Matcher v2 |
| Production adapter | `adapters/step457` (Run 1, benchmarked) |
| Experimental adapter | `adapters/run2_ckpt300` (Run 2, exact-prompt MIRAGE eval pending) |

### Safety rules built into the prompt and post-processing

- **Decision support only** for healthcare professionals; never autonomous diagnosis or prescribing.
- **File/image upload only.** No live camera capture.
- **Strict `patient_id` scoping** in the Medistory application: extracted records are only ever attached to, and read back for, the patient they belong to.
- **Never hallucinate missing strengths.** If a dose is missing or illegible, `strength` is `null`, `strength_confidence <= 0.4`, `needs_verification = true`, and `verification_reason` is `missing_strength` (or `multi_strength_picker_required` for high-risk / multi-strength drugs such as insulin, glimepiride, metformin, warfarin). `inference/predict.py` enforces this after parsing and never lets the formulary fill a strength the prescription did not show.
- Low-confidence drug names (`drug_name_confidence < 0.85`) are flagged `low_confidence_drug_name`.

## Repository layout

```
README.md                          This model card and setup guide
adapters/step457/                  Run 1 adapter configs, tokenizer, trainer state (weights via Release v1.0.0)
adapters/run2_ckpt300/             Run 2 checkpoint-300 configs, tokenizer, trainer state (weights via Release v1.0.0)
inference/predict.py               Standalone inference (either adapter, JSON salvage, optional Formulary Matcher v2)
scripts/setup_weights.py           One-command download of the Release v1.0.0 weight assets
scripts/formulary_matcher.py       Formulary Matcher v2
scripts/accuracy_boosters.py       Dual-model ensemble, preprocessing/TTA, self-consistency boosters
formulary/formulary_index.pkl      Prebuilt formulary index (via Release v1.0.0; not stored in git)
benchmarks/                        Benchmark report, results JSON, loss curve, dataset report, trainer state, scoring script
notebooks/train_qwen25_vl_qlora.ipynb  Training & evaluation notebook (Colab / Kaggle T4)
requirements.txt
```

The two `adapter_model.safetensors` files are about 206 MB each, above GitHub's 100 MB git file limit, so they are distributed as GitHub Release assets instead of being committed.

## Model architecture

- Base: `unsloth/Qwen2.5-VL-7B-Instruct-bnb-4bit` (Qwen2.5-VL 7B Instruct, pre-quantized 4-bit NF4).
- PEFT LoRA (`peft_type: LORA`, `task_type: CAUSAL_LM`), r = 16, lora_alpha = 16, lora_dropout = 0.05, bias none.
- Target modules: attention projections (`q_proj`, `k_proj`, `v_proj`, `o_proj`, `qkv`, `proj`) and MLP projections (`gate_proj`, `up_proj`, `down_proj`) in both the vision encoder and the language decoder.
- Trainable parameters: 51,521,536 / 8.34B = 0.62%.
- Training stack: Unsloth `FastVisionModel` + TRL `SFTTrainer` with `UnslothVisionDataCollator`, AdamW 8-bit, cosine schedule, fp16 on a Tesla T4 (16 GB).

## Dataset v2

| Split | Source | Count |
|---|---|---:|
| Train | Synthetic Indian full-page prescriptions (3,500 generated; 400 kept for validation) | 3,100 |
| Train | Real MIRAGE Indian prescriptions | 45 |
| Train | RxHandBD real South Asian handwritten word crops (word-crop booster) | 4,463 |
| Train | Synthetic Indian doctor-handwriting line images (HF `nehaMe123/indian-doctor-handwriting-synthetic`) | 10,000 |
| | **Total train** | **17,608** |
| Validation | **Strictly held-out real MIRAGE prescriptions (never in training)** | **40** |
| Validation | Synthetic validation pages | 400 |
| Validation | RxHandBD test word crops | 1,115 |
| Validation | Synthetic doctor-handwriting validation lines | 1,000 |
| | **Total validation** | **2,555** |

The 40 held-out MIRAGE prescriptions contain **174 ground-truth medication lines** and are the benchmark set below. `mirage_heldout_in_train = 0`. Word/line booster samples use a transcription target `{"text": ...}`; full pages use the strict medications JSON. Full source analysis: [`benchmarks/dataset_report.md`](benchmarks/dataset_report.md).

Sources: MIRAGE public subset (HF `chaithanyakota/100-handwritten-medical-records`), RxHandBD (Zenodo 18478741, MIT), Indian Medicine Catalog (GitHub `junioralive/Indian-Medicine-Dataset`, 253,973 SKUs), IndicRxNorm-LexMap-15K, and the project's own synthetic Indian prescription generator (13.56% of synthetic lines intentionally have `strength: null`).

## Training history

### Run 1 — `step-457` (production, benchmarked)

- Dataset v2 (17,608 train), 3 epochs planned, batch size 1 × gradient accumulation 8, learning rate 2e-4, seed 42, max sequence length 2048.
- Stopped at **step 457 (epoch 0.208)**, before the first scheduled checkpoint save at step 500; the final adapter was saved at that point.
- Validation loss: step 100 **0.1620**, step 200 **0.1187**, step 300 **0.1059** (best), step 400 **0.1228**.
- This is the adapter behind every Qwen row in the benchmark table.

### Run 2 — `checkpoint-300` (focused MIRAGE mix)

- Resumed from the step-457 adapter on **5,275 focused examples**: 15× real MIRAGE training prescriptions + 3,100 synthetic Rx + 750 RxHandBD word crops + 750 doctor-handwriting lines. Learning rate **1e-4**, seed **43**, 1 epoch planned (660 steps), eval/save every 100 steps, `save_total_limit=2`.
- Validation loss:
  - step 100: **0.0696**
  - step 200: **0.0694** (checkpoint later rotated out by `save_total_limit=2`)
  - step 300: **0.0766** (saved — `adapters/run2_ckpt300`)
  - step 400: **0.0804** (saved as `checkpoint-400`; training stopped early at **step 408** to avoid overfitting)
- **Status:** the exact-prompt MIRAGE evaluation of `checkpoint-300` is **pending** the next free GPU window. An earlier run printed 31.0% drug-name recall (54/174) with a plain QRatio ≥ 80 rule, but it had used a fallback prompt without the training JSON schema, so that number is not comparable. Until the exact-prompt eval is done, **`step457` remains the default production adapter**.

![Training vs validation loss](benchmarks/training_loss_curve.png)

## Verified benchmark — 40 held-out real MIRAGE prescriptions (174 GT lines)

Zero Gemini API calls: Gemini outputs come from a cache (`gemini-3.5-flash-lite`); Qwen outputs come from the step-457 adapter. Scoring uses the benchmark scorer (fuzzy ≥ 78 with partial-ratio support). Full report: [`benchmarks/FINAL_BENCHMARK_REPORT.md`](benchmarks/FINAL_BENCHMARK_REPORT.md), raw numbers: [`benchmarks/final_mirage_benchmark.json`](benchmarks/final_mirage_benchmark.json).

| Configuration | Brand-Stem Drug Acc. | Strict Drug Acc. | Strength Acc. (dose present) | Missing-Dose Hallucination (dose absent) | Auto-Accept Precision | Verification Tray Rate |
|---|---|---|---|---|---|---|
| a. Raw Gemini (`gemini-3.5-flash-lite`) | 75.9% | 72.4% (126/174) | 56.9% (33/58) | 38.8% | 73.4% (69/94) | 51.0% (98/192) |
| b. Gemini + Formulary Matcher v2 (SKU-strength polish) | 75.9% | 72.4% (126/174) | 56.9% (33/58) | 38.8% | 77.3% (51/66) | 65.6% (126/192) |
| c1. Fine-tuned Qwen2.5-VL-7B QLoRA alone (step 457) | 59.2% | 57.5% (100/174) | 51.7% (30/58) | 31.0% | 64.6% (51/79) | 63.3% (136/215) |
| c2. Fine-tuned Qwen2.5-VL-7B QLoRA + Formulary Matcher v2 | 59.2% | 57.5% (100/174) | 51.7% (30/58) | 31.0% | 96.8% (30/31) | 85.6% (184/215) |
| d. **Dual-Model Ensemble (Gemini + Qwen + Formulary Matcher v2)** | **78.7%** | **77.0% (134/174)** | **65.5% (38/58)** | 33.6% | **100.0% (18/18)** | 94.0% (281/299) |

Notes from the report:

- The Colab eval cell printed Qwen "Drug Name Recall 50/174 (28.7%)" using plain QRatio ≥ 80. The benchmark scorer also allows partial-ratio matches, hence 57.5% strict / 59.2% brand-stem. Both are measured, with different matching rules.
- The ensemble has the best drug and strength accuracy. Its auto-accept precision is 100%, but only 18 lines were auto-accepted. It outputs 299 lines because it keeps lines found by only one model and sends those to the tray, so its drug-name precision is 44.8%. The tray captures 281 of the 299 output lines (94.0%).
- Qwen alone has a lower missing-dose hallucination rate than Gemini (31.0% vs 38.8%) but reads drug names less accurately.
- The formulary matcher does not change drug-name, strength or hallucination accuracy for single-model rows; it changes the salt shown and the tray / auto-accept decisions.

`benchmarks/final_benchmark.py` is the scoring script as run in the original `medistory-ml` workspace. It imports `eval/benchmark_gemini.py`, `eval/gemini_cache.py`, the cached Gemini outputs and the held-out records, which are not part of this repository.

## Inference prompts (exact training prompts)

System prompt:

```text
You are Medistory Clinical OCR, an Indian medical prescription extraction model. Extract every prescribed medication into strict JSON with schema: {"medications": [{"drug_name": string, "generic_salt": string|null, "strength": string|null, "frequency": string|null, "duration": string|null, "confidence": float, "drug_name_confidence": float, "strength_confidence": float, "frequency_confidence": float, "duration_confidence": float, "needs_verification": bool, "verification_reason": string|null}]}. CRITICAL SAFETY RULES: (1) If a dose/strength is missing or illegible on the prescription, set strength to null, strength_confidence <= 0.4, needs_verification to true, and verification_reason to 'missing_strength' (or 'multi_strength_picker_required' for high-risk/multi-strength drugs like insulin, glimepiride, metformin, warfarin). NEVER guess a missing dose. (2) If a drug/tablet name is unclear or low confidence (<0.85), set needs_verification to true and verification_reason to 'low_confidence_drug_name'.
```

User prompt:

```text
Extract all medications from this Indian handwritten prescription image into strict JSON. Do not hallucinate missing strengths.
```

Using a different prompt changes the output format (for example a bare array, or text such as "Daily"/"High" landing in confidence fields), so always evaluate with these exact prompts.

## Quickstart

Requires a CUDA GPU (a free Colab/Kaggle T4 16 GB works) and Python 3.10+.

```bash
git clone https://github.com/akhilgandloji789/medistory-rx-model.git
cd medistory-rx-model
pip install -r requirements.txt

# Download adapter weights + formulary index from Release v1.0.0 (private repo: needs a token)
export GITHUB_TOKEN=<your GitHub token with read access to this repo>   # or: gh auth login
python scripts/setup_weights.py

python inference/predict.py --image path/to/rx.jpg
```

To expose the same extraction over HTTP for the Medistory website backend, start the GPU service after weights are present:

```bash
pip install -r service/requirements.txt
uvicorn service.app:app --host 0.0.0.0 --port 8090
```

`POST /predict` accepts a prescription image and returns the medications JSON from this inference path. The website backend still runs Gemini first, then calls that service only when `RX_MODEL_URL` is set and the document is classified as a prescription. See [`../docs/RX_MODEL_SERVICE.md`](../docs/RX_MODEL_SERVICE.md).

Options:

```bash
# Run 2 checkpoint instead of the default step-457 adapter
python inference/predict.py --image path/to/rx.jpg --adapter run2_ckpt300

# Add Formulary Matcher v2 (brand matching, salt, strength options, verification routing)
python inference/predict.py --image path/to/rx.jpg --formulary --out result.json

# Keep the raw model text in the output
python inference/predict.py --image path/to/rx.jpg --include-raw
```

If you already downloaded the release assets by hand (for example from the Releases page in a browser), skip the token:

```bash
python scripts/setup_weights.py --local-dir ~/Downloads
```

Generation settings: `max_new_tokens=1536`, `do_sample=False` (greedy), matching the evaluation runs. The output JSON contains `medications`, the adapter used, whether JSON salvage was needed, and a decision-support disclaimer.

### Manual weight download

From the [v1.0.0 release](https://github.com/akhilgandloji789/medistory-rx-model/releases/tag/v1.0.0):

| Asset | Unpack to |
|---|---|
| `medistory_qwen25_vl_lora_step457.zip` | `adapters/step457/` |
| `medistory_qwen25_vl_lora_run2_ckpt300.zip` | `adapters/run2_ckpt300/` |
| `formulary_index.pkl` | `formulary/formulary_index.pkl` |

The original training outputs are also in Google Drive under `Medistory-ML/` (`medistory_qwen25_vl_lora/` and `medistory_qwen25_vl_lora_run2/checkpoint-300/`).

## Formulary Matcher v2

`scripts/formulary_matcher.py` checks each predicted drug against 253,973 Indian Medicine Catalog SKUs:

1. Exact known-brand membership first, which keeps the model's own name (e.g. Crocin, Rantac, Allegra, Nexito).
2. Otherwise it snaps only when the candidate keeps token structure, first letter and dosage form and adds no variant/strength suffix.
3. Phonetic (Double Metaphone-style + Soundex) candidates are attached for the Verification Tray but never rename automatically.
4. A brand-strength consistency check flags impossible strengths (`invalid_brand_strength`), and the SKU-strength polish picks the salt of the SKU matching the written strength.

## Limitations

- Trained mostly on synthetic pages plus a small number of real MIRAGE prescriptions; handwriting styles outside these distributions may degrade accuracy.
- Drug-name accuracy of the Qwen adapter alone is below Gemini's on the held-out set; the Dual-Model Ensemble is the strongest configuration measured.
- `run2_ckpt300` has not yet been evaluated with the exact training prompt.
- Not a medical device. Outputs must be verified by a healthcare professional.

# Medistory ML

Prescription handwriting pipeline for Indian OPD workflows. Milestone 2 expands the training set, records a cached 40-Rx MIRAGE baseline, and adds formulary-matcher v2 plus post-training accuracy boosters. The Verification Tray, perceptual-hash typed-transcript cache, and missing-dose safety rule from Milestone 1 remain in place.

Built for **EY Techathon 7.0** reproducibility: every public source, split, and evaluation path used in this milestone is documented here.

## Pipeline

1. **Datasets**
   - **MIRAGE** public subset: 100 full-page handwritten Indian prescriptions (HF `chaithanyakota/100-handwritten-medical-records`)
   - **RxHandBD**: 11,156 cropped South Asian handwritten Rx word images (Zenodo `18478741`, MIT)
   - **IndicRxNorm-LexMap-15K**: multilingual Indic brand/generic → RxNorm mapping
   - **Indian Medicine Catalog**: 253,973 SKUs with brand, salt, price, and manufacturer
   - **Indian doctor handwriting lines**: HF `nehaMe123/indian-doctor-handwriting-synthetic` (10,000 train + 1,000 validation)
2. **Synthetic Rx generator** (`scripts/generate_synthetic_rx.py`) now produces **3,500** Indian clinic prescriptions (the original 2,000 plus 1,500 new pages) with real brands, `1-0-1` / `BD` / `TDS` frequencies, camera noise, and intentional missing doses so models learn to abstain rather than guess.
3. **253k formulary matcher v2** (`scripts/formulary_matcher.py`) keeps known Indian brands unless a snap is near-exact, strips catalog form words, and flags impossible brand/strength pairs. High-risk or multi-strength drugs still never receive a guessed dose.
4. **Accuracy boosters** (`scripts/accuracy_boosters.py`): dual-model ensemble merge, adaptive CLAHE / deskew / de-shadow preprocessing with conditional 3-variant TTA, and conditional self-consistency voting. Tests live in `scripts/test_boosters.py`.
5. **Splits** (`prepared/`)
   - v1 full-page splits remain: 1,645 train / 440 val, plus the 40-Rx MIRAGE held-out set
   - **v2 QLoRA splits: 17,608 train / 2,555 val** (`unsloth_train_v2.jsonl`, `unsloth_val_v2.jsonl`)
     - Train: 3,100 synthetic pages + 45 MIRAGE + 4,463 RxHandBD word crops + 10,000 doctor-handwriting lines
     - Val: 40 held-out MIRAGE + 400 synthetic pages + 1,115 RxHandBD test crops + 1,000 doctor-handwriting lines
   - The 40 MIRAGE evaluation prescriptions stay out of every training split. Every `.jsonl` file is under 50 MB.
6. **QLoRA fine-tuning** (`notebooks/train_qwen25_vl_qlora.ipynb`): Unsloth 4-bit Qwen2.5-VL on a free Kaggle/Colab T4, now pointed at the v2 17,608-sample train set. `scripts/vertex_gemini_sft.py` launches Gemini Flash SFT on Vertex AI.
7. **Evaluation & Verification Tray**
   - Cached 40-Rx MIRAGE baseline: `eval/baseline_results.md` / `eval/baseline_results.json`
   - Disk cache for Gemini responses: `eval/gemini_cache.py` (API key is read from the environment only)
   - v2 matcher re-score with zero live API calls: `eval/rescore_cached_v2.py` → `eval/rescore_v2_results.json`
   - `eval/test_app.py` + `eval/index.html`: FastAPI side-by-side OCR vs formulary-snapped transcript (image upload)
   - **Perceptual-hash typed-transcript cache**: 64-bit dHash (Hamming ≤ 6) returns a previously verified transcript instantly, scoped to the requesting `patient_id`
   - **Verification Tray**: low-confidence names, missing strengths, and multi-strength drugs stay unconfirmed until a clinician acts
   - **Voice Assistant** (`eval/clinical_engine.py`, `eval/voice_assistant.py`): patient_id-scoped 20-second clinical brief, grounded Q&A (`en-IN` / `hi-IN` / `te-IN`), same-salt duplicate radar, two-tier documented vs medication-indicated conditions, and a Spotlight command bar. Gemini is used only when `GEMINI_API_KEY` is set; otherwise answers stay deterministic. Upload remains image/file only.
   - `eval/supabase_schema.sql`: Postgres cache + append-only clinical audit log with RLS

## Baseline metrics (40 held-out real MIRAGE prescriptions, 174 GT medication lines)

Live run: `gemini-3.5-flash-lite`, 39 API calls + 1 cache hit, 0 errors. Full tables: `eval/baseline_results.md`.

| Metric | Raw Gemini | Gemini + formulary v1 snap | Gemini + formulary v2 snap |
|---|---:|---:|---:|
| Drug name accuracy (GT recall) | 72.4% | 54.0% | 72.4% |
| Drug name F1 | 67.8% | 50.8% | 67.8% |
| Brand-stem drug-name accuracy | 75.9% | 67.2% | 75.9% |
| Strength accuracy (dose present) | 56.9% | 25.9% | 56.9% |
| Dose-absent null abstention | 61.2% | 60.3% | 61.2% |
| Dose-absent hallucination rate | 38.8% | 39.7% | 38.8% |
| Auto-accepted precision (≥ 0.85) | 73.4% | 64.5% | **81.8%** |
| Verification Tray routing rate | 51.0% | 83.9% | 71.4% |

Formulary v2 raises auto-accepted precision by **8.4 points** versus raw Gemini (73.4% → 81.8%) and by 17.3 points versus the v1 snap (64.5% → 81.8%), without renaming correct brands to the wrong SKU. MIRAGE held-out labels have no frequency/duration ground truth, so those fields are not scored.

## Repository layout

```
dataset_report.md          Dataset inventory, v2 expansion, and booster notes
samples/                   Two synthetic Indian prescription images
scripts/                   Generator, formulary matcher v2, boosters, split builder, Vertex SFT
prepared/                  v1 JSONL splits, v2 17,608 / 2,555 QLoRA splits, MIRAGE held-out set
notebooks/                 Unsloth QLoRA notebook
eval/                      Cached MIRAGE baseline, Gemini cache, FastAPI test app, Supabase schema
```

Raw downloads, generated image corpora, virtualenvs, caches (`.db`, `.pkl`), Gemini disk cache, and secrets (`.env`) stay out of git. Recreate `data/` locally before regenerating images or rebuilding the formulary index.

## Quick start

```bash
python3 -m venv venv
source venv/bin/activate
pip install fastapi uvicorn pillow pandas rapidfuzz numpy opencv-python-headless google-genai

# Formulary safety checks (needs the 253k CSV under data/)
python scripts/formulary_matcher.py

# Accuracy booster checks (no API calls)
python scripts/test_boosters.py

# Dry-run MIRAGE benchmark (no API key)
python eval/benchmark_gemini.py --dataset prepared/mirage_heldout_val.jsonl --dry-run --limit 40

# Verification Tray + Voice Assistant demo
uvicorn test_app:app --app-dir eval --host 0.0.0.0 --port 8080

# Voice assistant tests (no live Gemini calls)
python -m pytest eval/test_voice_assistant.py -q
```

Live Gemini calls read `GEMINI_API_KEY` from the environment. Vertex SFT uses Application Default Credentials. Never commit keys, `.env` files, or local cache databases.

Voice playback uses ElevenLabs when `ELEVENLABS_API_KEY` is set. Otherwise `POST /api/voice/tts` synthesizes Indian English, Hindi, and Telugu with `edge-tts` (`en-IN-NeerjaNeural`, `hi-IN-SwaraNeural`, `te-IN-ShrutiNeural`) after `pip install -r requirements.txt`. If server TTS is unavailable, the UI falls back to browser speech with a Replay audio control.

## Safety rule

If a strength is missing, illegible, high-risk, or multi-strength, the pipeline sets `strength` to `null` and opens the Verification Tray. The model is trained and evaluated to abstain rather than invent a dose.

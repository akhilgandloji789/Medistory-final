# Medistory ML Pipeline — Dataset Analysis Report

Generated automatically from local downloads in `/workspace/medistory-ml/data/`.

## Executive Summary

| Dataset | Source | Records | Modality / Format | Languages | Auth Required? |
|---|---|---:|---|---|---|
| **MIRAGE Public Subset** | HF `chaithanyakota/100-handwritten-medical-records` | 100 | Full-page handwritten Indian Rx JPG + comma-separated drug list | English (Indian brands) | No (downloaded) |
| **RxHandBD** | Zenodo record `18478741` (MIT) | 11,156 images | Cropped handwritten South Asian Rx word images + CSV labels | English (South Asian Rx) | No (downloaded) |
| **IndicRxNorm-LexMap-15K** | HF `AXONVERTEX-AI-RESEARCH/IndicRxNorm-LexMap-15K` | 29,910 rows across 2 JSONL | Multilingual Indic drug/brand -> RxNorm/generic mapping | English, Hindi, Bengali, Hinglish, Banglish + Indic | No (downloaded) |
| **Indian Medicine Catalog** | GitHub `junioralive/Indian-Medicine-Dataset` | 253,973 (base) / 253,973 (updated) | Brand name, salt compositions, price (INR), pack size, manufacturer | English (Indian pharma) | No (downloaded) |
| **Medical Prescription Synthetic** | HF `chinmays18/medical-prescription-dataset` | 1,000 (800/100/100) | Structured `<s_ocr>` prescription annotations | English (Western brands) | No (downloaded) |
| **Doctor's Handwritten Prescription BD** | Kaggle `danialafridiisb/doctor-handwritten-prescription-bd-dataset` | 4,680 words (78 classes) | Cropped handwritten word images | English (South Asian Rx) | **Yes (Kaggle API token)** — not downloaded yet |

---

## 1. MIRAGE Public Subset (`chaithanyakota/100-handwritten-medical-records`)
- **Location**: `/workspace/medistory-ml/data/mirage_100/` (100 RGB JPGs exported to `images/`)
- **Record Count**: 100 full-page handwritten Indian prescriptions
- **Image Resolution**: min 664x422, max 2552x2824, average 1236x1060 px; modes: {'RGB': 96, 'L': 4}
- **Label Format**: Comma-separated uppercase Indian brand + dosage-form strings in `medicines` (e.g., `NIVEOLI MDI, LEVOLIN INHALER MDI, MONTAIR FX TAB`). Note: frequency/duration are not labelled in this public subset — only drug brand + form/strength.
- **Missing / Null Labels**: 15 / 100 (15.0%)
- **Medications per Prescription**: min 0, max 11, avg 3.44 (total 344 mentions)
- **Top Indian Brands / Mentions in MIRAGE-100**:
  - `MONTAIR FX TAB`: 7
  - `FOLVITE 5MG TAB`: 5
  - `REJUNEX CD3 TAB`: 4
  - `ALLEGRA SYR`: 4
  - `ZINCOVIT SYP`: 4
  - `BETADINE GARGLE`: 3
  - `VOLIX 0.3MG TAB`: 3
  - `AUGMENTIN 325MG TAB`: 3
  - `UPRISE D3 60K CAP`: 3
  - `ECOSPRIN TAB 75MG`: 3
  - `UPRISE D3 60K TAB`: 3
  - `NEXITO 10MG TAB`: 3
  - `1-AL AX CAP  3`: 3
  - `LEVOLIN INHALER MDI`: 2
  - `NEXITO 5MG TAB`: 2

## 2. RxHandBD Handwritten Prescription Word Dataset (Zenodo `18478741`)
- **Location**: `/workspace/medistory-ml/data/rxhandbd/extracted/`
- **Total Image Files**: 11,156 (both processed `RxHandBD` and `RxHand Original` archives extracted)
- **Sampled Average Word Resolution** (300 images): 128x128 px
- **Metadata CSVs Found**: 3
  - `Train_Label.csv`: **4,463 rows**, columns `['Images', 'Text']`, nulls `{'Images': 0, 'Text': 0}`
  - `Test_Labels.csv`: **1,115 rows**, columns `['Images', 'Text']`, nulls `{'Images': 0, 'Text': 0}`
  - `Prescription_Labels.csv`: **5,578 rows**, columns `['Images', 'Text', 'Unnamed: 2', 'Unnamed: 3', 'Unnamed: 4', 'Unnamed: 5', 'Unnamed: 6', 'Unnamed: 7', 'Unnamed: 8', 'Unnamed: 9', 'Unnamed: 10', 'Unnamed: 11', 'Unnamed: 12', 'Unnamed: 13', 'Unnamed: 14']`, nulls `{'Images': 0, 'Text': 0, 'Unnamed: 2': 5578, 'Unnamed: 3': 5578, 'Unnamed: 4': 5578, 'Unnamed: 5': 5578, 'Unnamed: 6': 5578, 'Unnamed: 7': 5578, 'Unnamed: 8': 5578, 'Unnamed: 9': 5578, 'Unnamed: 10': 5578, 'Unnamed: 11': 5578, 'Unnamed: 12': 5578, 'Unnamed: 13': 5578, 'Unnamed: 14': 5578}`

## 3. IndicRxNorm-LexMap-15K (`AXONVERTEX-AI-RESEARCH/IndicRxNorm-LexMap-15K`)
- **Location**: `/workspace/medistory-ml/data/indic_rxnorm/raw/`
- **`adaptive_upload_indicrxnorm_lexmap_15k.jsonl`**: **15,000 rows**, keys: `['id', 'prompt', 'completion', 'context', 'language', 'language_code', 'task_type']`
  - Language distribution: `{'Hindi': 3750, 'Bengali': 3750, 'Hinglish': 3750, 'Banglish': 3750}`
- **`multilingual_rxnorm_normalization.jsonl`**: **14,910 rows**, keys: `['prompt', 'completion', 'enhanced_prompt', 'enhanced_completion', 'context', 'id', 'language', 'language_code', 'task_type']`
  - Language distribution: `{'Banglish': 3736, 'Hindi': 3727, 'Hinglish': 3725, 'Bengali': 3722}`

## 4. Indian Medicine Catalog (`junioralive/Indian-Medicine-Dataset`)
- **Location**: `/workspace/medistory-ml/data/indian_medicine_catalog/`
- **`indian_medicine_data.csv`**: **253,973 rows**, columns: `['id', 'name', 'price(₹)', 'Is_discontinued', 'manufacturer_name', 'type', 'pack_size_label', 'short_composition1', 'short_composition2']`
- **`updated_indian_medicine_data.csv`**: **253,973 rows**, columns: `['id', 'name', 'price', 'Is_discontinued', 'manufacturer_name', 'type', 'pack_size_label', 'short_composition1', 'short_composition2', 'salt_composition', 'medicine_desc', 'side_effects', 'drug_interactions']`
- **Missing Rates (%)** in `indian_medicine_data.csv`: `{'id': 0.0, 'name': 0.0, 'price(₹)': 0.0, 'Is_discontinued': 0.0, 'manufacturer_name': 0.0, 'type': 0.0, 'pack_size_label': 0.0, 'short_composition1': 0.0, 'short_composition2': 55.83}`
- **Top Generic Salt Compositions**:
  - `Aceclofenac (100mg) `: 6,930 SKUs
  - `Domperidone (30mg) `: 5,126 SKUs
  - `Cefixime (200mg) `: 3,532 SKUs
  - `Diclofenac (50mg) `: 3,140 SKUs
  - `Domperidone (10mg) `: 3,088 SKUs
  - `Levocetirizine (5mg) `: 2,656 SKUs
  - `Pantoprazole (40mg)`: 2,643 SKUs
  - `Telmisartan (40mg) `: 2,314 SKUs
  - `Ofloxacin (200mg) `: 2,308 SKUs
  - `Glimepiride (2mg) `: 2,169 SKUs
  - `Nimesulide (100mg) `: 2,151 SKUs
  - `Amoxycillin  (500mg) `: 2,123 SKUs

## 5. Chinmay Synthetic Medical Prescription Dataset (`chinmays18/medical-prescription-dataset`)
- **Location**: `/workspace/medistory-ml/data/chinmay_rx/`
- **Splits**: {'train': 800, 'validation': 100, 'test': 100} (total 1,000 structured prescription records)
- **Notes**: Contains Western drug names (Ibuprofen, Omeprazole, Prednisone) in Donut `<s_ocr>` format. Useful as formatting reference, while our custom Indian synthetic generator covers Indian brands, Indian frequencies (`1-0-1`, `BD`, `TDS`, `OD`, `AC`, `PC`), and missing-dose safety cases.

## 6. Pending Optional Kaggle Dataset (Auth Required)
- `danialafridiisb/doctor-handwritten-prescription-bd-dataset` (4,680 cropped South Asian drug word images, 78 classes) requires a Kaggle API token (`~/.kaggle/kaggle.json` or `KAGGLE_USERNAME` + `KAGGLE_KEY`). Because we already downloaded the full **RxHandBD** (5,578+ words) from Zenodo without auth, this does not block Milestone 1; adding it later is optional.
---

## 7. v2 Expansion (dataset maximization + accuracy algorithms)

### 7.1 Synthetic Indian handwritten prescriptions: 2,000 -> 3,500 full pages
- Location: `/workspace/medistory-ml/data/synthetic_rx/` (3,500 images + 3,500 JSON labels + `manifest.jsonl`).
- Generated with `scripts/generate_synthetic_rx.py` (now accepts a start index). Indices 0-1999 are byte-identical in the manifest to the original 2,000; indices 2000-3499 are new.
- Each page is seeded by its index and varies clinic letterheads, 14 handwriting fonts, ink colours, paper tint, ruled lines, phone shadows, grain, rotation (+/-3.2 deg), blur and JPEG quality.
- Intentional missing doses (`strength: null`): **13.56%** of medication lines (1,661 / 12,249), inside the 13-15% target.

### 7.2 Additional open datasets found (no login required)
| Dataset | Source | Records | Type | Used? |
|---|---|---:|---|---|
| Indian doctor handwriting synthetic | HF `nehaMe123/indian-doctor-handwriting-synthetic` | 10,000 train + 1,000 validation | 384x64 synthetic handwritten Indian medicine line images + text | **Yes**, exported to `data/indian_doctor_hw_lines/` as a line-transcription booster |
| Indian prescription synthetic | HF `nehaMe123/indian-prescription-synthetic` | 1,352 train + 500 validation | text labels present, but image column loads as empty (`None`) | No, images unavailable |
| Medical Prescription Handwritten Words | HF `avi-kai/...` and mirror `MMMuzammil/...` | 46 | tiny word-image set, no labels in the loaded split | No, too small / unlabelled |
| trocr-prescription-indian | HF `Aayooossss/trocr-prescription-indian` | 0 data files | model card only | No |

Zenodo search only returned RxHandBD (already downloaded) plus papers without data.

### 7.3 Expanded v2 QLoRA splits (`scripts/prepare_splits_v2.py`)
| Split | Source | Count |
|---|---|---:|
| `prepared/unsloth_train_v2.jsonl` | Synthetic full-page Rx (3,500 generated, minus the 400 kept for validation) | 3,100 |
| | Real MIRAGE train prescriptions | 45 |
| | RxHandBD train word crops (word-crop booster) | 4,463 |
| | Synthetic Indian doctor-handwriting lines | 10,000 |
| | **Total train** | **17,608** |
| `prepared/unsloth_val_v2.jsonl` | **Strictly held-out real MIRAGE (unchanged, never in train)** | **40** |
| | Synthetic validation pages (same 400 as v1) | 400 |
| | RxHandBD test word crops | 1,115 |
| | Synthetic doctor-handwriting validation lines | 1,000 |
| | **Total val** | **2,555** |

Note: the 3,500 synthetic pages are split 3,100 train / 400 validation rather than putting all 3,500 in train, so the 400 synthetic validation pages are not leaked into training. `prepared/mirage_heldout_val.jsonl` is byte-identical to before (md5 verified). Word/line booster samples use a transcription target `{"text": ...}`; full pages keep the strict medications JSON.

### 7.4 Accuracy algorithms
1. **Formulary matcher v2** (`scripts/formulary_matcher.py`): exact known-brand membership first (keeps the model's own name, e.g. Crocin, Rantac, Allegra, Nexito, Lumia, Aqsusten, Betadine Gargle); otherwise snaps only when the candidate keeps token structure, first letter and dosage form and adds no variant/strength suffix; strips catalog form words (Tablet/Syrup) from accepted snaps; Double-Metaphone-style + Soundex phonetic candidates are attached for the Verification Tray but never rename automatically; brand-strength consistency check flags impossible strengths (`invalid_brand_strength`). Legacy `match` / `evaluate_medication_safety` signatures and outputs used by `benchmark_gemini.py` and `test_app.py` are preserved, and the original safety assertions still pass.
2. **Dual-model ensemble** (`scripts/accuracy_boosters.py::ensemble_merge`).
3. **Adaptive CLAHE / deskew / de-shadow preprocessing + conditional 3-variant TTA** (`preprocess_rx_image`, `run_conditional_tta`).
4. **Conditional self-consistency voting** (`run_conditional_self_consistency`).

Tests: `scripts/test_boosters.py` (26/26 checks pass). Cached 40-image MIRAGE re-score (0 API calls): see `eval/rescore_v2_results.json`.

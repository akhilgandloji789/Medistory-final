# Medistory Final MIRAGE Benchmark (40 held-out real Indian prescriptions, 174 ground-truth medication lines)

- **Zero Gemini API calls.** Gemini outputs come from the cached `eval/baseline_cache.json` (`gemini-3.5-flash-lite`). Qwen outputs come from `eval/qwen_mirage_preds.json`, which Akhil's Colab run saved to Drive.
- **Scoring:** `eval/benchmark_gemini.py` `score_predictions` / `drug_name_prf`, unchanged (fuzzy >= 78, with partial-ratio support). Script: `eval/final_benchmark.py`.
- **Qwen checkpoint:** the saved adapter is from **step 457 (epoch 0.208)**. Training stopped there, before the first scheduled save at step 500. The best validation loss was **0.1059 at step 300**, and val loss was 0.1228 at step 400.

| Configuration | Brand-Stem Drug Acc. | Strict Drug Acc. | Strength Acc. (dose present) | Missing-Dose Hallucination (dose absent) | Auto-Accept Precision | Verification Tray Rate |
|---|---|---|---|---|---|---|
| a. Raw Gemini (`gemini-3.5-flash-lite`) | 75.9% | 72.4% (126/174) | 56.9% (33/58) | 38.8% | 73.4% (69/94) | 51.0% (98/192) |
| b. Gemini + Formulary Matcher v2 (SKU-strength polish) | 75.9% | 72.4% (126/174) | 56.9% (33/58) | 38.8% | 77.3% (51/66) | 65.6% (126/192) |
| c1. Fine-tuned Qwen2.5-VL-7B QLoRA alone (step 457) | 59.2% | 57.5% (100/174) | 51.7% (30/58) | 31.0% | 64.6% (51/79) | 63.3% (136/215) |
| c2. Fine-tuned Qwen2.5-VL-7B QLoRA + Formulary Matcher v2 | 59.2% | 57.5% (100/174) | 51.7% (30/58) | 31.0% | 96.8% (30/31) | 85.6% (184/215) |
| d. Dual-Model Ensemble (Gemini + Qwen + Formulary Matcher v2) | **78.7%** | **77.0% (134/174)** | **65.5% (38/58)** | 33.6% | **100.0% (18/18)** | 94.0% (281/299) |

## Notes
- The Colab cell printed Qwen "Drug Name Recall 50/174 (28.7%)". That used a plain QRatio >= 80. The benchmark scorer above also allows partial-ratio matches, which is why Qwen scores 57.5% strict / 59.2% brand-stem here. Both numbers are measured; they just use different matching rules.
- The ensemble has the best drug and strength accuracy. Its auto-accept precision is 100%, but only 18 lines were auto-accepted. It outputs 299 lines because it keeps lines that only one model found, and it sends those to the tray. Its drug-name precision is therefore 44.8%.
- Qwen alone has a lower missing-dose hallucination rate than Gemini (31.0% vs 38.8%). It also reads drug names less accurately.
- **SKU-strength polish vs the previous matcher v2** (same cached predictions):
  - Gemini + v2 auto-accept precision went from 81.8% (45/55) to 77.3% (51/66). The tray rate went from 71.4% to 65.6%.
  - Qwen + v2 auto-accept precision went from 96.7% (29/30) to 96.8% (30/31). The tray rate went from 86.0% to 85.6%.
  - The polish fixes false `invalid_brand_strength` flags. Examples: Augmentin 625mg, Uprise-D3 60K, Clexane 40mg, Montair 4mg, Crocin 500mg, Rantac syrup 75mg/5ml, and Budamate 200mcg. Some of the newly auto-accepted lines are wrong drug reads, for example Budamate read as a match for a different GT line, and Crocin 500mg on a prescription where the GT is "CROCIN SUSP". That is why Gemini's auto-accept precision went down even though more lines are correct.
  - It also picks the salt of the SKU that matches the written strength. Examples: Cabgolin 0.25 -> Cabergoline (0.25mg), Thyronorm 50 -> Thyroxine (50mcg), Ecosprin 75 -> Aspirin (75mg), Dolo 650 -> Paracetamol (650mg).
  - Deviry 60k and Telma 650mg are still flagged `invalid_brand_strength`.
- The formulary matcher does not change drug-name, strength, or hallucination accuracy for single-model rows. Those metrics depend on the model's own names and strengths. The matcher only changes the salt shown and the tray/auto-accept decisions.

## Training curve
![Training vs validation loss](training_loss_curve.png)

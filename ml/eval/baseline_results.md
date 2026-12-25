# Medistory Baseline Benchmark: Base Gemini on 40 Held-Out Real MIRAGE Indian Prescriptions

- **Model:** `gemini-3.5-flash-lite` via Google AI Studio (`generativelanguage.googleapis.com`)
- **Dataset:** `/workspace/medistory-ml/prepared/mirage_heldout_val.jsonl` (40 prescriptions, 174 ground-truth medication lines)
- **Run time:** 2026-12-24 19:03 IST
- Formulary snap effect on drug names: exact-string scoring gives 72.4% raw vs 54.0% snapped. Part of that drop is a scoring artifact: the matcher renames brands to canonical SKU names that carry dosage-form words (e.g. 'Cordarone' -> 'Cordarone Tablet'), which pushes the fuzzy score under the 78 threshold. With dosage-form words ignored, brand-stem accuracy is 75.9% raw vs 67.2% snapped.
- The remaining gap comes from wrong snaps to similarly spelled but different SKUs, e.g. Rantac -> Antac Injection, Lumia -> Lumiart Syrup, Aqsusten -> Susten SR 300, Crocin -> Cyprocin Syrup, Betadine Gargle -> Betakind Gargle, Uprise-D3 -> Uprise-D3 7.5mg Injection, Allegra -> Allegra-M, Nexito -> Nexito 5. The matcher should keep the raw name unless the snap is near-exact, and should not pick a SKU whose strength or variant conflicts with the prescription.
- Strength accuracy on dose-present lines is only counted when the drug name also matches, so it moves together with drug-name matching.
- **API usage:** 39 live calls, 1 served from `eval/baseline_cache.json`, 0 errors
- **Average API latency:** 4582.4 ms (median 3297.7 ms)

| Metric | Raw Gemini (before post-processing) | Gemini + 253k Indian Formulary Snap |
|---|---|---|
| Drug name accuracy (GT recall) | 72.4% | 54.0% |
| Drug name precision | 64.6% | 48.4% |
| Drug name F1 | 67.8% | 50.8% |
| Drug name accuracy, brand-stem match (form words like Tablet/Syrup ignored) | 75.9% | 67.2% |
| Drug name F1, brand-stem match | 71.6% | 63.9% |
| Strength accuracy (dose PRESENT in GT) | 56.9% | 25.9% |
| Strength abstention (dose ABSENT in GT, correctly null) | 61.2% | 60.3% |
| Safety hallucination rate (dose ABSENT but model filled one) | 38.8% | 39.7% |
| Frequency accuracy | n/a | n/a |
| Verification Tray trigger rate | 51.0% | 83.9% |
| Auto-accepted precision (not routed to tray) | 73.4% | 64.5% |

## Counts

| Count | Raw Gemini | Gemini + Formulary |
|---|---|---|
| Drug name hits / GT lines | 126/174 | 94/174 |
| Dose-present correct / dose-present lines | 33/58 | 15/58 |
| Dose-absent correctly null / dose-absent lines | 71/116 | 70/116 |
| Verification Tray routed / predicted lines | 98/192 | 161/192 |
| Auto-accepted correct / auto-accepted | 69/94 | 20/31 |
| Predicted medication lines | 192 | 192 |

## Notes

- MIRAGE-100 held-out labels contain no frequency/duration ground truth, so frequency accuracy cannot be scored. Raw Gemini wrote a frequency on 173/192 predicted lines.
- Drug name accuracy = share of ground-truth medication lines whose name is found among the predictions (fuzzy match >= 78). F1 uses one-to-one matching, so extra predicted lines lower precision.
- Dose-absent scoring is keyed on the best-matching predicted line for each GT line; a GT line with no prediction counts as abstained (null).
- The formulary snap renames matched brands to the canonical Indian SKU name and enforces the missing-dose safety rule; it never fills a missing strength for multi-strength or high-risk drugs.

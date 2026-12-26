# GPU prescription model service

The trained Qwen2.5-VL-7B QLoRA model (adapter `step457`) needs a CUDA GPU with about 16 GB VRAM, such as a Colab or Kaggle T4. It cannot run in the browser or on the current Render free-plan API, which uses a slim Python Docker image and has no GPU.

A live website demo of the trained model therefore requires a reachable GPU inference service. Until that service is running and `RX_MODEL_URL` is set on the backend, every upload stays on the existing Gemini extraction path. The trained model is not live on the website today.

## How the website uses the model

Gemini stays in charge of document reading:

1. The backend always runs the current Gemini extraction path (vision transcription for scans, then structured fact extraction). Typed PDFs, chat, and briefs stay on Gemini.
2. After extraction, the backend decides whether the document is actually a prescription. Gemini's extract schema includes `doc_type`, but the extract prompt does not constrain that label, and the offline fallback marks any document with a medication line as `prescription`. The gate therefore uses the extracted `doc_type` together with page text. Lab reports, discharge summaries, admission notes, and unclassified one-page scans stay on Gemini. Filename and "one page with little text" are not treated as prescriptions.
3. Only then, and only if `RX_MODEL_URL` is set, the backend sends the prescription pages to the GPU service.
4. Gemini medications and Qwen/`step457` medications are merged with `ensemble_merge` in `model/scripts/accuracy_boosters.py`. Formulary Matcher v2 is applied when `model/formulary/formulary_index.pkl` is present.
5. Full agreement on drug name, strength, and frequency can be accepted, unless a safety rule fires. Disagreement, or a line found by only one model, goes to the verification tray (`verification_status = uncertain`). Missing or illegible strength stays `null`. Doses are never invented.
6. If `RX_MODEL_URL` is unset, the document is not a prescription, or the GPU service fails, the stored facts are the current Gemini path.

Saved facts stay scoped by `patient_id` and keep a source-document citation. Upload remains file/image only.

## 1. Download weights (not stored in git)

From the `model/` folder, on the GPU host:

```bash
cd model
python -m pip install -r requirements.txt
python -m pip install -r service/requirements.txt

# Private release assets: medistory_qwen25_vl_lora_step457.zip, formulary_index.pkl
export GITHUB_TOKEN=<token with read access to akhilgandloji789/medistory-rx-model>
python scripts/setup_weights.py
```

If the release files are already on disk:

```bash
python scripts/setup_weights.py --local-dir /path/to/release-assets
```

Do not commit `adapter_model.safetensors` or `formulary_index.pkl`.

## 2. Start the GPU service

```bash
cd model
uvicorn service.app:app --host 0.0.0.0 --port 8090
```

- `GET /health` reports whether step457 weights and the formulary index are present.
- `POST /predict` accepts a prescription image (`file`) and returns the same medications JSON as `python inference/predict.py --image ... --formulary`.
- Optional: set `RX_MODEL_API_KEY` on the GPU host and the backend.

## 3. Point the website backend at the GPU service

In `backend/.env`:

```bash
RX_MODEL_URL=http://127.0.0.1:8090
# or a temporary public HTTPS tunnel to the Colab/Kaggle GPU service
# RX_MODEL_URL=https://<temporary-tunnel-host>
# RX_MODEL_API_KEY=optional-shared-secret
# RX_MODEL_TIMEOUT_SECONDS=120
```

The backend client calls `POST /predict` with multipart field `file` and optional `X-API-Key`. Do not hardcode a tunnel URL in source: Colab/Kaggle public URLs change when the notebook restarts. Set `RX_MODEL_URL` in the backend environment only.

Restart the backend, then run the frontend as usual (`frontend` on port 5173, backend on port 8000). Keep using the existing **Upload PDF / File** button.

## What still cannot be deployed without a GPU host

- The Qwen model itself (needs CUDA + downloaded weights).
- A live Firebase/Render demo that actually calls the trained model.
- Running inference inside the current Render Docker service.

This repository change only adds the connection. It does not deploy the model, and it does not put the trained model on the live website.

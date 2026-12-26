# GPU prescription model service

The trained Qwen2.5-VL-7B QLoRA model (adapter `step457`) needs a CUDA GPU with about 16 GB VRAM, such as a Colab or Kaggle T4. It cannot run in the browser or on the current Render free-plan API, which uses a slim Python Docker image and has no GPU.

A live website demo of the trained model therefore requires a reachable GPU inference service. Until that service is running and `RX_MODEL_URL` is set on the backend, prescription-image uploads keep using the existing Gemini path.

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
# RX_MODEL_API_KEY=optional-shared-secret
# RX_MODEL_TIMEOUT_SECONDS=120
```

Restart the backend, then run the frontend as usual (`frontend` on port 5173, backend on port 8000). Keep using the existing **Upload PDF / File** button. Upload stays file/image only.

When `RX_MODEL_URL` is unset, or the GPU service fails, the backend keeps the current Gemini extraction path. Typed PDFs, chat, and briefs stay on Gemini.

## What still cannot be deployed without a GPU host

- The Qwen model itself (needs CUDA + downloaded weights).
- A live Firebase/Render demo that actually calls the trained model.
- Running inference inside the current Render Docker service.

This repository change only adds the connection. It does not deploy the model, and it does not put the trained model on the live website.

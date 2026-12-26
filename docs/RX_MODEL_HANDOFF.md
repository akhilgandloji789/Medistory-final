# Prescription model and Gemini handoff

Read this file first. It is the complete handoff for the trained prescription model and the Gemini integration. A new coding bot should be able to continue from another account using only this repo plus GitHub access to the private model repos.

The model is decision support for clinician review. It does not diagnose or prescribe. A missing or illegible dose stays empty.

Current state: **26 Dec 2026 (17:25 IST)**. Kaggle GPU T4 x2 `step457` service and the separate no-login verification checker are both live and verified side by side on `syn_rx_0000.jpg`.

## Start here

1. Read this whole file before changing anything.
2. The verification target is the separate no-login checker page, not the deployed doctor upload page.
3. The trained model needs CUDA and `adapter_model.safetensors`.
4. Gemini is already the live document reader. The trained model is an extra reader for prescriptions.
5. Keep the Kaggle notebook session open while using the temporary GPU tunnel below.

## Current state

| Item | State now |
|---|---|
| Kaggle dataset (Private) | https://www.kaggle.com/datasets/akhilgandloji/medistory-rx-step457-bundle (contains GPU service branch, `step457` weights with `adapter_model.safetensors`, `formulary_index.pkl`, and `syn_rx_0000.jpg`) |
| Kaggle GPU notebook (T4 x2) | https://www.kaggle.com/code/akhilgandloji/notebookf985ba9b72/edit (running `uvicorn service.app:app` on port 8090 with `adapter_model.safetensors` and Formulary Matcher v2 verified) |
| Live GPU tunnel (temporary) | https://incentive-berkeley-kept-engineer.trycloudflare.com (`/health` HTTP 200: `adapter: step457`, `weights_ready: true`, `formulary_ready: true`) |
| Live separate verification page (temporary) | https://bar-thinks-equivalent-grass.trycloudflare.com (`/verify/status`: `gemini_configured: true`, `rx_model_configured: true`, `gpu_reached: true`, `gpu_adapter: step457`, `gpu_weights_ready: true`; verified on `syn_rx_0000.jpg` returning both Gemini and `step457` results side by side) |
| Old Colab GPU tunnel | https://displays-plots-half-mission.trycloudflare.com is disconnected |
| Old verification page | https://refined-dare-contractor-delivery.trycloudflare.com/ is down (Cloudflare 1033) |
| Verification page code | Medistory branch `cursor/minimal-model-verify-be6d`, [PR #6](https://github.com/akhilgandloji789/Medistory/pull/6), unmerged |
| Weights | Private release `v1.0.0`. Verified `adapter_model.safetensors` (206,188,832 bytes) and `formulary_index.pkl` (39,333,490 bytes) |
| Local adapter folders | Configs and tokenizer files can be present without `adapter_model.safetensors` |
| Live API health | https://medistory-api.onrender.com/health unchanged (live site not modified) |
| This handoff | Updated on 26 Dec 2026 with live Kaggle & temporary tunnel URLs |

## Goal

Achieve these results, in this order:

1. Run the trained `step457` model again on a GPU from the other account, with weights that include `adapter_model.safetensors`.
2. Bring back the separate no-login verification page.
3. Make that page show real Gemini output and real trained-model output side by side for a prescription image.
4. After that checker works, the website can use both models through the ensemble.

The deployed doctor upload page is not the verification target.

## What has been done so far

In order:

1. **Medistory product.** Medistory combines a frontend, a FastAPI backend, Gemini document reading, and a separately trained Qwen2.5-VL-7B QLoRA prescription model. Production adapter: `step457`. Matcher: Formulary Matcher v2.
2. **GPU HTTP service.** Built on `medistory-rx-model` branch `cursor/gpu-inference-http-service-0961`. It is not on that repo's `main`.
   - PR: https://github.com/akhilgandloji789/medistory-rx-model/pull/1
   - Code: https://github.com/akhilgandloji789/medistory-rx-model/blob/cursor/gpu-inference-http-service-0961/service/app.py
   - Port `8090`
   - `GET /health`
   - `POST /predict` with multipart field `file`
   - Swagger at `/docs`
3. **Colab run.** The service previously ran on a Colab T4 and was exposed at https://displays-plots-half-mission.trycloudflare.com. That tunnel is disconnected. Colab later refused a GPU because of usage limits. The model needs CUDA.
4. **Earlier live `/predict`.** A live `/predict` of sample `syn_rx_0000.jpg` returned Stamlo (Amlodipine) 5mg and Acitrom (Acenocoumarol) 2mg in about 15 to 17 seconds. The user said it worked but was slow. The sample image itself shows those two medicines: https://raw.githubusercontent.com/akhilgandloji789/Medistory-final/main/ml/samples/syn_rx_0000.jpg
5. **Website GPU client.** Merged on Medistory `main` via [PR #5](https://github.com/akhilgandloji789/Medistory/pull/5). Render `RX_MODEL_URL` was set to the Colab tunnel. Live health later showed Gemini and `RX_MODEL_URL` configured. That only means the URL env var is set.
6. **Separate checker.** The user asked for a separate page, localhost acceptable, to compare both models. A no-login checker was built on Medistory branch `cursor/minimal-model-verify-be6d`, [PR #6](https://github.com/akhilgandloji789/Medistory/pull/6), unmerged. Last public URL https://refined-dare-contractor-delivery.trycloudflare.com/ is down with Cloudflare 1033. When it last worked, Gemini said it was not configured on that checker, and the trained model said the GPU prescription service was not reached. One test upload was a fabric close-up, not a prescription, so empty results were configuration failures, not a model accuracy result. WEBP, including a file named `1 (1).webp`, was accepted.
7. **Kaggle fallback.** Kaggle was chosen as the free GPU fallback. The user first chose the existing Kaggle account, then said wait and save the handoff. Kaggle was not signed in. No Kaggle notebook was created. The user now says they will use another account.
8. **Handoff saved.** This file was saved on Medistory-final `main` through [PR #7](https://github.com/akhilgandloji789/Medistory-final/pull/7).

## What the model is

| Item | Value |
|---|---|
| Task | Read a prescription image and return medications JSON |
| Base | `unsloth/Qwen2.5-VL-7B-Instruct-bnb-4bit` |
| Method | QLoRA |
| Production adapter | `step457` |
| Matcher | Formulary Matcher v2, 253,973 Indian Medicine Catalog SKUs |
| Experimental adapter | `run2_ckpt300` (exact-prompt eval still pending) |
| GPU needed | CUDA, about 16 GB. A Colab or Kaggle T4 works |
| Service port | `8090` |

Confirm the weights file before starting the server:

```bash
ls adapters/step457/adapter_model.safetensors
```

Git folders such as `model/adapters/step457/` store configs and tokenizer files. They do not store `adapter_model.safetensors`.

## Gemini and trained-model integration

These facts were checked against current code.

### Gemini

Gemini is the document intelligence path.

- Live primary model: `gemini-3.5-flash-lite`
- Fallback: `gemini-3.1-flash-lite`
- Live health: https://medistory-api.onrender.com/health
- Live Gemini smoke test: https://medistory-api.onrender.com/health/gemini-test

On 26 Dec 2026, live health returned those two model names, `gemini_configured: true`, and the Gemini smoke test returned `model_ready: true`.

Gemini reads every uploaded document on the website backend: vision transcription for scans, then structured fact extraction. Chat, briefs, and typed PDFs stay on Gemini.

Env var names only: `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`. Never write the key into git.

### Trained model alone

The Colab `/predict` test and the GPU service Swagger page used only the trained model. They did not call Gemini.

The GPU service returns the same medications JSON as:

```bash
python inference/predict.py --image path/to/rx.jpg --formulary
```

### Website ensemble on Medistory `main`

The live website backend is `akhilgandloji789/Medistory` on Render as `medistory-api`.

Checked files:

- https://github.com/akhilgandloji789/Medistory/blob/main/backend/app/services/pdf_pipeline.py
- https://github.com/akhilgandloji789/Medistory/blob/main/backend/app/services/rx_ensemble.py
- https://github.com/akhilgandloji789/Medistory/blob/main/backend/app/services/rx_model_client.py
- https://github.com/akhilgandloji789/Medistory/blob/main/model/scripts/accuracy_boosters.py
- https://github.com/akhilgandloji789/Medistory/blob/main/docs/RX_MODEL_SERVICE.md

What the code does:

1. Gemini extracts first.
2. After extraction, `pdf_pipeline.py` calls `maybe_ensemble_prescription_facts`.
3. The GPU model is called only if `rx_model_configured()` is true **and** `is_prescription_document()` is true.
4. Lab, discharge, admission, and radiology stay on Gemini. The gate uses extracted `doc_type` plus page text. Filename and "one page with little text" are not treated as prescriptions.
5. The backend sends each prescription page to `{RX_MODEL_URL}/predict` as PNG, multipart field `file`.
6. If the GPU call returns no medications, or the call fails, Gemini facts are kept.
7. If `model/scripts/accuracy_boosters.py` can be imported, merge uses `ensemble_merge`. Full agreement on drug name, strength, and frequency can be accepted unless a safety rule fires. Disagreement, or a line found by only one model, goes to verification.
8. If `ensemble_merge` is missing, the code keeps the Qwen medications when present, otherwise the Gemini medications, and marks those lines `needs_verification` with `ensemble_unavailable`.
9. Formulary Matcher v2 is loaded only when `model/formulary/formulary_index.pkl` is present. On current Medistory `main`, `model/` contains `scripts/` only. The index is a private release asset, not a git file.
10. Saved facts stay scoped by `patient_id` and keep a source-document citation.

`Medistory-final` `main` does not contain `rx_ensemble.py` or `RX_MODEL_URL`. The matching website-bridge work there is still open: https://github.com/akhilgandloji789/Medistory-final/pull/2

The website path is sequential: Gemini first, then the GPU model. Running Gemini and the trained model in parallel was only suggested. It is not implemented.

### Separate checker

The checker is a different path from the website ensemble.

- Page: `frontend/verify.html`
- Start: `npm run dev:verify`
- Status: `GET /verify/status`
- Extract: `POST /verify/extract`
- Code: https://github.com/akhilgandloji789/Medistory/blob/cursor/minimal-model-verify-be6d/backend/app/services/verify_extract.py

`verify_extract.py` runs Gemini and the trained model independently and returns both results. It does not write patient records. The browser never receives Gemini or GPU secrets.

`GET /verify/status` reports `gemini_configured`, `rx_model_configured`, `gpu_reached`, `gpu_adapter`, and `gpu_weights_ready`.

### Benchmark

Source: https://github.com/akhilgandloji789/medistory-rx-model/blob/main/benchmarks/FINAL_BENCHMARK_REPORT.md

40 held-out real Indian prescriptions, 174 ground-truth medication lines. Gemini outputs came from a cache of `gemini-3.5-flash-lite`. Qwen outputs came from `step457`.

| Configuration | Brand-stem | Strict drug acc. | Strength acc. | Missing-dose hallucination | Auto-accept precision |
|---|---|---|---|---|---|
| Raw Gemini | 75.9% | 72.4% (126/174) | 56.9% (33/58) | 38.8% | 73.4% (69/94) |
| Qwen `step457` alone | 59.2% | 57.5% (100/174) | 51.7% (30/58) | 31.0% | 64.6% (51/79) |
| Dual-model ensemble: Gemini + Qwen + Formulary Matcher v2 | 78.7% | 77.0% (134/174) | 65.5% (38/58) | 33.6% | 100.0% (18/18) |

Ensemble tray rate: 94.0% (281/299). Ensemble drug-name precision is 44.8% because it keeps lines only one model found and sends those to the tray.

Combining both can raise accuracy versus Gemini alone. The trained model alone scored lower than Gemini on brand-stem. Qwen alone had a lower missing-dose hallucination rate than Gemini (31.0% vs 38.8%).

### Clinical rules

- Assist-only. No diagnosis and no prescribing.
- No invented doses. Missing, illegible, high-risk, or multi-strength doses stay empty and go to verification.
- Clinical reads, chat, uploads, and citations stay inside one `patient_id` after access checks.
- Citations must point at that patient's stored facts.
- Documented conditions stay separate from medication-indicated context.
- Admins stay blocked from clinical charts and PDFs.

## Where the code and weights live

| Repo | What it holds for this model |
|---|---|
| [medistory-rx-model](https://github.com/akhilgandloji789/medistory-rx-model) | Model card, adapters, matcher, weights release, GPU HTTP service |
| [medistory-ml](https://github.com/akhilgandloji789/medistory-ml) | Training data splits, training notebook, MIRAGE eval, sample images |
| [Medistory-final](https://github.com/akhilgandloji789/Medistory-final) | Copy of the model under `model/`, sample image, this handoff |
| [Medistory](https://github.com/akhilgandloji789/Medistory) | Deployed website backend and Gemini + GPU ensemble |

`medistory-rx-model`, `medistory-ml`, and `Medistory` are private. Downloads need a GitHub login or a token with read access.

### GPU service branch

- PR: https://github.com/akhilgandloji789/medistory-rx-model/pull/1
- Branch: https://github.com/akhilgandloji789/medistory-rx-model/tree/cursor/gpu-inference-http-service-0961
- Service file: https://github.com/akhilgandloji789/medistory-rx-model/blob/cursor/gpu-inference-http-service-0961/service/app.py
- Run notes: https://github.com/akhilgandloji789/medistory-rx-model/blob/cursor/gpu-inference-http-service-0961/docs/GPU_SERVICE.md
- Branch zip: https://github.com/akhilgandloji789/medistory-rx-model/archive/refs/heads/cursor/gpu-inference-http-service-0961.zip

The zip URL returned 404 without GitHub auth.

### Weights

Release: https://github.com/akhilgandloji789/medistory-rx-model/releases/tag/v1.0.0

| File | Direct download | Unpack to |
|---|---|---|
| `medistory_qwen25_vl_lora_step457.zip` | https://github.com/akhilgandloji789/medistory-rx-model/releases/download/v1.0.0/medistory_qwen25_vl_lora_step457.zip | `adapters/step457/` |
| `formulary_index.pkl` | https://github.com/akhilgandloji789/medistory-rx-model/releases/download/v1.0.0/formulary_index.pkl | `formulary/formulary_index.pkl` |
| `medistory_qwen25_vl_lora_run2_ckpt300.zip` | https://github.com/akhilgandloji789/medistory-rx-model/releases/download/v1.0.0/medistory_qwen25_vl_lora_run2_ckpt300.zip | only if testing Run 2 |

Public download of the step457 zip returned 404. Sign in to GitHub, or use a token with read access.

The model README also says original training outputs are in Google Drive under `Medistory-ML/`. No public Drive URL is stored in these repos.

### Sample image

- Page: https://github.com/akhilgandloji789/Medistory-final/blob/main/ml/samples/syn_rx_0000.jpg
- Raw: https://raw.githubusercontent.com/akhilgandloji789/Medistory-final/main/ml/samples/syn_rx_0000.jpg
- ML repo copy: https://github.com/akhilgandloji789/medistory-ml/blob/main/samples/syn_rx_0000.jpg

### Training notebook

Serving the already trained model does not need a retrain.

- https://github.com/akhilgandloji789/medistory-rx-model/blob/main/notebooks/train_qwen25_vl_qlora.ipynb
- https://github.com/akhilgandloji789/medistory-ml/blob/main/notebooks/train_qwen25_vl_qlora.ipynb
- https://github.com/akhilgandloji789/Medistory-final/blob/main/model/notebooks/train_qwen25_vl_qlora.ipynb
- Colab notebook used earlier: https://colab.research.google.com/drive/1E_vVU7rhLL0eF8Fq4_LNpmSw5am2x5Yk

### Model cards

- https://github.com/akhilgandloji789/medistory-rx-model/blob/main/README.md
- https://github.com/akhilgandloji789/Medistory-final/blob/main/model/README.md
- https://github.com/akhilgandloji789/medistory-ml/blob/main/README.md

## What to do next on the other account

Follow these steps in order.

### 1. Read this handoff

Start from https://github.com/akhilgandloji789/Medistory-final/blob/main/docs/RX_MODEL_HANDOFF.md

### 2. Sign in to an account that still has GPU time

Use another Kaggle account or another Colab account.

Kaggle:

- Sign in: https://www.kaggle.com/account/login
- The sign-in page offers Google, Email, Facebook, and Yahoo. Email sign-in asks for email or username and password.
- Phone verification is required for GPU and Internet.
- Accelerator: GPU T4 x2
- About 30 GPU hours a week, sometimes more
- Quota resets Saturday 00:00 UTC, which is 5:30 AM IST
- Session up to 12 hours
- Turn Internet on
- Notebook docs: https://www.kaggle.com/docs/notebooks
- GPU tips: https://www.kaggle.com/docs/efficient-gpu-usage
- Create a notebook: https://www.kaggle.com/code
- No Kaggle notebook exists yet. Create a new one. Do not invent a notebook URL.

Colab is usable only if that other Google account actually receives a GPU. If Colab says the usage limit is reached, stop. Do not click Connect without GPU.

### 3. Get the private code and weights

Need GitHub access to `medistory-rx-model`.

```bash
git clone https://<GITHUB_TOKEN>@github.com/akhilgandloji789/medistory-rx-model.git
cd medistory-rx-model
git checkout cursor/gpu-inference-http-service-0961

python -m pip install -r requirements.txt
python -m pip install -r service/requirements.txt

export GITHUB_TOKEN=<token with read access to medistory-rx-model>
python scripts/setup_weights.py
# or, if the release files are already uploaded:
# python scripts/setup_weights.py --local-dir /path/to/release-assets

ls adapters/step457/adapter_model.safetensors
ls formulary/formulary_index.pkl
```

Also keep the sample image ready:

https://raw.githubusercontent.com/akhilgandloji789/Medistory-final/main/ml/samples/syn_rx_0000.jpg

### 4. Start the server, check it, open a new tunnel

```bash
uvicorn service.app:app --host 0.0.0.0 --port 8090
```

```bash
curl -s http://127.0.0.1:8090/health
curl -s -X POST http://127.0.0.1:8090/predict -F "file=@syn_rx_0000.jpg"
```

Expect `/health` to include `"adapter": "step457"`, `"weights_ready": true`, and `"formulary_ready": true`. Expect `/predict` JSON to contain a `medications` list. Swagger is at `http://127.0.0.1:8090/docs`.

Then open a new Cloudflare quick tunnel. A new tunnel gets a new URL.

```bash
wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -O cloudflared
chmod +x cloudflared
./cloudflared tunnel --url http://127.0.0.1:8090
```

Repeat `/health` and `/predict` against the new public URL.

### 5. Restart the separate checker

Use Medistory branch `cursor/minimal-model-verify-be6d`.

The checker backend is the Medistory FastAPI app. `backend/app/core/config.py` requires `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `GEMINI_API_KEY` before the app can start. Put those values in local `backend/.env` only. Never commit `.env`.

```bash
# backend/.env on the checker machine
RX_MODEL_URL=https://YOUR-NEW-GPU-TUNNEL
RX_MODEL_TIMEOUT_SECONDS=120
GEMINI_API_KEY=<set locally, never commit>
# RX_MODEL_API_KEY=<same secret as the GPU host, only if that host uses one>
```

Start the backend on port 8000. Then in `frontend`:

```bash
npm install
npm run dev:verify -- --host 0.0.0.0 --port 5174
```

Open `http://localhost:5174/`. If a public checker URL is needed, tunnel port `5174`. That URL will also be new and temporary.

Check:

```bash
curl -s http://127.0.0.1:8000/verify/status
```

You want `gemini_configured: true` and `gpu_reached: true`.

Then upload a real prescription image, such as `syn_rx_0000.jpg`. The page should show Gemini output and trained-model output side by side. A fabric close-up is not a prescription test.

### 6. Record the new temporary URLs in this handoff

After the new GPU tunnel and checker are up, update the Current state table in this file with the new temporary URLs. Do not hardcode those URLs in application source.

If the live website API should call the new GPU host, set Render `RX_MODEL_URL` to the new tunnel and restart `medistory-api`. That is a later step, after the checker shows both models working.

## Link list

| What | Link |
|---|---|
| This repo | https://github.com/akhilgandloji789/Medistory-final |
| This guide on `main` | https://github.com/akhilgandloji789/Medistory-final/blob/main/docs/RX_MODEL_HANDOFF.md |
| Previous handoff PR, merged | https://github.com/akhilgandloji789/Medistory-final/pull/7 |
| Model repo | https://github.com/akhilgandloji789/medistory-rx-model |
| ML repo | https://github.com/akhilgandloji789/medistory-ml |
| Website repo | https://github.com/akhilgandloji789/Medistory |
| GPU service PR | https://github.com/akhilgandloji789/medistory-rx-model/pull/1 |
| GPU service branch | https://github.com/akhilgandloji789/medistory-rx-model/tree/cursor/gpu-inference-http-service-0961 |
| `service/app.py` | https://github.com/akhilgandloji789/medistory-rx-model/blob/cursor/gpu-inference-http-service-0961/service/app.py |
| GPU service notes | https://github.com/akhilgandloji789/medistory-rx-model/blob/cursor/gpu-inference-http-service-0961/docs/GPU_SERVICE.md |
| Branch zip | https://github.com/akhilgandloji789/medistory-rx-model/archive/refs/heads/cursor/gpu-inference-http-service-0961.zip |
| Weights release | https://github.com/akhilgandloji789/medistory-rx-model/releases/tag/v1.0.0 |
| step457 zip | https://github.com/akhilgandloji789/medistory-rx-model/releases/download/v1.0.0/medistory_qwen25_vl_lora_step457.zip |
| formulary index | https://github.com/akhilgandloji789/medistory-rx-model/releases/download/v1.0.0/formulary_index.pkl |
| Benchmark | https://github.com/akhilgandloji789/medistory-rx-model/blob/main/benchmarks/FINAL_BENCHMARK_REPORT.md |
| Sample image page | https://github.com/akhilgandloji789/Medistory-final/blob/main/ml/samples/syn_rx_0000.jpg |
| Sample image raw | https://raw.githubusercontent.com/akhilgandloji789/Medistory-final/main/ml/samples/syn_rx_0000.jpg |
| Colab notebook | https://colab.research.google.com/drive/1E_vVU7rhLL0eF8Fq4_LNpmSw5am2x5Yk |
| Kaggle sign-in | https://www.kaggle.com/account/login |
| Kaggle inference notebook | not created yet |
| Old Colab GPU tunnel | https://displays-plots-half-mission.trycloudflare.com |
| Verification page PR | https://github.com/akhilgandloji789/Medistory/pull/6 |
| Verification page branch | https://github.com/akhilgandloji789/Medistory/tree/cursor/minimal-model-verify-be6d |
| Checker extract code | https://github.com/akhilgandloji789/Medistory/blob/cursor/minimal-model-verify-be6d/backend/app/services/verify_extract.py |
| Last verification page URL | https://refined-dare-contractor-delivery.trycloudflare.com/ |
| Live API health | https://medistory-api.onrender.com/health |
| Live Gemini smoke test | https://medistory-api.onrender.com/health/gemini-test |
| Website ensemble code | https://github.com/akhilgandloji789/Medistory/blob/main/backend/app/services/rx_ensemble.py |
| Website GPU client | https://github.com/akhilgandloji789/Medistory/blob/main/backend/app/services/rx_model_client.py |
| Website connection notes | https://github.com/akhilgandloji789/Medistory/blob/main/docs/RX_MODEL_SERVICE.md |
| Medistory website GPU client PR, merged | https://github.com/akhilgandloji789/Medistory/pull/5 |
| Medistory-final website GPU client PR, still open | https://github.com/akhilgandloji789/Medistory-final/pull/2 |
| Kaggle notebooks docs | https://www.kaggle.com/docs/notebooks |
| Kaggle GPU tips | https://www.kaggle.com/docs/efficient-gpu-usage |

## Links this check could not fully verify

- Colab notebook contents: the URL asks for Google sign-in.
- Branch zip without GitHub auth: 404, private repo.
- step457 zip without GitHub auth: 404, private release.
- Old Colab GPU tunnel: disconnected.
- Last verification page URL: Cloudflare 1033, tunnel down.
- Kaggle inference notebook: not created yet.
- Google Drive folder `Medistory-ML/`: named in the model README, no public URL in the repos.
- Current Render `RX_MODEL_URL` value: only the variable name was visible. Live health `rx_model_configured` was true. GPU reachability was not confirmed.

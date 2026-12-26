# Prescription model handoff

This is the one place to continue the trained prescription model from another account. It covers the model, the files, Colab, Kaggle, the tunnel, `/health` and `/predict`, and the separate verification page.

The model is decision support for clinician review. It does not diagnose or prescribe. A missing or illegible dose stays empty.

Current state: **26 Dec 2026, about 4:22 PM IST**.

## Current state

| Item | State now |
|---|---|
| Chosen GPU path | The existing Kaggle account |
| Kaggle sign-in | Not signed in yet |
| Kaggle notebook | Not created. There is no Kaggle notebook URL |
| Colab GPU | Refused because of usage limits |
| Colab without GPU | Do not use Connect without GPU. This model needs CUDA |
| Old Colab GPU tunnel | https://displays-plots-half-mission.trycloudflare.com is disconnected |
| Separate verification page | https://refined-dare-contractor-delivery.trycloudflare.com/ is down. Earlier it returned Cloudflare 1033 |
| Verification page code | Medistory branch `cursor/minimal-model-verify-be6d`, [PR #6](https://github.com/akhilgandloji789/Medistory/pull/6), unmerged |
| Weights | Private release. Public download of the step457 zip returned 404 |
| Local adapter folders | Configs and tokenizer files can be present without `adapter_model.safetensors`. Those folders are not enough to run the model |

Kaggle sign-in is paused until this guide is saved. When work resumes, open https://www.kaggle.com/account/login with the existing Kaggle account. That page offers Google, Email, Facebook, and Yahoo. Email sign-in asks for email or username and password.

## 1. What the model is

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

Default service adapter is `step457`. Formulary Matcher v2 runs when `formulary/formulary_index.pkl` is present.

The file that actually runs the adapter is `adapter_model.safetensors`. Confirm that file exists before starting the server:

```bash
ls adapters/step457/adapter_model.safetensors
```

## 2. Where the code and weights live

### Repos

| Repo | What it holds for this model |
|---|---|
| [medistory-rx-model](https://github.com/akhilgandloji789/medistory-rx-model) | Model card, adapters, matcher, weights release, GPU HTTP service |
| [medistory-ml](https://github.com/akhilgandloji789/medistory-ml) | Training data splits, training notebook, MIRAGE eval, sample images |
| [Medistory-final](https://github.com/akhilgandloji789/Medistory-final) | Copy of the model under `model/`, sample image, this handoff |
| [Medistory](https://github.com/akhilgandloji789/Medistory) | Deployed website backend. `RX_MODEL_URL` client is on `main` after [PR #5](https://github.com/akhilgandloji789/Medistory/pull/5) |

`medistory-rx-model`, `medistory-ml`, and `Medistory` are private. Downloads need a GitHub login or a token with read access.

### GPU service code

The HTTP service is on review branch `cursor/gpu-inference-http-service-0961` of `medistory-rx-model`:

- PR: https://github.com/akhilgandloji789/medistory-rx-model/pull/1
- Branch: https://github.com/akhilgandloji789/medistory-rx-model/tree/cursor/gpu-inference-http-service-0961
- Service file: https://github.com/akhilgandloji789/medistory-rx-model/blob/cursor/gpu-inference-http-service-0961/service/app.py
- Run notes on that branch: https://github.com/akhilgandloji789/medistory-rx-model/blob/cursor/gpu-inference-http-service-0961/docs/GPU_SERVICE.md
- Branch zip used in Colab: https://github.com/akhilgandloji789/medistory-rx-model/archive/refs/heads/cursor/gpu-inference-http-service-0961.zip

That zip URL returned 404 without GitHub auth, because the repo is private. Open it while signed in, or clone the branch with a token.

`Medistory-final` `main` has `model/` inference files. Use the `medistory-rx-model` review branch to start the HTTP service.

### Weights

Release: https://github.com/akhilgandloji789/medistory-rx-model/releases/tag/v1.0.0

The release is private. On 26 Dec 2026, a public download of the step457 zip returned 404. Sign in to GitHub, or use a token with read access, before downloading.

| File | Direct download | Unpack to |
|---|---|---|
| `medistory_qwen25_vl_lora_step457.zip` | https://github.com/akhilgandloji789/medistory-rx-model/releases/download/v1.0.0/medistory_qwen25_vl_lora_step457.zip | `adapters/step457/` |
| `formulary_index.pkl` | https://github.com/akhilgandloji789/medistory-rx-model/releases/download/v1.0.0/formulary_index.pkl | `formulary/formulary_index.pkl` |
| `medistory_qwen25_vl_lora_run2_ckpt300.zip` | https://github.com/akhilgandloji789/medistory-rx-model/releases/download/v1.0.0/medistory_qwen25_vl_lora_run2_ckpt300.zip | only if you are testing Run 2 |

Git folders such as `model/adapters/step457/` in this repo, and `adapters/step457/` in `medistory-rx-model`, store configs and tokenizer files. They do not store `adapter_model.safetensors`. Download and unpack the release zip, then confirm that weights file is present.

The model README also says the original training outputs are in Google Drive under `Medistory-ML/`. No public Drive URL is stored in these repos.

### Sample image

- Page: https://github.com/akhilgandloji789/Medistory-final/blob/main/ml/samples/syn_rx_0000.jpg
- Raw: https://raw.githubusercontent.com/akhilgandloji789/Medistory-final/main/ml/samples/syn_rx_0000.jpg
- Same file in the ML repo: https://github.com/akhilgandloji789/medistory-ml/blob/main/samples/syn_rx_0000.jpg

### Training notebook

This notebook trains the adapter. Serving the already trained model does not need a retrain.

- https://github.com/akhilgandloji789/medistory-rx-model/blob/main/notebooks/train_qwen25_vl_qlora.ipynb
- https://github.com/akhilgandloji789/medistory-ml/blob/main/notebooks/train_qwen25_vl_qlora.ipynb
- https://github.com/akhilgandloji789/Medistory-final/blob/main/model/notebooks/train_qwen25_vl_qlora.ipynb

### Model cards and scores

- https://github.com/akhilgandloji789/medistory-rx-model/blob/main/README.md
- https://github.com/akhilgandloji789/Medistory-final/blob/main/model/README.md
- https://github.com/akhilgandloji789/medistory-ml/blob/main/README.md
- Benchmark: https://github.com/akhilgandloji789/medistory-rx-model/blob/main/benchmarks/FINAL_BENCHMARK_REPORT.md

## 3. Colab

Existing Colab notebook: https://colab.research.google.com/drive/1E_vVU7rhLL0eF8Fq4_LNpmSw5am2x5Yk

That link asks for Google sign-in. This check could not read the notebook cells.

On 26 Dec 2026, Colab refused a GPU because of usage limits. Leave that runtime disconnected. The model needs CUDA. Continue on Kaggle in section 5, or on another Google account that still has Colab GPU time.

If a later Colab session does get a GPU, use these files:

1. Review branch zip above
2. `medistory_qwen25_vl_lora_step457.zip`
3. `formulary_index.pkl`
4. `syn_rx_0000.jpg`

```bash
# If you cloned with git instead of the zip:
# git clone https://<GITHUB_TOKEN>@github.com/akhilgandloji789/medistory-rx-model.git
# cd medistory-rx-model
# git checkout cursor/gpu-inference-http-service-0961

python -m pip install -r requirements.txt
python -m pip install -r service/requirements.txt

export GITHUB_TOKEN=<token with read access to medistory-rx-model>
python scripts/setup_weights.py
# or, if the release files are already uploaded:
# python scripts/setup_weights.py --local-dir /content

ls adapters/step457/adapter_model.safetensors
ls formulary/formulary_index.pkl

uvicorn service.app:app --host 0.0.0.0 --port 8090
```

Keep that cell running. Then check the service as in section 6, and open a tunnel as in section 7.

Old Colab tunnel `https://displays-plots-half-mission.trycloudflare.com` is disconnected.

## 4. If Colab says the GPU usage limit is reached

1. Stop that Colab runtime.
2. Leave the old tunnel URL. It dies with the session.
3. Continue on the existing Kaggle account, in section 5, or on another Google account that still has Colab GPU time.
4. After the new GPU host is up, make a **new** Cloudflare tunnel. The new tunnel has a new URL.
5. Point the verification checker, and `RX_MODEL_URL` if you use it, at that new URL. See section 8.

Another account means another Google/Colab account, or another Kaggle account, when the current account is out of GPU time.

## 5. Continue on Kaggle

The chosen path is the existing Kaggle account. That account is not signed in yet. A Kaggle notebook for this inference server **is not created yet**. There is no Kaggle notebook URL to open.

Kaggle free GPU, as documented by Kaggle:

- Phone-verified account
- Accelerator: **GPU T4 x2**
- About 30 GPU hours a week, sometimes more
- Quota resets Saturday 00:00 UTC, which is 5:30 AM IST
- One session can run up to 12 hours
- Internet must be on so the notebook can download code, weights, and `cloudflared`

Official pages:

- Sign in: https://www.kaggle.com/account/login
- Notebooks: https://www.kaggle.com/docs/notebooks
- GPU tips: https://www.kaggle.com/docs/efficient-gpu-usage
- Create a notebook: https://www.kaggle.com/code

### Exact Kaggle steps

1. Open https://www.kaggle.com/account/login.
2. Sign in to the existing Kaggle account with Google, Email, Facebook, or Yahoo. Email sign-in asks for email or username and password.
3. Confirm the account is phone-verified. If this account is out of GPU hours, use another Kaggle account.
4. Create a new notebook. No notebook exists yet, so this step creates the first one.
5. Open **Settings**. Turn **Internet** on. Set **Accelerator** to **GPU T4 x2**.
6. Confirm the GPU:

```python
import torch
print(torch.cuda.is_available(), torch.cuda.get_device_name(0) if torch.cuda.is_available() else "no gpu")
```

7. Put the same files on the notebook. Upload them with **Add Input**, or download them in a cell with a GitHub token:
   - review branch code from `cursor/gpu-inference-http-service-0961`
   - `medistory_qwen25_vl_lora_step457.zip`
   - `formulary_index.pkl`
   - `syn_rx_0000.jpg`
8. Unpack the branch zip and the step457 zip, and place `formulary_index.pkl` at `formulary/formulary_index.pkl`. Confirm `adapters/step457/adapter_model.safetensors` exists.
9. Run the same install, weight, and server commands as Colab. Work under `/kaggle/working`.
10. Start the Cloudflare tunnel in a second cell, or with `%%bash` and a background process. Copy the new `https://….trycloudflare.com` URL.
11. Keep the Kaggle session open. When the session ends, the server and tunnel stop.

Kaggle T4 x2 gives two 16 GB cards. This service loads one model process. One T4 is enough.

## 6. Check `/health` and `/predict`

On the GPU host:

```bash
curl -s http://127.0.0.1:8090/health
```

Expect JSON with:

- `"status": "ok"`
- `"adapter": "step457"`
- `"weights_ready": true`
- `"formulary_ready": true`

Then send the sample image:

```bash
curl -s -X POST http://127.0.0.1:8090/predict \
  -F "file=@syn_rx_0000.jpg"
```

The multipart field name is `file`. The JSON should contain a `medications` list.

If `RX_MODEL_API_KEY` is set on the GPU host, also send header `X-API-Key`.

After the tunnel is up, repeat both calls against the public URL:

```bash
curl -s https://YOUR-NEW-TUNNEL/health
curl -s -X POST https://YOUR-NEW-TUNNEL/predict \
  -F "file=@syn_rx_0000.jpg"
```

## 7. Expose the server with a tunnel

A Colab or Kaggle process is not reachable from the checker until it has a public HTTPS URL. Use a temporary Cloudflare quick tunnel. A new tunnel gets a new URL.

```bash
wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -O cloudflared
chmod +x cloudflared
./cloudflared tunnel --url http://127.0.0.1:8090
```

Copy the printed `https://….trycloudflare.com` host. Then run the `/health` and `/predict` checks from section 6 against that host.

## 8. Point the verification page or `RX_MODEL_URL` at the new tunnel

Use the separate verification page to compare Gemini and the trained model. The checker has no login. Upload a file or take a picture. Gemini and Qwen2.5-VL `step457` show side by side. WEBP files named like `1 (1).webp` were accepted.

### Last public checker URL

https://refined-dare-contractor-delivery.trycloudflare.com/

That URL is temporary. It returned Cloudflare error 1033 and is down. On the last working check, Gemini was not configured on that checker, and the GPU was not reached.

Code for that page is unmerged:

- PR: https://github.com/akhilgandloji789/Medistory/pull/6
- Branch: https://github.com/akhilgandloji789/Medistory/tree/cursor/minimal-model-verify-be6d
- Page: `frontend/verify.html`
- Status API: `GET /verify/status`
- Extract API: `POST /verify/extract`

### Run the checker again

Use branch `cursor/minimal-model-verify-be6d` from `akhilgandloji789/Medistory`.

1. Start the GPU service and tunnel from sections 5 to 7. Copy the new GPU tunnel URL.
2. In `backend/.env` on the checker machine, set:

```bash
RX_MODEL_URL=https://YOUR-NEW-GPU-TUNNEL
RX_MODEL_TIMEOUT_SECONDS=120
# GEMINI_API_KEY=...   needed for a real Gemini column
# RX_MODEL_API_KEY=... only if the GPU host uses the same secret
```

3. Start the checker backend on port 8000.
4. In `frontend`:

```bash
npm install
npm run dev:verify -- --host 0.0.0.0 --port 5174
```

5. Open `http://localhost:5174/`.
6. If you need a public checker URL again, tunnel port `5174`. That public URL will also be new and temporary.
7. Open `/verify/status` on the checker. You want `gemini_configured: true` and `gpu_reached: true`.

The checker talks to `/verify/*` on its own backend.

### Live website API

Live API health: https://medistory-api.onrender.com/health

On 26 Dec 2026 that health JSON showed `gemini_configured: true` and `rx_model_configured: true`. Render service `medistory-api` has the env var name `RX_MODEL_URL` set. This check did not read the URL value, and it did not confirm that the GPU behind that value was reachable.

If the website backend should call a new GPU tunnel, set `RX_MODEL_URL` on that backend to the new tunnel URL and restart the backend. Keep the URL in the environment. Temporary tunnel hosts change every session.

`Medistory-final` `main` does not contain `RX_MODEL_URL`. The matching website-bridge work there is still open: https://github.com/akhilgandloji789/Medistory-final/pull/2

Website connection notes on Medistory `main`: https://github.com/akhilgandloji789/Medistory/blob/main/docs/RX_MODEL_SERVICE.md

## 9. Continue on another account

Use this when the current Colab or Kaggle account cannot start a GPU.

1. Sign in to the other Google account for Colab, or the other phone-verified Kaggle account.
2. Confirm that account can start a GPU. If it cannot, stop and wait for the quota reset, or switch to the other service.
3. Bring the same files: review-branch code, `step457` zip, `formulary_index.pkl`, and `syn_rx_0000.jpg`. Private GitHub downloads need a token that can read those repos.
4. Unpack the step457 zip and confirm `adapters/step457/adapter_model.safetensors` is present.
5. Install, start `uvicorn` on port `8090`.
6. Confirm local `/health` and `/predict`.
7. Start a new Cloudflare tunnel and copy the new URL.
8. Point the checker backend `RX_MODEL_URL` at the new URL and restart the checker.
9. If the live API should use the new host, update Render `RX_MODEL_URL` to the new URL and restart `medistory-api`.
10. Recheck `/verify/status` on the checker.

## 10. Link list

| What | Link |
|---|---|
| This repo | https://github.com/akhilgandloji789/Medistory-final |
| This guide on `main` | https://github.com/akhilgandloji789/Medistory-final/blob/main/docs/RX_MODEL_HANDOFF.md |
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
| Sample image page | https://github.com/akhilgandloji789/Medistory-final/blob/main/ml/samples/syn_rx_0000.jpg |
| Sample image raw | https://raw.githubusercontent.com/akhilgandloji789/Medistory-final/main/ml/samples/syn_rx_0000.jpg |
| Colab notebook | https://colab.research.google.com/drive/1E_vVU7rhLL0eF8Fq4_LNpmSw5am2x5Yk |
| Kaggle sign-in | https://www.kaggle.com/account/login |
| Kaggle inference notebook | not created yet |
| Old Colab GPU tunnel | https://displays-plots-half-mission.trycloudflare.com |
| Verification page PR | https://github.com/akhilgandloji789/Medistory/pull/6 |
| Verification page branch | https://github.com/akhilgandloji789/Medistory/tree/cursor/minimal-model-verify-be6d |
| Last verification page URL | https://refined-dare-contractor-delivery.trycloudflare.com/ |
| Live API health | https://medistory-api.onrender.com/health |
| Medistory website GPU client PR, merged | https://github.com/akhilgandloji789/Medistory/pull/5 |
| Medistory-final website GPU client PR, still open | https://github.com/akhilgandloji789/Medistory-final/pull/2 |
| Kaggle notebooks docs | https://www.kaggle.com/docs/notebooks |
| Kaggle GPU tips | https://www.kaggle.com/docs/efficient-gpu-usage |

## 11. Links this check could not fully verify

- Colab notebook contents: the URL asks for Google sign-in.
- Branch zip without GitHub auth: 404, private repo.
- step457 zip without GitHub auth: 404, private release.
- Old Colab GPU tunnel: disconnected.
- Last verification page URL: Cloudflare 1033, tunnel down.
- Kaggle inference notebook: not created yet.
- Kaggle account: not signed in yet.
- Google Drive folder `Medistory-ML/`: named in the model README, no public URL in the repos.
- Current Render `RX_MODEL_URL` value: only the variable name was visible. The live health flag `rx_model_configured` was true.

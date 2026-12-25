# Medistory

Combined Medistory application: studio UI, FastAPI backend, voice pipeline, ML evaluation tools, and the Qwen prescription model.

## Folder map

| Path | What lives here |
|---|---|
| `frontend/` | React studio UI. Prescription upload is file/image only. Living Anatomy stays locked until a document has `processing_status === 'done'`, and it never appears on the landing hero. |
| `backend/` | FastAPI API, Gemini document intelligence, Supabase schema, and backend tests. |
| `voice_pipeline/` | Reusable voice assistant package used by the backend and frontend. Female TTS stays on the Rachel / Indian neural female chain. |
| `ml/` | Prescription ML pipeline, formulary matcher, evaluation tray, and patient-scoped `lookup_cache`. |
| `model/` | Qwen2.5-VL QLoRA adapter configs, Formulary Matcher v2, benchmarks, and inference. Large weight files are not stored in git; fetch them with `python model/scripts/setup_weights.py`. |
| `docs/` | Diagrams and the longer application README (`docs/APP_README.md`). |

## Run locally

```bash
cd backend
python -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env   # fill keys locally; never commit .env
.venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port 8000

cd ../frontend
cp .env.example .env   # fill VITE_* values locally
npm install
npm run dev
```

Open `http://localhost:5173`. Local UI fixture: `http://localhost:5173/demo/workspace`.

## Checks without production secrets

```bash
cd backend && python -m pytest tests/test_voice_assistant.py tests/test_fast_pipeline.py
cd ../voice_pipeline && python -m pytest tests/
cd ../ml && python -m pytest eval/test_voice_assistant.py
cd ../frontend && npm test && npm run build
```

## Trained model weights

The trained Qwen2.5-VL QLoRA adapter weights are not stored in git. Each adapter zip on the release is about 196 MB, over GitHub's 100 MB file limit. They stay release assets on `akhilgandloji789/medistory-rx-model` release `v1.0.0`:

| Release asset | Size | Unpacks to |
|---|---|---|
| `medistory_qwen25_vl_lora_step457.zip` | about 196 MB | `model/adapters/step457/adapter_model.safetensors` |
| `medistory_qwen25_vl_lora_run2_ckpt300.zip` | about 196 MB | `model/adapters/run2_ckpt300/adapter_model.safetensors` |
| `formulary_index.pkl` | about 39 MB | `model/formulary/formulary_index.pkl` |

From the repository root:

```bash
python model/scripts/setup_weights.py --check     # report which weight files are present
python model/scripts/setup_weights.py             # download from release v1.0.0 (private repo: set GITHUB_TOKEN or run gh auth login)
python model/scripts/setup_weights.py --local-dir ~/Downloads   # use assets downloaded by hand
```

The weight files are gitignored (`model/**/*.safetensors`, `model/**/*.pkl`, `model/**/*.zip`). Do not commit them. If the weights are later mirrored to a Medistory-final release, they should be attached as release assets, not committed.

Document extraction in the backend stays on Google Gemini. The Qwen adapters are the research model used through `model/inference/predict.py`.

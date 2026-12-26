# Medistory

Combined Medistory application: studio UI, FastAPI backend, voice pipeline, ML evaluation tools, and the Qwen prescription model.

**New coding tools and AI agents:** start at [`docs/guide/00_START_HERE.md`](docs/guide/00_START_HERE.md) and [`AGENTS.md`](AGENTS.md). That guide describes every screen, control, architecture choice, and known gap from the current `main` code.

## Folder map

| Path | What lives here |
|---|---|
| `frontend/` | React studio UI from `medistory-ui-studio` `74948f2`, including Camera Capture beside file/PDF upload, theme toggle, and the redesigned voice control. Living Anatomy stays locked until a document has `processing_status === 'done'`, and it never appears on the landing hero. Clinical voice search stays patient-scoped and cites stored records. |
| `backend/` | FastAPI API, Gemini document intelligence, Supabase schema, and backend tests. |
| `voice_pipeline/` | Reusable voice assistant package used by the backend and frontend. Female TTS stays on the Rachel / Indian neural female chain. |
| `ml/` | Prescription ML pipeline, formulary matcher, evaluation tray, and patient-scoped `lookup_cache`. |
| `model/` | Qwen2.5-VL QLoRA adapter configs, Formulary Matcher v2, benchmarks, inference, and the optional GPU HTTP service in `model/service/`. Large weight files are not stored in git; fetch them with `python model/scripts/setup_weights.py`. |
| `docs/` | Diagrams, the longer application README (`docs/APP_README.md`), and GPU service notes (`docs/RX_MODEL_SERVICE.md`). |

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

The trained prescription model needs a separate CUDA GPU service. See [`docs/RX_MODEL_SERVICE.md`](docs/RX_MODEL_SERVICE.md) for weight download, `RX_MODEL_URL`, the prescription-only gate, and Gemini+Qwen ensemble merge. Gemini still extracts every document. If that URL is unset or the GPU service is unreachable, the website stays on the current Gemini path. A live website demo of the trained model requires a reachable GPU host; the current Render API cannot run this model.

## Checks without production secrets

```bash
cd backend && python -m pytest tests/test_voice_assistant.py tests/test_fast_pipeline.py tests/test_rx_model_bridge.py
cd ../voice_pipeline && python -m pytest tests/
cd ../ml && python -m pytest eval/test_voice_assistant.py
cd ../model && python -m pytest tests/test_gpu_service.py
cd ../frontend && npm test && npm run build
```

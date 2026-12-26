# Run, configure, and demo

No secret values belong in this file. Copy example env files locally and fill them outside git.

## Prerequisites

- Python 3.13 for the backend image (`backend/Dockerfile`). Local venv is fine if dependencies install.
- Node.js for the Vite frontend.
- A Supabase project with `backend/supabase/schema.sql` applied, then the additive migration `backend/supabase/migrations/20261225_fast_pipeline.sql`.
- Firebase Authentication for the website sign-in path.
- `GEMINI_API_KEY` for live extraction, chat, brief, compare, and some voice answers.

The studio UI can boot without production secrets (`44391c9`), but clinical APIs will fail until the backend env is real.

## Environment variable names

### Backend (`backend/.env`, from `backend/.env.example`)

`APP_ENV`, `PORT`, `CORS_ORIGINS`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWKS_URL`, `SUPABASE_JWT_SECRET`, `DATABASE_URL`, `FIREBASE_PROJECT_ID`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`, `GEMINI_DAILY_LIMIT`, `AI_USER_HOURLY_LIMIT`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`

### Frontend (`frontend/.env`, from `frontend/.env.example`)

`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE_URL`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_MEASUREMENT_ID`

Never put the service-role key or Gemini key in a `VITE_*` variable.

### Seed only

`DEMO_USER_PASSWORD` is read by `backend/scripts/seed.py`. Do not commit the value.

### Offline ML / model (not required to run the website)

`ml/` live Gemini calls read `GEMINI_API_KEY`. Some eval scripts also mention `MEDISTORY_GEMINI_MODEL`, `MEDISTORY_DB_PATH`, `GOOGLE_API_KEY`, and edge-tts voice names. `model/scripts/setup_weights.py` may need a GitHub token to download release assets. Qwen inference needs a CUDA GPU.

Unmerged PR #2 would add more backend env names, including `RX_MODEL_URL`. Those names are not on `main`.

## Local run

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

Open `http://localhost:5173`. API docs: `http://localhost:8000/docs`. Health: `http://localhost:8000/health`.

Local UI fixture that does not need a backend: `http://localhost:5173/demo/workspace`.

Windows helpers: `Start-Backend.cmd`, `Start-Medistory.cmd`. `Start-Backend.cmd` currently `cd`s to a hardcoded developer path. Prefer the commands above on any other machine.

Optional seed (needs backend env and a prepared database):

```bash
cd backend
.venv/bin/python scripts/generate_demo_pdfs.py
.venv/bin/python scripts/seed.py
.venv/bin/python scripts/backfill_dossiers.py
```

Generated PDFs go to `backend/demo_pdfs/`, which is gitignored.

## Checks that do not need production secrets

```bash
cd backend && python -m pytest tests/test_voice_assistant.py tests/test_fast_pipeline.py
cd ../voice_pipeline && python -m pytest tests/
cd ../ml && python -m pytest eval/test_voice_assistant.py
cd ../frontend && npm test && npm run build
```

Full backend phase tests in `backend/tests/` need a configured environment. Read each test file before running it against a live project.

## Demo notes

`DEMO_GUIDE.md` describes a synthetic patient, planted contradictions, and demo accounts. Use that file locally. Do not copy its passwords into other docs, commits, or chat logs.

Planted issues the demo is built to show:

1. Overlapping metformin doses
2. Penicillin allergy vs NKDA
3. Two HbA1c values on the same date
4. Admission without discharge summary
5. Year-only or month-only dates
6. A lab report referenced but not uploaded
7. An exact duplicate prescription
8. A scanned page that needs vision OCR

Suggested walkthrough, matching the product rather than a score:

1. Sign in as a patient or assigned doctor.
2. Upload or camera-capture a report and wait until processing is `done`.
3. Open the timeline and click a citation through to the PDF page.
4. Open the anatomy explorer and confirm it stayed locked until processing finished.
5. Open Radar and Missing History.
6. Ask a question by chat or header voice and check that the answer cites stored records.

If claiming ElevenLabs voice, set `ELEVENLABS_API_KEY` on the API host. Without it, TTS falls back.

Public URLs named in existing docs (no credentials):

- Website: `https://medistory-1.web.app`
- API health: `https://medistory-api.onrender.com/health`

Render free tier can cold-start. The frontend warms `GET /health` on deployed hosts.

## Deploy (do not run as part of this documentation task)

Existing docs describe:

- Frontend: `cd frontend && npm run build && firebase deploy --only hosting --project medistory-1`
- Backend: Render blueprint in `render.yaml`

This guide does not deploy.

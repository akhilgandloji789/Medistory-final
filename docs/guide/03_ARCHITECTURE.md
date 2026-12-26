# Architecture

This chapter describes how the pieces on `main` connect. Technologies listed here are the ones the repo actually uses.

## System picture

```text
Browser (React 18 + Vite)
  Firebase Auth session (primary website sign-in)
  Supabase JS client (auth fallback / password update only)
       |
       |  Authorization: Bearer <id token>
       v
FastAPI  (backend/app/main.py, version 0.2.0)
  verify token -> load profiles.role -> verify_patient_access
       |
       +--> Supabase Storage   private PDFs and dossier text
       +--> Supabase Postgres  14 RLS tables, timeline view, snapshot RPC
       +--> Gemini             extract, brief, chat, compare, dossier, some voice answers
       +--> voice_pipeline     /api/voice/* and /voice/*, patient-scoped
       |
       x  model/ Qwen adapters     in repo; not called by the main website
       x  ml/ eval tray            separate local app; not the live API
```

Live public surfaces named in existing docs:

| Surface | Where |
|---|---|
| Website | Firebase Hosting project `medistory-1` |
| API | Render Docker service described in `render.yaml` |
| Data | Supabase PostgreSQL + private bucket `medical-documents` |
| Auth | Firebase Authentication, with Supabase JWT fallback on the API |

This documentation change does not deploy anything.

## Frontend

Path: `frontend/`. React `18.3.1`, Vite `5.4.11`, React Router `6.28.0`, Tailwind `3.4.17`.

Other libraries actually in `frontend/package.json`: Firebase SDK, `@supabase/supabase-js`, Framer Motion, GSAP, Lenis, Three.js, react-pdf, qrcode.react, jsqr, Recharts, Lucide.

Entry: `frontend/src/main.jsx` → `App.jsx`.

On boot, `App.jsx` calls `warmBackend()` (`GET /health`) and wraps the tree in theme, toast, auth, clinical-focus, and voice-agent providers. `CustomCursor` is global.

Routing lives in `App.jsx`. Role guards live in `ProtectedRoute.jsx`. A signed-in user who opens the wrong portal is sent to that role’s home.

API client: `frontend/src/lib/api.js`.

- Localhost / private LAN → `http://localhost:8000` (with fallbacks)
- Otherwise → `VITE_API_BASE_URL`
- Auth header: Firebase ID token first, then Supabase session token
- Render hosts retry `502/503/504`

Vite alias `@voice-pipeline` → `voice_pipeline/frontend` (`frontend/vite.config.js`).

Styling: `frontend/tailwind.config.js` and `frontend/src/index.css`. Current studio UI uses butter-cream / ultramarine tokens, plus the night theme from PR #5. Older docs still describe a Daylight Lavender palette; both token sets exist in the CSS history. Trust `index.css` for current colors.

Hosting: root `firebase.json` publishes `frontend/dist`. `frontend/firebase.json` is a second hosting config that publishes `dist` if deploy is run from `frontend/`.

## Backend

Path: `backend/`. FastAPI, Uvicorn, Pydantic, Google Gen AI SDK, PyMuPDF, Supabase Python client, PyJWT.

`main.py` boots the voice package first (`voice_pipeline_boot.py`), then mounts routers.

Request path:

1. CORS and security headers (`security.py`)
2. Bearer verification (`auth.py`): Firebase RS256 and Supabase JWTs
3. Role and patient-access checks (`access.py`)
4. Router handler
5. Audit write for clinical and voice actions (`audit.py`)

Authorization:

- Patient: own record only
- Doctor: active consented access only
- Admin: stats, users, access, audit; clinical reads return `403` “Admins do not have access to clinical patient records”

Rate limits: `AI_USER_HOURLY_LIMIT` (default 20) on generative actions; share-link rate limit; Gemini daily quota `GEMINI_DAILY_LIMIT` (default 200).

OpenAPI: `/docs`. Health: `GET /health`, `GET /health/gemini-test`.

### Document pipeline

`documents.py` + `pdf_pipeline.py`:

1. Accept PDF or photo. Photos become a one-page PDF.
2. Validate `%PDF`, 15 MB, 40 pages. Hash for per-patient duplicate detection.
3. Store `{patient_id}/{document_id}.pdf` in private bucket `medical-documents`.
4. Insert `medical_documents` with status `uploaded`.
5. Process: download, extract page text with PyMuPDF, Gemini Vision when a page has no usable text.
6. Gemini structured extract (`extract_document_v1.txt`) or deterministic fallback if Gemini is unavailable.
7. Normalize names/dates/units. Verify quotes. Compute bbox when the quote is found.
8. Write pages, visits, facts. Prefer RPC `commit_document_extraction`.
9. Run `analyzers.py`.
10. Update dossier.
11. Mark `done` or `failed`. Identity mismatch fails unless `confirm_identity=true`.

Doctor upload route: `POST /patients/{id}/documents` (doctor only). Patient upload route: `POST /me/documents`.

### Rules before generative answers

`analyzers.py` writes `discrepancies` and `missing_items` from stored facts. Gemini may polish conflict explanations (`conflict_explain_v1.txt`). The flags themselves come from the rules.

### Chat, brief, compare, dossier

| Service | File | Behavior |
|---|---|---|
| Chat | `chat_service.py` | Answers from stored facts + dossier. Caches repeats. Verifies citation ids. Doctor route is doctor-only; patient uses `/me/chat` |
| Brief | `brief_service.py` | Cached brief until facts change |
| Compare | `compare_service.py` | Snapshot diff plus optional narrative |
| Dossier | `summary_dossier_service.py` | `{patient_id}/detailed_summary.txt` plus `patient_summaries` |

Chat does not re-read original PDFs on every question. Prompt `clinical_chat_v1.txt` forbids invented facts, treatment advice, and labeling labs as improvement or deterioration. Document text is treated as untrusted.

Gemini model names in existing docs and config defaults: `GEMINI_MODEL=gemini-3.5-flash-lite`, `GEMINI_FALLBACK_MODEL=gemini-3.1-flash-lite`. Task-specific routing is described in `docs/APP_README.md`; confirm in `gemini_client.py` and the service files before changing it.

## Auth stores

Two systems cooperate:

1. **Firebase Authentication** — website email/password, Google, forgot-password email
2. **Supabase Auth / `profiles`** — authoritative role used by the API; set-password page updates the Supabase user

The API loads role from `public.profiles`, not from the role card the user clicked. `POST /auth/onboard` creates the profile (and a `patients` row for patients). Firebase users are linked through `ensure_supabase_auth_uuid`.

The browser Supabase client comment says it is used strictly for authentication/session management. Clinical data goes through FastAPI.

## Storage

- Private bucket `medical-documents` (`public = false`)
- PDF path: `{patient_id}/{document_id}.pdf`
- View path: `GET /documents/{document_id}/signed-url` (300s)
- Dossier text: `{patient_id}/detailed_summary.txt`

## Voice pipeline

`voice_pipeline/` is a reusable Spotlight package.

| Layer | Connection on `main` |
|---|---|
| Backend boot | `backend/app/voice_pipeline_boot.py` |
| Routes | `backend/app/routers/voice.py` at `/api/voice` and `/voice` |
| Docker | `backend/Dockerfile` copies `voice_pipeline/backend` |
| Header UI | `VoiceAgentContext` uses `useVoicePipeline` when a stored patient UUID is in scope |
| Demo UI | `/demo/workspace` mounts `VoiceCommandBar` |
| Chart pages | Do **not** mount `VoiceCommandBar`. They use the header/shell voice control |

Voice endpoints (auth + patient access, except TTS which is auth-only):

- `GET /brief/{patient_id}`
- `GET /snapshot/{patient_id}`
- `GET /search/{patient_id}`
- `GET /organs/{patient_id}`
- `POST /query`
- `POST /query/stream`
- `POST /tts`

Search is deterministic over stored facts. Ask may use Gemini. Citations are validated against that patient’s facts. Snapshot pinning uses `patients.data_version`.

Two-tier conditions in `engine.py`:

- `documented_condition` — diagnosis/condition facts
- `medication_indicated_context` — inferred from medicines; not a confirmed diagnosis

`disease_salt_lookup.py` maps Indian brands to salts and condition catalogs. `organ_mapping.py` paints organ hotspots with tiers `documented`, `indicated`, `conflict`.

TTS priority: ElevenLabs (`ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`) → edge-tts Indian female voices → gTTS → browser speech.

`ml/eval/voice_assistant.py` is an earlier standalone demo inside the ML workspace. The live API path is `voice_pipeline/` plus `backend/app/routers/voice.py`.

## ML and prescription model

### `ml/`

Training, formulary matcher, evaluation tray, synthetic Rx generator, patient-scoped lookup-cache design. Separate FastAPI eval app: `ml/eval/test_app.py` on port 8080. Not mounted by `backend/app/main.py`.

Safety rule in `ml/README.md`: missing/illegible/high-risk/multi-strength doses stay `null` and go to the Verification Tray.

### `model/`

Qwen2.5-VL-7B QLoRA adapters (`step457` default, `run2_ckpt300` experimental), standalone `inference/predict.py`, formulary matcher, benchmarks. Weights are not in git; `model/scripts/setup_weights.py` downloads them. Needs a CUDA GPU.

On `main`, no file under `frontend/` or `backend/` imports `predict.py` or the adapters. The Render image does not include that runtime.

`model/README.md` still says file/image upload only and no live camera. That is the standalone model CLI contract, not the current website UI.

## Deploy layout

| Piece | Config |
|---|---|
| Frontend | `firebase.json`, `.firebaserc` |
| Backend | `render.yaml`, `backend/Dockerfile` (`python:3.13-slim`, port `${PORT:-8080}`) |
| Database and files | `backend/supabase/` |
| Qwen | not part of the live website deploy on `main` |

`render.yaml` lists env var **names** that must be set in the host. Secret values are `sync: false`. ElevenLabs keys are not listed in `render.yaml`; voice TTS still falls back if they are unset.

## Design choices that explain the layout

- One authorization boundary. Clinical reads go through FastAPI.
- Ingest once. Later chat and voice turns read stored facts and the dossier.
- Rules before generative text.
- Citations are server-checked.
- Anatomy is gated.
- Admin is not a clinician role.
- Camera stills reuse the same upload pipeline as files. The API never receives a live video stream; it receives a JPEG or PDF.

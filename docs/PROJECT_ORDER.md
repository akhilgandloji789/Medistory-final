# Medistory project order

This file is a reading map of the Medistory repository and website. It follows the order a visitor, patient, doctor, or admin actually meets the product, then the code that implements each layer. Existing files in this repo are the source of truth; this document only arranges them.

**Clinical boundary:** Medistory is AI-assisted decision support for clinician review. It is not a diagnosis. Demo records are synthetic.

Read this file top to bottom. After each section, the matching folders are listed so you can open the code in the same order.

---

## 1. What Medistory is

Medistory turns scattered medical records into one cited clinical history.

A typical patient arrives with handwritten prescriptions, lab reports, blood tests, discharge summaries, and admission notes from several hospitals and years. Those papers do not share a timeline, and they often disagree. Medistory’s promise, stated on the landing page and in `docs/APP_README.md`, is: **see what matters most in every medical record**.

The product does four jobs, in this order:

1. **Ingest** uploaded PDFs and report photos.
2. **Extract** visits and facts, keeping the source page and quote.
3. **Check** the stored record with deterministic conflict and gap rules.
4. **Present** a timeline, brief, anatomy view, and cited Q&A for a consented doctor or the patient.

Every clinical statement is meant to point back to a document page. Consent stays with the patient. Admins manage accounts and access; they cannot open clinical charts.

Live public surfaces documented in `docs/APP_README.md`:

| Surface | Role |
|---|---|
| Website | React app (Firebase Hosting) |
| API | FastAPI on Render |
| Data | Supabase PostgreSQL + private document storage |
| Auth | Firebase Authentication, with Supabase JWT fallback on the API |

Local development: frontend `http://localhost:5173`, API `http://localhost:8000`. Local UI fixture: `/demo/workspace`.

---

## 2. Features, in website encounter order

This is the order a person meets features on the site, not the order the folders were added to git.

### 2.1 Public landing (`/`)

The first screen is the marketing landing page (`frontend/src/pages/LandingPage.jsx`):

1. Hero: “See what matters most in every medical record.”
2. Orbital feature cards, left to right:
   - File upload (PDF, JPG, PNG)
   - 20-second clinical brief
   - Report-driven patient views / anatomy, unlocked only after a processed report
   - Role-based access and citations
3. Clinical story chapter, four steps: paper intake → extraction → conflict and gaps → cited brief
4. Upload workflow: sign in by role → upload a report → review verified insights

The landing hero does **not** show Living Anatomy. Anatomy appears only inside a patient chart after a document reaches `processing_status === 'done'`.

A header voice button is present on the landing page. On `main`, that header control is a local navigation and page-search assistant (see [section 6](#6-ml--prescription-model-and-voice-pipeline)).

### 2.2 Sign-in and account recovery

Next the visitor opens Sign In (`/signin` or `/login`):

1. Choose role: Patient, Doctor, or Admin
2. Log in or sign up with email/password, or Continue with Google
3. Optional paths: forgot password, reset password, accept invitation

After sign-in, `POST /auth/onboard` creates the Supabase `profiles` row (and a `patients` row for patients). The app then routes to `/patient`, `/doctor`, or `/admin`.

### 2.3 Public share views (no portal login required)

These routes sit outside the three portals:

| Route | Feature |
|---|---|
| `/share/:token` | Emergency passport view for a time-limited share link |
| `/medistory-id/:token` | MedistoryID scan landing: consent-gated chart, upload, and chat for a doctor who scanned the QR |
| `/demo/workspace` | Local/demo clinical workspace fixture (20-second brief, anatomy, voice bar) |

### 2.4 Patient portal

Patient navigation (`frontend/src/lib/nav.js`) is the order a patient uses the product:

| Order | Nav label | Route | What the patient does |
|---|---|---|---|
| 1 | Dashboard | `/patient` | See record summary, doctor-access status, attention items, gated anatomy |
| 2 | My History | `/patient/history` | Timeline, citations, anatomy after a processed report |
| 3 | Ask AI | `/patient/chat` | Ask questions grounded in stored facts |
| 4 | My Documents | `/patient/documents` | Upload PDF/photo, process, view PDF, open the detailed dossier |
| 5 | MedistoryID | `/patient/medistory-id` | Permanent QR card for consented doctor scan |
| 6 | Doctor Access | `/patient/access` | Grant a doctor by email, approve, revoke |
| 7 | Profile | `/patient/profile` | Own demographic record |

Patient chart pages also show the in-chart voice command bar once a patient id is known.

### 2.5 Doctor portal

Doctor navigation:

| Order | Nav label | Route | What the doctor does |
|---|---|---|---|
| 1 | Dashboard | `/doctor` | Assigned patients, contradiction queue, QR scan, gated anatomy |
| 2 | Patient Directory | `/doctor/patients` | Search assigned patients, scan MedistoryID |
| 3 | Patient History | `/doctor/history` | Clinical suite focused on the timeline |
| 4 | Ask AI | `/doctor/chat` | Evidence-grounded doctor chat |
| 5 | Alerts & Radar | `/doctor/alerts` | Conflicts and missing-history alerts |
| 6 | Upload Files | `/doctor/upload` | Walk-in registration and file upload |

Opening a patient (`/doctor/patients/:patientId`) shows the full chart tabs, in this order:

1. Overview  
2. Anatomy (locked until a document is processed)  
3. Timeline  
4. Compare (time-machine snapshot diff)  
5. Radar (contradictions)  
6. 20s Brief  
7. Missing history  
8. Docs (upload and viewer)  
9. AI Chat  

Doctors only see patients with an active, unrevoked, unexpired `doctor_patient_access` row.

### 2.6 Admin portal

Admin navigation is governance only:

| Order | Nav label | Route | What the admin does |
|---|---|---|---|
| 1 | Dashboard | `/admin` | System stats |
| 2 | Doctors | `/admin/doctors` | Onboard doctors |
| 3 | Patients | `/admin/patients` | Onboard patients |
| 4 | Access Control | `/admin/access` | Manage doctor–patient access rows |
| 5 | Audit Logs | `/admin/audit` | Read audit events |

The API returns `403` if an admin tries to open a clinical chart or PDF.

### 2.7 Cross-cutting product rules

These rules apply across portals:

- Upload is **file/image only** (PDF, JPG, PNG, WEBP). There is no live camera capture on `main`.
- Images are wrapped into a one-page PDF on the API, then stored as PDF.
- Size limit: 15 MB. Page limit: 40.
- Anatomy stays locked until at least one document has `processing_status === 'done'`.
- Chat, briefs, and voice answers are scoped to one `patient_id`.
- Citations are checked on the server against that patient’s `medical_facts` before the UI highlights a page.

---

## 3. Frontend

The website lives in `frontend/`. It is a React 18 + Vite single-page app. Routing is in `frontend/src/App.jsx`. Role guards are in `frontend/src/components/auth/ProtectedRoute.jsx`.

### 3.1 App shell

On boot, `App.jsx` warms the API (`GET /health`) and wraps the tree in toast, auth, clinical-focus, and voice-agent providers.

Shared chrome:

- `frontend/src/components/layout/AppShell.jsx` — portal layout and nav
- `frontend/src/components/layout/DisclaimerBanner.jsx` — clinical disclaimer
- `frontend/src/lib/api.js` — API client, local vs deployed base URL, auth header
- `frontend/src/lib/firebase.js` — Firebase Auth client
- `frontend/src/lib/supabase.js` — browser Supabase client (auth fallback / reset)
- `frontend/src/context/AuthContext.jsx` — session, profile, idle timeout

### 3.2 Pages, in the same encounter order

**Public**

- `frontend/src/pages/LandingPage.jsx`
- `frontend/src/pages/SignInPage.jsx` (this is the live `/login` and `/signin` page)
- `frontend/src/pages/LoginPage.jsx` (present in the tree; `App.jsx` currently mounts `SignInPage`)
- `frontend/src/pages/ForgotPasswordPage.jsx`
- `frontend/src/pages/SetPasswordPage.jsx`
- `frontend/src/pages/EmergencyPassportView.jsx`
- `frontend/src/pages/MedistoryIDScanView.jsx`
- `frontend/src/pages/DemoWorkspacePage.jsx`

**Patient** — `frontend/src/pages/patient/`

**Doctor** — `frontend/src/pages/doctor/` plus chart widgets in `frontend/src/components/doctor/`

**Admin** — `frontend/src/pages/admin/`

### 3.3 Where each feature lives in the UI

| Feature | Main UI files |
|---|---|
| Landing story and feature arc | `components/landing/` |
| Role sign-in | `components/auth/RoleAuthPanel.jsx` |
| File upload | `components/upload/ReportCaptureBar.jsx` and portal upload pages |
| Timeline | `components/doctor/TimelineTab.jsx` |
| Contradiction radar | `components/doctor/RadarTab.jsx` |
| Missing history | `components/doctor/MissingHistoryTab.jsx` |
| 20-second / 5-minute brief | `components/doctor/BriefTab.jsx`, `TwentySecondBrief.jsx`, `lib/briefPlayer.js` |
| Compare | `components/doctor/CompareTab.jsx` |
| Ask AI | `components/doctor/ChatTab.jsx` |
| PDF citation viewer | `components/doctor/DocumentViewerModal.jsx` |
| Anatomy | `components/doctor/AnatomyExplorer.jsx`, `LivingAnatomy.jsx`, `lib/anatomyGating.js` |
| MedistoryID QR | `pages/patient/PassportQRPage.jsx`, `components/doctor/QRScannerModal.jsx` |
| In-chart voice bar | `components/voice/VoiceCommandBar.jsx` → `@voice-pipeline` |
| Header voice panel | `context/VoiceAgentContext.jsx`, `components/ui/VoiceTriggerButton.jsx` |

Vite aliases `@voice-pipeline` to `voice_pipeline/frontend` (`frontend/vite.config.js`).

Styling tokens live in `frontend/tailwind.config.js` and `frontend/src/index.css`. Hosting rewrites live in `firebase.json`.

---

## 4. Backend

The live API lives in `backend/`. Entry point: `backend/app/main.py`. It boots the voice package, then mounts routers.

### 4.1 Request path

1. CORS and security headers
2. Bearer token verification (`backend/app/core/auth.py`): Firebase RS256 ID tokens and Supabase JWTs
3. Role and patient-access checks (`backend/app/core/access.py`)
4. Router handler
5. Audit log write for clinical and voice actions (`backend/app/core/audit.py`)

Authorization rules:

- Patient: own record only
- Doctor: active consented access only
- Admin: stats, users, access, audit; no clinical reads

### 4.2 Routers, grouped by feature

| Group | Router file | Main endpoints |
|---|---|---|
| Health | `routers/health.py` | `GET /health`, `GET /health/gemini-test` |
| Auth | `routers/auth.py` | `GET /me`, `POST /auth/onboard` |
| Patients | `routers/patients.py` | list/create/get/overview |
| Documents | `routers/documents.py` | upload, list, signed URL, process |
| Patient self | `routers/me.py` | record, documents, access, insights, chat, dossier, MedistoryID, share |
| Facts | `routers/facts.py` | list facts, patch verification |
| Timeline | `routers/timeline.py` | `GET /patients/{id}/timeline` |
| Analysis | `routers/analysis.py` | discrepancies, missing items, brief, dossier, compare |
| Chat | `routers/chat.py` | doctor chat and conversation list |
| Share / QR | `routers/share.py` | MedistoryID scan, emergency share |
| Voice | `routers/voice.py` | mounted at `/api/voice` and `/voice` |
| Admin | `routers/admin.py` | doctors, patients, access, stats, audit |

OpenAPI: `/docs`.

### 4.3 Document processing pipeline

Implemented in `backend/app/services/pdf_pipeline.py` and `documents.py`:

1. Accept PDF or photo; convert photo to a one-page PDF.
2. Validate `%PDF`, size, and page count; hash for per-patient duplicate detection.
3. Store the object in the private `medical-documents` bucket at `{patient_id}/{document_id}.pdf`.
4. Insert `medical_documents` with status `uploaded`.
5. Process: download PDF, extract page text with PyMuPDF, fall back to Gemini Vision when a page has no usable text.
6. Ask Gemini for structured visits and facts (`extract_document_v1` prompt).
7. Normalize names, dates, and units; verify each quote against page text; compute a bounding box when the quote is found.
8. Write `document_pages`, `medical_visits`, and `medical_facts`.
9. Run deterministic analyzers (`analyzers.py`).
10. Update the pre-materialized dossier (`summary_dossier_service.py`).
11. Mark the document `done` or `failed`.

Gemini client, quota, and fallback model: `backend/app/services/gemini_client.py`. If Gemini is not configured, a deterministic extractor path exists in `deterministic_extractor.py` for constrained runs.

### 4.4 Rules that run before generative answers

`analyzers.py` writes `discrepancies` and `missing_items` from stored facts. Conflict types include:

- overlapping medication dose
- exact duplicate record
- different drug names for the same generic
- allergy contradiction (specific allergy vs “no known allergies”)
- same-date lab conflict
- diagnosis wording conflict
- admission without discharge
- duplicate procedure within a short window

Missing-history types include:

- partial or unknown date
- referenced document not found
- incomplete medication details
- discharge summary not found
- allergy confirmation not found
- follow-up record not found

Gemini may polish conflict explanations. The flags themselves come from these rules.

### 4.5 Stored Q&A, briefs, compare, dossier

| Service | File | Behavior |
|---|---|---|
| Chat | `chat_service.py` | Answers from stored facts + dossier; caches repeats; verifies citation ids |
| Brief | `brief_service.py` | Cached 5-minute / clinical brief until facts change |
| Compare | `compare_service.py` | Snapshot diff plus narrative |
| Dossier | `summary_dossier_service.py` | Per-patient `detailed_summary` text in storage and `patient_summaries` |

Chat does not re-read the original PDFs on every question.

### 4.6 Supporting backend pieces

- Prompts: `backend/app/prompts/`
- Rate limits: `backend/app/core/rate_limit.py`
- Demo seed and synthetic PDFs: `backend/scripts/`
- Tests: `backend/tests/`
- Container: `backend/Dockerfile` (copies `voice_pipeline/backend` into the image)
- Deploy blueprint: `render.yaml`

---

## 5. Databases, storage, and auth

### 5.1 Live application database

Canonical schema: `backend/supabase/schema.sql`. Apply it once in the Supabase SQL editor. Additive indexes and `data_version` live in `backend/supabase/migrations/20261225_fast_pipeline.sql`.

Fourteen RLS-protected tables, in dependency order:

| Order | Table | Purpose |
|---|---|---|
| 1 | `profiles` | User role, name, email, active flag |
| 2 | `patients` | Clinical identity, patient code, dossier pointers, `data_version` |
| 3 | `doctor_patient_access` | Consent: pending / active / revoked / expired |
| 4 | `medical_documents` | Uploaded file metadata and processing status |
| 5 | `document_pages` | Per-page extracted text and method (`text` or `vision`) |
| 6 | `medical_visits` | Admission, discharge, outpatient, lab visits |
| 7 | `medical_facts` | Cited clinical facts with page, quote, bbox, verification |
| 8 | `discrepancies` | Deterministic conflicts and review status |
| 9 | `missing_items` | Deterministic gaps and review status |
| 10 | `patient_summaries` | Cached briefs, compare narratives, dossiers |
| 11 | `chat_conversations` | Chat threads |
| 12 | `chat_messages` | Chat turns and cited fact ids |
| 13 | `audit_logs` | Actor, action, patient, resource |
| 14 | `patient_sharing_sessions` | Emergency passport share tokens |

Also in the same schema:

- View `medical_timeline` — facts and visits in one chronological feed
- Trigger `handle_new_user` — creates a default `patient` profile on signup
- Trigger `bump_patient_data_version` — increments `patients.data_version` when facts, visits, or documents change (used by voice snapshot pinning)
- Function `get_patient_snapshot` — packed clinical snapshot for fast reads
- Full-text index `idx_facts_fts` on fact name, value, and source text

RLS is enabled on every table. The browser is not the clinical data path. FastAPI uses the service role **after** `require_patient_access` / `verify_patient_access`.

### 5.2 Document storage

- Private bucket: `medical-documents` (`public = false`)
- Object path: `{patient_id}/{document_id}.pdf`
- Viewing uses short-lived signed URLs from `GET /documents/{document_id}/signed-url`
- Dossier text is stored beside the patient record (`summary_storage_path` / `detailed_summary`)

### 5.3 Auth stores

Two auth systems cooperate:

1. **Firebase Authentication** — website sign-in, Google, password reset
2. **Supabase Auth / `profiles`** — authoritative role used by the API

The API loads the role from `public.profiles`, not from the client-selected role card alone.

### 5.4 Separate ML cache schema (not the live website database)

`ml/eval/supabase_schema.sql` defines `prescription_transcripts` and `prescription_audit_log` for the standalone ML evaluation tray. The live FastAPI app does not read those tables. The website database is `backend/supabase/schema.sql`.

---

## 6. ML / prescription model and voice pipeline

This section records what is **in the repo** and what the **live website on `main` actually calls**.

### 6.1 What the live website calls today

On `main`, document extraction, chat, briefs, compare, and dossier generation go through **Gemini** (`backend/app/services/gemini_client.py` and the services listed in section 4). The website upload path does not import `model/` or `ml/`.

### 6.2 `ml/` — prescription ML workspace

`ml/` is the training, formulary, evaluation, and verification-tray workspace:

- Dataset notes and JSONL splits in `ml/prepared/`
- Synthetic Rx generator, formulary matcher v2, accuracy boosters in `ml/scripts/`
- QLoRA notebook in `ml/notebooks/`
- Cached MIRAGE baseline and a standalone FastAPI eval app in `ml/eval/` (`eval/test_app.py`, port 8080)
- Patient-scoped lookup-cache design described in `ml/README.md`

That eval app is a separate process. It is not mounted by `backend/app/main.py`.

Landing-page story copy mentions a 253k formulary snap. The matcher that implements that snap lives in `ml/scripts/formulary_matcher.py` and `model/scripts/formulary_matcher.py`. The live Gemini PDF pipeline on `main` does not call those scripts.

### 6.3 `model/` — Qwen2.5-VL prescription adapters

`model/` holds the fine-tuned **Qwen2.5-VL-7B QLoRA** prescription reader:

- Adapter configs: `model/adapters/step457` (default) and `model/adapters/run2_ckpt300`
- Standalone inference: `model/inference/predict.py`
- Weight download: `model/scripts/setup_weights.py` (`.safetensors` files are not stored in git)
- Benchmarks: `model/benchmarks/`

**On `main`, the website and FastAPI backend do not call this Qwen model.** No file under `frontend/` or `backend/` imports `predict.py` or the adapters. Running Qwen requires a CUDA GPU and downloaded weights. The Render API image does not include that runtime.

Optional website-bridge work (GPU HTTP service + prescription-image hook) exists on unmerged branch `cursor/rx-model-website-bridge-ac83`. That branch is not part of `main`.

### 6.4 Voice pipeline — what is connected on `main`

`voice_pipeline/` is a reusable Spotlight-style voice package (FastAPI router + React command bar). On `main` it **is** wired into the live app:

| Layer | Connection on `main` |
|---|---|
| Backend boot | `backend/app/voice_pipeline_boot.py` adds the package to `sys.path` and binds host adapters |
| Backend routes | `backend/app/routers/voice.py` re-exports the engine at `/api/voice` and `/voice` |
| Docker image | `backend/Dockerfile` copies `voice_pipeline/backend` |
| Chart UI | Patient and doctor chart pages render `VoiceCommandBar`, which loads `@voice-pipeline/VoiceCommandBar.jsx` |
| Frontend alias | `frontend/vite.config.js` maps `@voice-pipeline` to `voice_pipeline/frontend` |

In-chart voice features: patient-scoped search, ask, streaming query, 20-second brief, organ hotspots, TTS (`en-IN` / `hi-IN` / `te-IN`). TTS priority: ElevenLabs when configured, then `edge-tts`, then `gTTS`, then browser speech.

### 6.5 Header voice panel vs chart voice bar

`main` has two voice UIs:

1. **In-chart `VoiceCommandBar`** — uses the patient-scoped pipeline when a real `patientId` is open.
2. **Header `VoiceTriggerButton` / `VoiceAgentContext`** — browser speech recognition, local navigation (home, sign-in, upload, timeline, anatomy, back, scroll), and search of **visible page text**. On `main` this header panel does not call `/api/voice/search` or `/api/voice/query`.

Further work that sends the header panel’s search/ask through the patient-scoped pipeline lives on unmerged branch `cursor/connect-voice-pipeline-f03b`. That connection is not merged to `main`.

`ml/eval/voice_assistant.py` is an earlier standalone voice demo inside the ML workspace. The live API path is `voice_pipeline/` plus `backend/app/routers/voice.py`.

---

## 7. Architecture

How the pieces fit, in the order a request travels.

```text
Browser (React)
  Firebase Auth session
       |
       |  Authorization: Bearer <id token>
       v
FastAPI on Render
  verify token -> load profiles.role -> verify_patient_access
       |
       +--> Supabase Storage  (private PDFs, signed URLs)
       +--> Supabase Postgres (14 RLS tables, timeline view, snapshots)
       +--> Gemini            (extract, brief, chat, compare, voice answers)
       +--> voice_pipeline    (/api/voice/*, patient-scoped)
       |
       x  model/ Qwen adapters     (in repo; not called by main website)
       x  ml/ eval tray            (separate local app; not the live API)
```

### 7.1 End-to-end clinical flow

1. User signs in with a role.
2. Patient or consented doctor uploads a PDF or photo.
3. API stores the PDF, extracts pages, writes cited facts.
4. Deterministic radar and missing-history rules run.
5. Dossier and cached brief update.
6. Doctor or patient opens timeline, anatomy, radar, brief, compare, or chat.
7. UI citation click asks the API for a signed PDF URL and highlights the stored page/bbox.
8. Optional: in-chart voice search/ask uses the same stored snapshot, still scoped to that patient.

### 7.2 Design choices that explain the layout

- **One authorization boundary.** Clinical reads go through FastAPI.
- **Ingest once.** Later chat and voice turns read stored facts and the dossier.
- **Rules before generative text.** Conflicts and gaps are flagged from structured facts first.
- **Citations are server-checked.** The model may propose fact ids; the API keeps only ids that belong to that patient.
- **Anatomy is gated.** No processed report means no personalized body view.
- **Admin is not a clinician role.** Governance endpoints stay separate from chart endpoints.

Diagram already in the repo: `docs/architecture-diagram.svg`. Longer narrative: `docs/APP_README.md`.

### 7.3 Deploy layout

| Piece | Where it runs | Config in repo |
|---|---|---|
| Frontend | Firebase Hosting | `firebase.json`, `.firebaserc` |
| Backend | Render Docker | `render.yaml`, `backend/Dockerfile` |
| Database and files | Supabase | `backend/supabase/` |
| Qwen model | Not part of the live website deploy on `main` | `model/` |

This documentation change does not deploy anything.

---

## 8. Folder map, in the same order

Use this map after reading the sections above.

```text
Medistory-final/
|
|-- 1. Product overview
|   |-- README.md                      Short folder map and local run commands
|   |-- docs/APP_README.md             Longer application README, stack, endpoints
|   |-- docs/PROJECT_ORDER.md          This reading-order guide
|   |-- docs/architecture-diagram.svg  System diagram
|   |-- PROJECT_KNOWLEDGE.md           Compact architecture notes
|   |-- DEMO_GUIDE.md                  Synthetic demo walkthrough (no credentials repeated here)
|   `-- Medistory_AI_Jury_Deck.pptx    Presentation deck
|
|-- 2–3. Website features and frontend
|   `-- frontend/
|       |-- src/App.jsx                Routes in encounter order
|       |-- src/pages/                 Landing, sign-in, portals, share views
|       |-- src/components/landing/    Public story and feature arc
|       |-- src/components/auth/       Role sign-in and route guards
|       |-- src/pages/patient/         Patient portal pages
|       |-- src/pages/doctor/          Doctor portal pages
|       |-- src/pages/admin/           Admin portal pages
|       |-- src/components/doctor/     Timeline, radar, brief, chat, anatomy, PDF viewer
|       |-- src/components/upload/     File/image upload bar
|       |-- src/components/voice/      Chart voice bar adapter
|       |-- src/context/               Auth, toast, clinical focus, header voice panel
|       |-- src/lib/                   API client, nav, anatomy gating, voice helpers
|       `-- firebase.json              Hosting config
|
|-- 4. Backend API and pipeline
|   `-- backend/
|       |-- app/main.py                FastAPI app and router mount order
|       |-- app/core/                  Auth, access, audit, rate limit, settings
|       |-- app/routers/               HTTP endpoints by feature
|       |-- app/services/              PDF pipeline, analyzers, chat, brief, dossier, voice adapter
|       |-- app/prompts/               Gemini prompt files
|       |-- tests/                     API and pipeline tests
|       |-- scripts/                   Seed data, demo PDFs, dossier backfill
|       `-- Dockerfile                 API image, includes voice_pipeline backend
|
|-- 5. Database and storage
|   `-- backend/supabase/
|       |-- schema.sql                 Live 14-table schema, RLS, storage bucket
|       `-- migrations/                Fast-pipeline indexes, data_version, snapshot function
|
|-- 6. ML, prescription model, voice
|   |-- voice_pipeline/                Live reusable voice package used by backend + chart UI
|   |-- ml/                            Training, formulary, eval tray (not the live website API)
|   `-- model/                         Qwen2.5-VL adapters and standalone inference (not called by main website)
|
`-- 7. Architecture and run helpers
    |-- docs/architecture-diagram.svg
    |-- render.yaml                    Backend deploy blueprint
    |-- Start-Backend.cmd
    `-- Start-Medistory.cmd
```

### Suggested reading sequence for a new engineer

1. This file, sections 1–2 (product and website order)
2. `frontend/src/App.jsx` and `frontend/src/lib/nav.js`
3. One patient page and one doctor chart page
4. `backend/app/main.py` and `backend/app/services/pdf_pipeline.py`
5. `backend/supabase/schema.sql`
6. Section 6 of this file, then `voice_pipeline/README.md`, `ml/README.md`, `model/README.md`
7. `docs/APP_README.md` for stack versions and endpoint tables

### What this file does not change

This guide adds a reading order only. It does not move folders, rename routes, or alter application behavior.

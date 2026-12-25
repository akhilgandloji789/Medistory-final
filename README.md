<div align="center">

<a href="https://medistory-1.web.app">
  <img src="./docs/medistory-banner.svg" alt="MEDISTORY AI — Evidence-First Clinical History" width="100%" />
</a>

<br /><br />

[![Live App](https://img.shields.io/badge/Live_App-medistory--1.web.app-5D59A8?style=for-the-badge&logo=firebase&logoColor=white)](https://medistory-1.web.app)
[![Demo Video](https://img.shields.io/badge/Demo_Video-Medistory_Demo.mov-5D59A8?style=for-the-badge&logo=googledrive&logoColor=white)](https://drive.google.com/file/d/1NYjVfEYgJMVRLU0u5dVFHVT2HPUV1IG9/view?usp=drivesdk)
[![Backend API](https://img.shields.io/badge/API-Render_Docker-242254?style=for-the-badge&logo=render&logoColor=white)](https://medistory-api.onrender.com/health)
[![Gemini AI](https://img.shields.io/badge/AI-Gemini_3.5_Flash_%26_Lite-7C78CC?style=for-the-badge&logo=googlegemini&logoColor=white)](https://medistory-api.onrender.com/health/gemini-test)
[![Supabase](https://img.shields.io/badge/Data-Supabase_RLS_%2B_Storage-4B4796?style=for-the-badge&logo=supabase&logoColor=white)](./backend/supabase/schema.sql)
[![Pitch Deck](https://img.shields.io/badge/Deck-11_Slide_PPTX-63977A?style=for-the-badge&logo=microsoftpowerpoint&logoColor=white)](./Medistory_AI_Jury_Deck.pptx)

<p>
  <strong>Central Principle:</strong> <em>Every medical fact has a history. Every AI answer has evidence. Every patient deserves a complete story.</em>
</p>

<p>
  <a href="#-live-deployments">Live Deployments</a> ·
  <a href="#-demo-video">Demo Video</a> ·
  <a href="#-presentation-deck-pptx">Presentation Deck</a> ·
  <a href="#-system-architecture">Architecture</a> ·
  <a href="#-tech-stack">Tech Stack</a> ·
  <a href="#-daylight-lavender-ui-system">UI Styling</a> ·
  <a href="#-local-setup--demo">Local Setup</a>
</p>

> **Clinical Safety Notice:** AI-assisted, for clinician review, **not a diagnosis**. Intended for **synthetic patient records only**.

</div>

---

## 🌐 Live Deployments

> **Render Free Tier Note:** The backend container spins down after 15 minutes of inactivity (~30–50s cold start). Opening [`https://medistory-1.web.app`](https://medistory-1.web.app) triggers `warmBackend()` automatically (`GET /health`) with backoff retries on `502/503/504`.

| Service | Platform | Live Endpoint | Purpose |
|---|---|---|---|
| **Frontend Web App** | Firebase Hosting (`medistory-1`) | [`https://medistory-1.web.app`](https://medistory-1.web.app) | React 18 Daylight Lavender UI (Desktop & iPhone 15 Pro responsive) |
| **Backend REST API** | Render Web Service (`Docker`) | [`https://medistory-api.onrender.com`](https://medistory-api.onrender.com) | FastAPI clinical pipeline, deterministic analyzers, RBAC & Gemini SDK |
| **Demo Walkthrough** | Google Drive Video (`Medistory Demo.mov`) | [`Watch Demo Video`](https://drive.google.com/file/d/1NYjVfEYgJMVRLU0u5dVFHVT2HPUV1IG9/view?usp=drivesdk) | Live walkthrough of Patient, Doctor, Database, AI & MedistoryID QR |
| **API Health Check** | Render Live Probe | [`/health`](https://medistory-api.onrender.com/health) | Service readiness, Supabase wiring & daily Gemini quota telemetry |
| **Gemini Readiness** | Google Gen AI SDK | [`/health/gemini-test`](https://medistory-api.onrender.com/health/gemini-test) | Live Pydantic-validated structured JSON smoke test |
| **Swagger / OpenAPI** | FastAPI Interactive Docs | [`/docs`](https://medistory-api.onrender.com/docs) | Full endpoint contract & request/response schemas |
| **Demo Guide** | Repository Documentation | [`DEMO_GUIDE.md`](./DEMO_GUIDE.md) | Synthetic accounts, patient code `SYN-2026-001` & 7-issue map |

---

## 🎥 Demo Video

<div align="center">
  <a href="https://drive.google.com/file/d/1NYjVfEYgJMVRLU0u5dVFHVT2HPUV1IG9/view?usp=drivesdk">
    <img src="./docs/demo-video-card.svg" alt="Watch MEDISTORY AI Demo Video (Medistory Demo.mov)" width="100%" />
  </a>
</div>

> Direct link: [`Medistory Demo.mov` on Google Drive](https://drive.google.com/file/d/1NYjVfEYgJMVRLU0u5dVFHVT2HPUV1IG9/view?usp=drivesdk)

---

## 📊 Presentation Deck (PPTX)

The jury presentation deck has been added directly to this repository:

### 📎 [**Download / Open `Medistory_AI_Jury_Deck.pptx`**](./Medistory_AI_Jury_Deck.pptx)

<details>
<summary><strong>Preview 11-Slide Outline inside Medistory_AI_Jury_Deck.pptx</strong></summary>

| Slide | Focus | Key Highlights |
|---|---|---|
| **01** | Title & Mission | *See what matters most in every medical record* — scattered PDFs -> verified timeline |
| **02** | Problem Statement | Why medical records fail doctors: 5 hospitals, 10 years, paper & scans |
| **03** | Synthetic Patient Case | Meet `Raghavendra Rao` (`SYN-2026-001`, Age 68, `B+`, Type 2 Diabetes) |
| **04** | Role-Separated Portals | Patient Portal (`You own your story`), Doctor Clinical Suite, Admin Governance |
| **05** | Document Ingestion | `%PDF` validation (15 MB / 40 pages), PyMuPDF bbox extraction & Gemini Vision OCR |
| **06** | Timeline & Proof | Lavender scrubber slider timeline + click-to-verify verbatim quote & bounding box |
| **07** | Rules Before AI | Contradiction Radar (8 conflict rules) + Missing History Detector (6 gap rules) |
| **08** | Brief, Compare & Chat | Time Machine diff, 5-Min Brief w/ HbA1c chart & evidence-cited clinical Q&A |
| **09** | MedistoryID QR | Permanent HMAC-SHA256 authenticated Aadhaar-style QR & patient-owned consent |
| **10** | Security & Free-Tier Stack | Firebase Hosting + Firebase Auth + Render Docker + Supabase RLS + Gemini API |
| **11** | Summary Principles | *Evidence before fluency · Rules before AI · Consent in the patient's hands* |

</details>

---

## 🏛️ System Architecture

MEDISTORY AI pairs **deterministic clinical rules** with **Hybrid Structured + Pre-Materialized Summary RAG** (`patient_summaries` + per-patient `detailed_summary.txt`) behind a single FastAPI authorization boundary.

<div align="center">
  <img src="./docs/architecture-diagram.svg" alt="MEDISTORY AI System Architecture Diagram" width="100%" />
</div>

### How Data Flows (Ingest Once → Verify Deterministically → Query Instantly)

```mermaid
flowchart LR
    U["Patient / Doctor Client<br/>React 18 · Firebase Hosting"] -->|"Bearer JWT (Firebase RS256 / Supabase)"| API["FastAPI Security Guard<br/>Render Docker · Python 3.13"]
    API -->|"1. Verify RBAC & %PDF"| ST[("Supabase Storage<br/>{patient_id}/{doc_id}.pdf")]
    API -->|"2. Extract Pages + BBox"| PY["PyMuPDF + Gemini Vision<br/>gemini-3.5-flash-lite"]
    PY -->|"3. Normalize & Quote Check"| DB[("Supabase PostgreSQL<br/>14 RLS Tables + FTS GIN")]
    DB -->|"4. Run 8 Conflict + 6 Gap Rules"| AN["Deterministic Radar &<br/>Missing History Engine"]
    AN -->|"5. Incremental Merge"| DOS[("Pre-Materialized Dossier<br/>detailed_summary.txt + JSONB")]
    DOS -->|"6. Hybrid Summary RAG + Server Citation Check"| GEM["Gemini 3.5 Flash / Lite<br/>Pydantic JSON Citations"]
```

### Core Architectural Decisions
- **Single Authorization Layer:** The browser client uses Supabase **only** for auth fallback/reset (`@supabase/supabase-js`); every clinical read, upload, QR scan, and AI call passes through FastAPI (`require_patient_access` + PostgreSQL RLS).
- **Pre-Materialized Summary RAG (`summary_dossier_service.py`):** Instead of naive vector chunks that separate doses from dates or re-reading raw PDFs on every chat turn, each uploaded report incrementally updates `{patient_id}/detailed_summary.txt` in Supabase Storage and `patient_summaries` (`kind='detailed_dossier'`) in PostgreSQL. Chat queries pull that pre-synthesized dossier alongside PostgreSQL `tsvector` FTS (`idx_facts_fts`) and open discrepancies.
- **Rules Before AI:** Medication dose overlaps (`Metformin 500 mg` vs `Glucophage 1000 mg`), allergy contradictions (`Penicillin` vs `NKDA`), same-day lab conflicts (`HbA1c 8.1%` vs `7.4%`), unmatched inpatient admissions, duplicate prescriptions, missing dates, and external lab references are flagged deterministically first in [`analyzers.py`](./backend/app/services/analyzers.py). Doctors can click **Verify Contradiction**, **Mark Reviewed**, or **Reopen** directly from the Dashboard or Radar tab with instant count synchronization.
- **Server-Side Citation Guardrail:** Document text is wrapped in `<<<UNTRUSTED_MEDICAL_DOCUMENT_START>>>` delimiters against prompt injection. Every Gemini chat citation returns UUIDs that FastAPI verifies against `medical_facts` owned by that patient before sending clickable `page` + `bbox` highlights to `react-pdf`.

---

## 🧰 Tech Stack

### Frontend (`frontend/`) — Deployed on Firebase Hosting

| Layer | Technology | Exact Role in MEDISTORY AI |
|---|---|---|
| **Framework & Bundler** | **React `18.3.1`** · **Vite `5.4.11`** | SPA routing, dashboards, clinical tabs, responsive iPhone 15 Pro layout (`393×852`) |
| **Styling System** | **Tailwind CSS `3.4.17`** · **PostCSS `8.4.49`** | Custom Daylight Lavender tokens, glassmorphism cards, pill buttons & print CSS |
| **Icons & Charts** | **Lucide React `0.460.0`** · **Recharts `2.13.3`** | Crisp clinical iconography, HbA1c trend charts & Admin pipeline bar charts |
| **PDF Proof Viewer** | **`react-pdf` `9.1.1`** (`pdf.worker.min.mjs`) | In-modal page rendering with normalized bounding-box (`bbox`) quote overlays |
| **MedistoryID QR** | **`qrcode.react` `4.1.0`** · **`jsqr` `1.4.0`** | Permanent patient QR card generation and image / link QR decoding |
| **Routing & Auth Client** | **`react-router-dom` `6.28.0`** · **Firebase SDK `^13.5.1`** · **`@supabase/supabase-js` `2.47.10`** | Role-guarded routes (`patient`, `doctor`, `admin`), Email/Password & Google Sign-In |
| **Hosting & Warmup** | **Firebase Hosting** ([`firebase.json`](./firebase.json)) · [`api.js`](./frontend/src/lib/api.js) | Global CDN, `no-cache` SPA rewrites, auto-warmup & Render `502/503` retries |

### Backend (`backend/`) — Deployed on Render Docker

| Layer | Technology | Exact Role in MEDISTORY AI |
|---|---|---|
| **Web API & Runtime** | **Python `3.13`** · **FastAPI `0.168.3`** · **Uvicorn `0.58.0`** | Async/sync REST endpoints, automatic OpenAPI `/docs`, security headers & CORS |
| **Validation & Config** | **Pydantic `2.14.4`** · **`pydantic-settings` `2.16.4`** · **`email-validator` `2.4.0`** | Typed request/response contracts & Gemini structured-output Pydantic schemas |
| **Generative AI SDK** | **Google Gen AI SDK (`google-genai` `3.11.1`)** | Schema-enforced extraction, Vision OCR, dossier synthesis, compare & grounded Q&A |
| **PDF Parsing & Generation** | **PyMuPDF (`pymupdf` `2.3`)** · **ReportLab `5.1.3`** | Page text, PNG page rendering for Vision fallback, `bbox` search & synthetic demo PDFs |
| **Database & Storage** | **Supabase Python (`supabase` `2.34.3`)** · **PostgreSQL** | 14 RLS tables, `medical_timeline` VIEW, GIN FTS, private bucket & 300s signed URLs |
| **Security & Tokens** | **PyJWT `2.15.1`** · **Cryptography `51.0.1`** · **HMAC-SHA256** | Firebase RS256 + Supabase ES256/HS256 JWKS verification, permanent QR signatures |
| **Container & Testing** | **Docker (`python:3.13-slim`)** · **`render.yaml`** · **Pytest `9.2.0`** · **`httpx` `0.28.1`** | Reproducible cloud container & end-to-end API/isolation/RAG acceptance tests |

### Task-Specific Gemini Model Routing

| Task | Model ID | Code Location |
|---|---|---|
| **PDF Fact Extraction & Vision Transcription** | `gemini-3.5-flash-lite` | [`pdf_pipeline.py`](./backend/app/services/pdf_pipeline.py) |
| **Patient Simple Q&A Chat** | `gemini-3.5-flash-lite` | [`chat_service.py`](./backend/app/services/chat_service.py) |
| **Doctor Evidence-Based Q&A Chat** | `gemini-3.5-flash` | [`chat_service.py`](./backend/app/services/chat_service.py) |
| **5-Min Patient Brief & Consolidated Dossier** | `gemini-3.5-flash` | [`brief_service.py`](./backend/app/services/brief_service.py), [`summary_dossier_service.py`](./backend/app/services/summary_dossier_service.py) |
| **Snapshot Compare Narrative & Conflict Polish** | `gemini-3.5-flash` | [`compare_service.py`](./backend/app/services/compare_service.py), [`analyzers.py`](./backend/app/services/analyzers.py) |
| **Automatic Quota / 5xx Fallback** | `gemini-3.1-flash-lite` | [`gemini_client.py`](./backend/app/services/gemini_client.py) |

---

## 🎨 Daylight Lavender UI System

Built on Tailwind CSS utility layers in [`tailwind.config.js`](./frontend/tailwind.config.js) and [`index.css`](./frontend/src/index.css) with Apple HIG touch sizing (`44px` minimum pill buttons on **iPhone 15 Pro `393×852`**, `viewport-fit=cover` safe-area padding, balanced `grid-cols-2` / `grid-cols-3` mobile button groups, and ambient lavender SVG waves):

| Token | Hex Value | Usage |
|---|---|---|
| **Primary Navy** | `#242254` | Headings, active tabs, high-contrast primary text & button dark gradient end |
| **Secondary Navy** | `#4B4796` | Section labels, active badges, secondary emphasis |
| **Lavender Accent** | `#7C78CC` | Focus rings, timeline scrubber glow, subtle brand highlights |
| **Soft Lavender** | `#D9D8F7` | Wave layers, hover states, card dividers |
| **Pale Lavender** | `#F1EFFE` | Glass inputs (`input-ios`), soft pills (`btn-ios-soft`), quote callouts |
| **Warm Canvas** | `#F7F6FC` | Page canvas with radial lavender glows |
| **Soft Yellow** | `#F8DF86` | Attention badges, bounding-box highlight overlays, timeline milestone accent |
| **Sage / Success Green** | `#A6B9A3` / `#63977A` | Verified clinical facts, verified contradictions & positive status pills |
| **Alert Red** | `#D95353` | High-severity contradictions, allergy alerts & missing record warnings |

---

## 👥 Portals & Capabilities

- **Patient Portal:** Direct PDF upload to Supabase Storage, auto-updated **`detailed_summary.txt`** viewer & `.txt` download, chronological lavender scrubber timeline, attention highlights + clinician-verified contradictions, Patient Ask AI chatbot, granular doctor consent (`grant by email` / `approve` / `revoke`), and permanent **MedistoryID QR** card.
- **Doctor Clinical Suite:** Quick **Doctor Dashboard** contradiction verification queue with real-time count & Record Clarity ring updates, **Scan MedistoryID QR** (image upload + link fallback), walk-in patient registration & PDF upload, 6-tab clinical suite (**History Timeline**, **Ask AI Chatbot**, **Alerts & Radar**, **5-Min Brief** + HbA1c trend + print PDF, **Time Machine Compare**, **Missing History**), and page/bbox PDF citation viewer.
- **Admin Governance Portal:** Onboard doctors & patients, manage doctor-patient consent access, view system statistics & audit logs — strictly blocked (`403`) from viewing patient clinical charts or PDFs.

---

## ⚙️ Local Setup & Demo

### 1. Database Schema (Supabase)
Paste and run [`backend/supabase/schema.sql`](./backend/supabase/schema.sql) once in the **Supabase SQL Editor**. This provisions all 14 RLS-protected tables, the `medical_timeline` VIEW, `handle_new_user` trigger, and the private `medical-documents` storage bucket.

### 2. Environment Files
Copy [`backend/.env.example`](./backend/.env.example) -> `backend/.env` and [`frontend/.env.example`](./frontend/.env.example) -> `frontend/.env` (both `.env` files are gitignored):

- **Backend (`backend/.env`):** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWKS_URL`, `GEMINI_API_KEY`, `FIREBASE_PROJECT_ID=medistory-1`, `GEMINI_MODEL=gemini-3.5-flash-lite`, `GEMINI_FALLBACK_MODEL=gemini-3.1-flash-lite`.
- **Frontend (`frontend/.env`):** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE_URL`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`.

### 3. Run Locally on Windows (`cmd` or PowerShell)

```bat
:: Terminal 1 — Start Backend (kills stale port 8000 listener first)
Start-Backend.cmd

:: Or run both Backend + Frontend dev servers:
Start-Medistory.cmd
```

<details>
<summary><strong>Manual Python / Vite Setup & Demo Seed Commands</strong></summary>

```powershell
# 1. Backend API (port 8000 -> http://localhost:8000/docs)
cd backend
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload

# 2. Optional: Seed synthetic demo users, 10 synthetic PDFs & consolidated dossiers
.\.venv\Scripts\python.exe scripts\seed.py
.\.venv\Scripts\python.exe scripts\generate_demo_pdfs.py
.\.venv\Scripts\python.exe scripts\backfill_dossiers.py

# 3. Frontend (port 5173 -> http://localhost:5173)
cd ..\frontend
npm install
npm run dev -- --host 0.0.0.0 --port 5173
```

</details>

---

## 📡 API Endpoint Summary

| Domain | Endpoints |
|---|---|
| **Health & Auth** | `GET /health` · `GET /health/gemini-test` · `GET /me` · `POST /auth/onboard` |
| **Patients & Timeline** | `GET/POST /patients` · `GET /patients/{id}` · `GET /patients/{id}/overview` · `GET /patients/{id}/timeline` · `POST /patients/{id}/compare` |
| **Documents & Facts** | `GET/POST /patients/{id}/documents` · `POST /documents/{id}/process` · `GET /documents/{id}/signed-url` · `GET /patients/{id}/facts` · `PATCH /facts/{id}` |
| **Analysis & Dossier** | `GET /patients/{id}/discrepancies` · `PATCH /discrepancies/{id}` · `GET /patients/{id}/missing` · `PATCH /missing/{id}` · `GET/POST /patients/{id}/brief(/regenerate)` · `GET/POST /patients/{id}/dossier(/regenerate)` |
| **Clinical Chat** | `POST /patients/{id}/chat` · `GET /patients/{id}/chat/conversations` |
| **Patient Self & MedistoryID** | `GET /me/record` · `GET/POST /me/documents` · `POST /me/documents/{id}/process` · `GET/PATCH /me/access/{id}` · `POST /me/access/grant` · `GET /me/insights` · `GET/POST /me/dossier(/regenerate)` · `POST /me/chat` · `GET /me/chat/conversations` · `GET /me/medistory-id` · `GET /medistory-id/{token}` · `POST /medistory-id/scan` · `POST/DELETE /me/share` · `GET /share/{token}` |
| **Admin** | `GET/POST /admin/doctors` · `GET/POST /admin/patients` · `GET/POST/PATCH /admin/access` · `GET /admin/stats` · `GET /admin/audit` |

---

## 🚀 Deployment Architecture

- **Frontend (Firebase Hosting):**
  ```bat
  cd frontend && npm run build && firebase deploy --only hosting --project medistory-1
  ```
- **Backend (Render Blueprint — Auto-Deploys on Push to `main`):**
  Defined in [`render.yaml`](./render.yaml) and [`backend/Dockerfile`](./backend/Dockerfile) (`python:3.13-slim` running single-process `uvicorn`). Pushing changes inside `backend/` to `main` triggers automatic Render container builds and `/health` zero-downtime rollouts.

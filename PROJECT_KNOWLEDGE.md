# MEDISTORY AI — Project Knowledge Reference

Concise reference of verified architecture, endpoints, auth flow, and storage so routine questions can be answered directly without re-scanning the codebase.

## 1. Live URLs & Local Services
- **Production Frontend (Firebase Hosting):** `https://medistory-1.web.app` (Project ID: `medistory-1`, configured in `.firebaserc` and `firebase.json` with `Cache-Control: no-cache, no-store, must-revalidate` for HTML routes and long cache for `/assets/**`).
- **Local Frontend (Vite):** `http://localhost:5173` (`frontend/src/lib/api.js` automatically targets `http://localhost:8000` when hostname is `localhost` or `127.0.0.1`).
- **Local Backend (FastAPI):** `http://localhost:8000` (Swagger docs at `/docs`, health at `/health`).

## 2. Hybrid Free-Tier Architecture
- **Authentication:** **Firebase Authentication** (`medistory-1` via `frontend/src/lib/firebase.js`) with Role Selection (`Patient`, `Doctor`, `Admin`) -> `Log in` / `Sign up` + **Continue with Google** in `frontend/src/pages/LoginPage.jsx`.
  - Backend (`backend/app/core/auth.py`) verifies both **Firebase RS256 ID Tokens** (Google JWKS) and **Supabase JWTs** (JWKS / HS256 / fallback), loading authoritative role from Supabase `public.profiles`.
  - `POST /auth/onboard` (`backend/app/routers/auth.py`) provisions `public.profiles` (and `public.patients` for Patients) via `ensure_supabase_auth_uuid()`.
- **Database & File Storage:** **Supabase** (`https://wkrjbnaksdrlbxiimsnh.supabase.co`).
  - **Storage:** Private bucket `medical-documents` (`public = false`), object path `<patient_id>/<document_id>.pdf`, viewed via 300s signed URLs (`GET /documents/{document_id}/signed-url`).
  - **PostgreSQL (`backend/supabase/schema.sql`):** 14 RLS-protected tables (`profiles`, `patients`, `doctor_patient_access`, `medical_documents`, `document_pages`, `medical_visits`, `medical_facts`, `discrepancies`, `missing_items`, `patient_summaries`, `chat_conversations`, `chat_messages`, `audit_logs`, `patient_sharing_sessions`) + `medical_timeline` VIEW + `handle_new_user` trigger.

## 3. Core Clinical Pipeline & Caching
- **PDF Ingestion (`backend/app/services/pdf_pipeline.py`):** Downloads PDF once (3-attempt retry), extracts text/vision pages + word bounding boxes with PyMuPDF + Gemini (`GEMINI_API_KEY` via `backend/app/services/gemini_client.py` with 60s timeout and transient socket/429/5xx retries), stores structured `medical_visits` & `medical_facts`, and runs deterministic analyzers (`discrepancies`, `missing_items`).
- **Stored Q&A & Summaries:**
  - `backend/app/services/chat_service.py` answers strictly from already-stored PostgreSQL `medical_facts` (zero PDF re-reads) and caches answers in `chat_messages` when identical questions repeat before new facts arrive.
  - `patient_summaries` caches generated 5-minute briefs (`backend/app/services/brief_service.py`) until facts change.

## 4. Key Frontend Entry Points
- **Logo & Theme:** Custom SVG `<MedistoryLogo />` & `<GoogleGLogo />` in `frontend/src/components/ui/MedistoryLogo.jsx`; Daylight Lavender palette in `frontend/tailwind.config.js` and `frontend/src/index.css`.
- **Patient Portal (`frontend/src/pages/patient/`):** `PatientDashboard.jsx`, `MyHistoryPage.jsx` (timeline + attention highlights), `PatientChatPage.jsx` (Ask AI chatbot), `MyDocumentsPage.jsx` (Supabase PDF upload + Extract Facts + View PDF), `DoctorAccessPage.jsx` (grant by doctor email + revoke), `PassportQRPage.jsx`, `ProfilePage.jsx`.
- **Doctor Portal (`frontend/src/pages/doctor/` & `frontend/src/components/doctor/`):** `DoctorDashboard.jsx`, `PatientDirectoryPage.jsx`, `PatientDetailPage.jsx`, `TimelineTab.jsx`, `RadarTab.jsx`, `MissingHistoryTab.jsx`, `CompareTab.jsx`, `BriefTab.jsx`, `ChatTab.jsx`, `DocumentViewerModal.jsx`.
- **Admin Portal (`frontend/src/pages/admin/`):** `AdminDashboard.jsx`, `AdminDoctorsPage.jsx`, `AdminPatientsPage.jsx`, `AdminAccessPage.jsx`, `AdminAuditPage.jsx`.

## 5. Active Accounts (Reference Only)
- **Admin:** `sonureddy29@gmail.com` (`admin@medistory-demo.org` is deactivated in `profiles`).
- **Demo Doctors:** `dr.meera@medistory-demo.org`, `dr.vikram@medistory-demo.org` (and `gsaiakhil789@gmail.com`).
- **Demo Patient:** `raghavendra@medistory-demo.org` (and `akhilgandloji789@gmail.com`).

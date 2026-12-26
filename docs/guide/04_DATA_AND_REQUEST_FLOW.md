# Data model and request flow

Canonical live schema: `backend/supabase/schema.sql`. Additive indexes, `data_version`, snapshot RPC, and atomic extract commit: `backend/supabase/migrations/20261225_fast_pipeline.sql`.

A separate ML cache schema lives in `ml/eval/supabase_schema.sql`. The live website API does not read those tables.

## Tables, in dependency order

| Order | Table | Purpose |
|---|---|---|
| 1 | `profiles` | User role (`admin` / `doctor` / `patient`), name, email, specialty, active flag |
| 2 | `patients` | Clinical identity, patient code, dossier pointers, `data_version` |
| 3 | `doctor_patient_access` | Consent: `pending` / `active` / `revoked` / `expired` |
| 4 | `medical_documents` | Uploaded file metadata and processing status |
| 5 | `document_pages` | Per-page extracted text and method (`text` or `vision`) |
| 6 | `medical_visits` | Admission, discharge, outpatient, lab, unknown |
| 7 | `medical_facts` | Cited facts with page, quote, bbox, verification |
| 8 | `discrepancies` | Deterministic conflicts and review status |
| 9 | `missing_items` | Deterministic gaps and review status |
| 10 | `patient_summaries` | Cached briefs, compare narratives, dossiers |
| 11 | `chat_conversations` | Chat threads. Schema requires `doctor_id` |
| 12 | `chat_messages` | Turns. `sender` check allows only `doctor` or `assistant` |
| 13 | `audit_logs` | Actor, action, patient, resource. Metadata must not store clinical values or secrets |
| 14 | `patient_sharing_sessions` | Emergency passport share tokens (hashed) |

Also in the live schema:

- View `medical_timeline` — facts and visits in one chronological feed
- Trigger `handle_new_user` — default `patient` profile on Supabase signup
- Trigger `bump_patient_data_version` — increments `patients.data_version` when facts, visits, or documents change
- Function `get_patient_snapshot` — packed clinical snapshot for voice
- Function `commit_document_extraction` — atomic replace of pages/visits/facts
- Full-text index on facts (see schema/migration)

### Important fact columns

`medical_facts` stores `category`, `name`, `normalized_name`, `value`, `unit`, `dosage`, `frequency`, `event_date`, `date_precision`, `source_page`, `source_text`, `source_text_matched`, `bbox`, `confidence`, `verification_status`.

Date precision can be `day`, `month`, `year`, or `unknown`. The timeline must keep partial dates instead of inventing a day.

Verification statuses: `unverified`, `verified`, `rejected`, `uncertain`.

Document statuses: `uploaded`, `extracting`, `analysing`, `done`, `failed`.

## RLS and access

RLS is enabled on every live table. The schema comment says deny-by-default. The only explicit policy in `schema.sql` is “Users can read own profile” on `profiles`.

The browser is not the clinical data path. FastAPI uses the service role **after** `require_patient_access` / `verify_patient_access`.

| Caller | Clinical patient API |
|---|---|
| Unauthenticated | `401` |
| Patient, own id | allowed |
| Patient, another id | `403` |
| Doctor, active consent | allowed |
| Doctor, no/expired/revoked consent | `403` |
| Admin | `403` |

Patient self routes use `resolve_self_patient` and never take another patient’s id from the client.

## Enumerations that matter

- Roles: admin, doctor, patient
- Access: pending, active, revoked, expired
- Fact categories: diagnosis, condition, medication, allergy, procedure, lab, observation, followup
- Resolution: open, reviewed, resolved

## Click-to-storage flows

### Sign in

1. User picks a role and signs in with Firebase email/password or Google.
2. Browser sends the Firebase ID token to `GET /me` and, on first use, `POST /auth/onboard`.
3. API verifies the token, loads or creates `profiles`, and returns the authoritative role.
4. UI routes to `/patient`, `/doctor`, or `/admin`.

### Patient or doctor uploads a report

1. UI collects a PDF/photo or a camera JPEG.
2. Patient: `POST /me/documents`. Doctor: `POST /patients/{id}/documents`.
3. API checks access, converts images to PDF, hashes, stores the private object, inserts `medical_documents`.
4. UI calls the matching process endpoint.
5. Pipeline writes pages, visits, facts, then radar/missing rows, then dossier.
6. When status becomes `done`, anatomy may unlock on the next documents load.

Duplicate hash for the same patient returns the existing document (`duplicate: true`) instead of a second copy.

### Citation click

1. UI has `document_id`, page, optional bbox and quote from a stored fact or chat citation.
2. `GET /documents/{id}/signed-url` checks access and returns a short-lived URL.
3. `DocumentViewerModal` renders the page and highlights the box when present.

### Doctor verifies a fact or conflict

1. Timeline inspector `PATCH /facts/{id}` with `verify`, `reject`, or `edit`.
2. Radar `PATCH /discrepancies/{id}` with `reviewed`, `resolved`, or `open`.
3. Missing `PATCH /missing/{id}` with `reviewed` or `resolved`.
4. Analyzers/dossier refresh as implemented in those routers. Audit rows are written.

### Ask AI

1. Patient `POST /me/chat` or doctor `POST /patients/{id}/chat`.
2. Service loads stored facts, visits, alerts, pages, and dossier.
3. Gemini returns an answer plus citation ids.
4. Server keeps only ids that belong to that patient and are not rejected.
5. If the model cited evidence and none of it validates, the answer is replaced with a no-verified-evidence message.
6. UI citation buttons open the viewer.

### Header voice clinical query

1. User speaks or types a non-navigation phrase.
2. If a stored patient UUID is in scope, the client calls voice search, then streamed ask.
3. API repeats auth + `verify_patient_access`.
4. Search returns documented vs medication-indicated rows from stored facts.
5. Ask returns cited text. TTS may follow.

### MedistoryID scan

1. Patient shows the permanent QR from `GET /me/medistory-id`.
2. Doctor decodes the QR locally and opens `/medistory-id/:token`.
3. Public GET returns a limited card. Doctor POST `/medistory-id/scan` verifies the HMAC token, ensures access, and returns the chart bundle.

### Emergency share view

1. Someone opens `/share/:token`.
2. `GET /share/{token}` checks hash, expiry, and revocation, then returns the emergency passport.
3. Create/revoke endpoints exist on `/me/share` but are not called by current frontend pages.

## Schema quirks a future tool should know

- Patient chat still writes user turns with `sender: "doctor"` because `chat_messages.sender` only allows `doctor` or `assistant`. See `chat_service.py`.
- `chat_conversations.doctor_id` is required even for patient-started threads. Confirm the current insert path in `chat_service.py` before changing chat storage.
- `patients.is_synthetic` defaults to true. Demo and admin-created patients are synthetic by design.

## What is not in the live database

- Qwen adapter weights
- MIRAGE training JSONL as application data
- `ml/eval` SQLite/Postgres cache tables
- Raw camera video

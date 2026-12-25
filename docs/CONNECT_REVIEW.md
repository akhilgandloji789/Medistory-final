# Medistory-final connection review (local only)

Base: Medistory-final `main` `44391c9d38c91df663487d280500c63c5973613c`.
Studio UI brought forward: medistory-ui-studio `main` `c2a5717abedf7a477da96572ab476591e134ac24` (sidebar pin and timeline wording), plus the later studio `main` `1b8a3098d21c84402f6f28e5f2c4d0ba96b2c8a9` (11:04 PM IST, voice intent parsing and embedded-mic message), ported by hand because Medistory-final's voice files differ from studio.

Nothing in this review copy has been pushed, merged, deployed, or applied to the live database.

## Changes in this copy

| File | Change |
|---|---|
| `frontend/src/components/layout/AppShell.jsx` | Studio `c2a5717`: doctor workspace sidebar stays pinned while the main content scrolls. |
| `frontend/src/components/doctor/TimelineTab.jsx` | Studio `c2a5717`: timeline wording and colours. |
| `frontend/src/components/landing/HeroHeartAccent.jsx` | Studio `c2a5717`: hero heart caption wording. |
| `frontend/src/pages/doctor/DoctorUploadPage.jsx` | Studio `c2a5717`: timeline subtitle wording. The file-only upload and removed camera code are kept. |
| `frontend/src/lib/voiceCommands.js` | Studio `1b8a309`: navigation commands (back, scroll, home, sign in, upload, timeline, anatomy) now match only explicit commands, so clinical phrases like "back pain", "down syndrome", "follow up", and "home medication" search instead of navigating. Page search ignores hyphens and dashes. Medistory-final's file-only upload wording is kept: "open camera" still opens file upload. Adds the mic-blocked messages and a standalone link that points to this site's own origin. Studio's hardcoded AI Studio preview host was not copied. |
| `frontend/src/context/VoiceAgentContext.jsx` | Studio `1b8a309`: detects when an embedded page blocks the microphone by permissions policy, and explains it in English, Hindi, or Telugu. Studio's `getUserMedia` microphone request was not copied, so the app still has no `getUserMedia`. |
| `frontend/src/components/voice/VoiceCommandModal.jsx` | Shows an "Open Medistory in its own tab" link when the microphone is blocked inside an embedded page. |
| `frontend/src/lib/logic.test.js` | Studio `1b8a309` tests for clinical-phrase search and mic-blocked messages, with the standalone link checked against this site's origin. |
| `frontend/src/components/doctor/BriefTab.jsx` | Doctor "Download .txt" now opens the stored `detailed_summary.txt` through the signed URL that `GET /patients/{patient_id}/dossier` already returns, the same way the patient documents page does. It falls back to the in-memory text if no signed URL is returned. |
| `model/scripts/setup_weights.py` | Adds `--check`, which reports whether the adapter weights and formulary index are present without downloading anything. |
| `README.md` | Documents where the trained weights live (release `v1.0.0` assets on `akhilgandloji789/medistory-rx-model`) and how to fetch them. |

## Button and control checklist

Every `<button>` in `frontend/src` was listed (127 buttons) and each handler was traced. Every API path the frontend calls exists on the backend, except `POST /auth/demo-login`, which is only referenced by an unused helper (see below).

| Area | Control | Backend route | Status |
|---|---|---|---|
| Sign in | Email/password sign in and sign up | Firebase/Supabase Auth, then `POST /auth/onboard`, `GET /me` | Connected |
| Sign in | Continue with Google | Firebase Google sign-in, then `POST /auth/onboard` | Connected |
| Sign in | Forgot / reset password, accept invitation | Supabase Auth | Connected |
| Sign in | `handleDemoQuickSignIn` calling `POST /auth/demo-login` | No backend route | Not connected, and not shown: no button calls this helper in Medistory-final. A passwordless demo login was not added because it would let anyone sign in as a demo role. |
| Shell | Sign out, mobile drawer, nav links | Client only / Supabase + Firebase sign out | Connected |
| Doctor dashboard | Patient list, overview, alerts, resolve alert | `GET /patients`, `GET /patients/{id}/overview`, `GET /patients/{id}/discrepancies`, `PATCH /discrepancies/{id}` | Connected |
| Doctor dashboard | Upload QR (MedistoryID) | Decodes QR image locally, opens `/medistory-id/{token}` which calls `GET /medistory-id/{token}` and `POST /medistory-id/scan` | Connected |
| Doctor upload / history | Register walk-in patient | `POST /patients` | Connected |
| Doctor upload / history | Upload PDF or image, process, retry, confirm identity | `POST /patients/{id}/documents`, `POST /documents/{id}/process` | Connected |
| Doctor upload / history | View PDF | `GET /documents/{id}/signed-url` | Connected |
| Patient detail | Timeline, filters, sort, scrubber | `GET /patients/{id}/timeline` | Connected (filters and playback are client side) |
| Patient detail | Verify / edit / reject fact | `PATCH /facts/{id}` | Connected |
| Patient detail | Compare by year or visit | `POST /patients/{id}/compare` | Connected |
| Patient detail | Radar reviewed / resolved / reopen | `PATCH /discrepancies/{id}` | Connected |
| Patient detail | Missing history reviewed / resolved | `PATCH /missing/{id}` | Connected |
| Patient detail | Brief load and regenerate | `GET /patients/{id}/brief`, `POST /patients/{id}/brief/regenerate`, dossier routes | Connected |
| Patient detail | Brief play / pause / resume / stop / chapters | Client playback; audio from `POST /api/voice/tts` where used | Connected |
| Patient detail | Download .txt (stored summary) | `GET /patients/{id}/dossier` signed URL | Connected in this copy (was a local text blob) |
| Patient detail | Chat ask and suggested questions | `POST /patients/{id}/chat`, `GET /patients/{id}/chat/conversations` | Connected |
| Patient detail | Source citations, view original record | `GET /documents/{id}/signed-url` | Connected |
| Patient detail | Living Anatomy controls, presets, reset | Client 3D view over stored facts; locked until `processing_status === 'done'` | Connected (client side) |
| Voice | Voice trigger, hold to talk, typed ask, chips, language | `GET /api/voice/search/{id}`, `GET /api/voice/brief/{id}`, `POST /api/voice/query`, `POST /api/voice/query/stream`, `POST /api/voice/tts` | Connected |
| Patient portal | Dashboard, history, profile | `GET /me/record`, `GET /me/access`, `GET /me/insights`, `GET /patients/{id}/timeline` | Connected |
| Patient portal | Upload, process, retry | `POST /me/documents`, `POST /me/documents/{id}/process` | Connected |
| Patient portal | View / regenerate / download summary | `GET /me/dossier`, `POST /me/dossier/regenerate` | Connected |
| Patient portal | Doctor access approve / revoke / grant by email | `GET /me/access`, `PATCH /me/access/{id}`, `POST /me/access/grant` | Connected |
| Patient portal | MedistoryID copy link, download QR, print | `GET /me/medistory-id` | Connected (client side actions on loaded data) |
| Patient chat | Ask | `POST /me/chat`, `GET /me/chat/conversations` | Connected |
| Admin | Stats, doctors, patients, access assign / revoke, audit filter | `/admin/*` routes | Connected |
| Admin | Copy invite link | Client clipboard | Connected (client side) |
| Demo workspace | `/demo/workspace` upload and voice | Local synthetic fixture by design | Not a backend control |
| Public | Emergency passport `/share/{token}` | `GET /share/{token}` | Connected |

Backend routes with no UI control: `POST /me/share` and `DELETE /me/share/{session_id}` (temporary emergency share links). The passport page shows the permanent MedistoryID QR instead, and `GET /me/medistory-id` already returns the sharing session list, but no button creates or revokes a temporary link. No UI control asks for this, so no button was added.

## Database and storage

Read-only check of live Supabase project `wkrjbnaksdrlbxiimsnh`:

- Tables: `profiles`, `patients` (includes `data_version`), `doctor_patient_access`, `medical_documents`, `document_pages`, `medical_visits`, `medical_facts`, `discrepancies`, `missing_items`, `patient_summaries`, `chat_conversations`, `chat_messages`, `audit_logs`, `patient_sharing_sessions`.
- View: `medical_timeline` with `security_invoker=true`.
- Functions: `get_patient_snapshot`, `commit_document_extraction`, `bump_patient_data_version` (all security invoker), `handle_new_user`.
- Storage: private bucket `medical-documents`, used for uploaded documents (`{patient_id}/{document_id}.pdf`) and stored summaries (`{patient_id}/detailed_summary.txt`).

Every table and bucket the backend uses exists live. No new tables or storage buckets are required by the current UI, so no SQL file was added and nothing was applied.

Notes:
- `backend/supabase/schema.sql` also lists optional `patients.detailed_summary`, `summary_storage_path`, and `summary_updated_at` columns that are not in the live database. The dossier code only writes them when they are present, and stores the summary in `patient_summaries` and Storage, so they are not required.
- `ml/eval/supabase_schema.sql` (`prescription_transcripts`, `prescription_audit_log`) belongs to the standalone ML eval app, which uses local SQLite. The website does not use it.
- The wearable tables are not included, because the watch-connection scaffold is not part of this work.

## Trained weights

Not committed. `python model/scripts/setup_weights.py` downloads `medistory_qwen25_vl_lora_step457.zip`, `medistory_qwen25_vl_lora_run2_ckpt300.zip`, and `formulary_index.pkl` from release `v1.0.0` of the private repo `akhilgandloji789/medistory-rx-model`. `--check` reports what is present. No release was created.

## Local copy note

This local copy was assembled from GitHub file reads. Binary assets (anatomy images, hero video, jury deck, sample prescription images, loss-curve images) and the large `ml/prepared/*.jsonl`, tokenizer, vocab, and merges files were not copied. They are unchanged on GitHub.

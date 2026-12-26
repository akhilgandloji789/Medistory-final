# Product intent and named features

This chapter describes what Medistory is for, using names that appear in the UI, code, or existing docs. If a marketing name is used in docs but the live UI uses a different label, both are recorded.

## The problem

A patient often arrives with papers from several hospitals and years: handwritten prescriptions, lab reports, blood tests, discharge summaries, admission notes. Those papers do not share a timeline, and they often disagree (dose changes, allergy vs “no known allergies”, two HbA1c values on the same date, an admission with no discharge summary).

Medistory’s job is to ingest those files, extract cited facts, flag conflicts and gaps with deterministic rules, and present a timeline, brief, anatomy view, and cited Q&A.

## Promise and clinical boundary

- Landing headline: “See what matters most in every medical record.”
- Banner tagline: “Five Minutes, Ten Years of History”
- App title: “MEDISTORY AI — Evidence-First Clinical History”
- Disclaimer used on share views and in the shell footer: “AI-assisted, for clinician review, not a diagnosis.”
- Voice disclaimer in `voice_pipeline/backend/voice_pipeline/engine.py`: “AI-assisted summary of stored records for clinician review. This is not a diagnosis and not a prescription.”

The product is decision support. It is not a medical device and not an autonomous clinician.

## Four jobs, in order

1. **Ingest** a PDF or report photo (and, on current `main`, a live camera still).
2. **Extract** visits and facts, keeping source page and quote.
3. **Check** the stored record with deterministic conflict and gap rules.
4. **Present** timeline, brief, anatomy, radar, compare, and cited Q&A for the patient or a consented doctor.

## Named features actually present

### Chronological timeline

UI: doctor **Timeline** tab, patient **My History**. Code: `frontend/src/components/doctor/TimelineTab.jsx`, `GET /patients/{id}/timeline`, view `medical_timeline`.

Why it exists: scattered papers become one dated feed. Partial dates stay visible instead of being invented as exact days.

### Citations / click-to-verify

UI: fact chips, chat citation buttons, anatomy `p.{n}` links, PDF viewer bounding boxes. Code: `DocumentViewerModal.jsx`, `GET /documents/{id}/signed-url`.

Why it exists: every clinical statement should be checkable against the original page. Chat and voice keep only citation ids that belong to that patient.

### Contradiction Radar

UI labels: **Radar**, **Alerts**, **Alerts & Radar**, **Alerts & Contradiction Radar**. Code: `RadarTab.jsx`, `analyzers.py`, `discrepancies` table.

Why it exists: hospitals disagree. Rules run before generative text. Doctors can mark reviewed, verify, or reopen.

Conflict types implemented in `analyzers.py`:

- `overlapping_medication_dose`
- `exact_duplicate_record`
- `different_drug_names`
- `allergy_contradiction`
- `same_date_lab_conflict`
- `diagnosis_wording_conflict`
- `admission_without_discharge`
- `repeated_procedure_short_window`

### Missing History Detector

UI labels: **Missing**, **Missing History**. Code: `MissingHistoryTab.jsx`, `missing_items` table.

Why it exists: absence is clinical information. Copy is framed as “not found in uploaded records,” not as proof the event never happened.

Gap types:

- `partial_or_unknown_date`
- `referenced_document_not_found`
- `incomplete_medication_details`
- `discharge_summary_not_found`
- `allergy_confirmation_not_found`
- `followup_record_not_found`

### Medical Time Machine / Compare

UI: **Compare** tab. Mode labels include **What Changed Since Last Visit**, **Time Machine (Year vs Today)**, **Visit vs Today**. Code: `CompareTab.jsx`, `POST /patients/{id}/compare`.

Why it exists: a doctor needs a snapshot diff, not only a full timeline. Older docs call this Time Machine Compare.

### 20-second clinical brief

UI: **20s Brief** tab. Player is a fixed 20.0s visual guide with four chapters (Overview, Diagnoses & Meds, Allergies & Conflicts, Labs & Gaps). Code: `BriefTab.jsx`, `lib/briefPlayer.js`.

The same tab also loads the stored clinical brief and dossier (`GET /patients/{id}/brief`, `GET /patients/{id}/dossier`). Older docs call the generated narrative a **5-minute brief**. Chat suggestion chips still say “5-minute summary.” Those are different surfaces:

| Surface | What it is on `main` |
|---|---|
| **20s Brief** tab | Visual 20-second player plus stored brief/dossier text, regenerate, print |
| Chat “5-minute summary” chips | Suggested questions sent to `POST .../chat` |
| `TwentySecondBrief.jsx` | Spoken 20-second brief used on `/demo/workspace` only |
| Voice **20-Sec Clinical Brief** | Demo workspace `VoiceCommandBar` only |

### Living Anatomy / Human Anatomy Explorer

UI heading on current `main`: **Human Anatomy Explorer**. Gating comment in `anatomyGating.js` still says “Living Anatomy.” README and PROJECT_ORDER also say Living Anatomy.

Code that is wired: `AnatomyExplorer.jsx` + `Anatomy3DCanvas.jsx` (Three.js). Unlock rule: at least one document with `processing_status === 'done'`. Landing hero does not mount this explorer.

Files present but **not imported by any live route**: `LivingAnatomy.jsx`, `AnatomyFigure.jsx`, `AnatomyUnlockPrompt.jsx`. The live explorer inlines its own locked-state upload/camera prompt.

Anatomy keeps three fact contexts: documented, medication-indicated, and lab. Medication-indicated findings are not treated as confirmed diagnoses.

### Voice assistant

Two live UIs on `main`:

1. **Header / shell voice control** (`VoiceTriggerButton` + `VoiceAgentContext`). Navigation, camera open, anatomy jump, and — when a real patient UUID is in scope — patient-scoped search and streamed ask through `/api/voice/*`.
2. **Spotlight `VoiceCommandBar`**. Mounted on `/demo/workspace` only. Search, Ask, Hold to Talk, language, 20-sec brief, demo chips, playback.

`VoiceCommandModal.jsx` exists and is not imported by any page.

Languages: `en-IN`, `hi-IN`, `te-IN`. TTS priority: ElevenLabs when configured, then edge-tts, then gTTS, then browser speech.

### MedistoryID and emergency passport

- Patient **MedistoryID** page: permanent QR card, copy link, download, print.
- Doctor QR scanner: upload image, live camera, or paste link.
- Public `/medistory-id/:token`: limited card for non-doctors; full consented workspace after a doctor signs in and scans.
- Public `/share/:token`: read-only emergency passport view.

Backend also has `POST /me/share` and `DELETE /me/share/{session_id}`. Current frontend pages do not call those create/revoke endpoints. The public view route exists.

### Role portals and consent

Patients grant or revoke doctor access. Doctors see only active, unrevoked, unexpired `doctor_patient_access` rows. Admins manage invites and access rows and cannot open charts.

### Camera Capture and file upload

On current `main`, report intake offers **both**:

- File/PDF/photo upload
- **Camera Capture** modal (`CameraCaptureModal.jsx`) using `getUserMedia`, with fallback to file upload

QR scanning also has its own camera mode.

This is a documented conflict with older notes. See [07_GAPS_CONFLICTS_SAFETY.md](./07_GAPS_CONFLICTS_SAFETY.md).

### Theme

Light parchment and night ultramarine. Toggle is on the landing header and portal `AppShell`. Preference is stored in `localStorage` key `medistory_theme`. PR #5 made night-theme text readable.

## What the live website does **not** call

- `model/` Qwen2.5-VL adapters and `model/inference/predict.py`
- `ml/` training/eval tray (`ml/eval/test_app.py` on port 8080)
- Formulary matcher scripts, even though landing/story copy and ML docs mention a 253k catalog snap

Live extraction, chat, brief, compare, dossier, and voice answers go through **Gemini** via `backend/app/services/gemini_client.py`, plus deterministic rules.

Unmerged PR #2 would add an optional GPU prescription-model bridge. That is not on `main`.

## Hackathon context (not a code fact)

This section is context from the task brief, not a measured judge result.

SNIST XTRM 2.0 judging was described as impact, technical execution, UX and polish, and creativity, 25% each. A recommended demo path was: upload a report, show timeline and citations, open Living Anatomy, then ask by voice and hear a cited answer, using ElevenLabs if claiming that track.

Do not treat any earlier estimated score as a judge result. None is stored as a verified outcome in this repository.

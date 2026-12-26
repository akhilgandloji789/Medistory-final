# Start here

This is the entry point for a new coding tool, AI agent, or engineer who has only this repository.

**Source of truth:** the code on `main`. This guide was written against commit `5a7105260af7c9fa727fbd39f8100f489e57e188` (merge of PR #5, black night theme), after PR #4 (final studio UI port) and PR #3 (`docs/PROJECT_ORDER.md`).

If a later commit changed behavior, trust the code and update this guide. Do not invent features, buttons, endpoints, scores, or plans that are not in the repo.

## What Medistory is

Medistory (also labeled **MEDISTORY AI** in the UI) is an AI-assisted medical-history intelligence platform. It turns scattered handwritten prescriptions, lab reports, blood tests, discharge summaries, and admission notes into one searchable, chronological, cited history for a consented doctor and for the patient.

The public landing headline on current `main` is:

> See what matters most in every medical record.

The banner asset `docs/medistory-banner.svg` also uses the tagline:

> Five Minutes, Ten Years of History

Clinical boundary, repeated in UI and API copy: **AI-assisted, for clinician review, not a diagnosis.** Demo records are synthetic.

## Who uses it

| Role | What they do | Home route |
|---|---|---|
| Visitor | Read the landing story, sign in, or open a public share/QR link | `/` |
| Patient | Own record, upload, timeline, Ask AI, MedistoryID, doctor consent | `/patient` |
| Doctor | Consented charts, upload, radar, brief, compare, chat, QR scan | `/doctor` |
| Admin | Invite users, assign/revoke access, read audit logs. No clinical charts | `/admin` |

## Reading order

Read these files in this order. Older docs remain in the repo; where they disagree with code, this guide records the disagreement in [07_GAPS_CONFLICTS_SAFETY.md](./07_GAPS_CONFLICTS_SAFETY.md).

1. This file — what the product is and how to read the rest
2. [01_PRODUCT.md](./01_PRODUCT.md) — product intent and named features
3. [02_SCREENS_AND_CONTROLS.md](./02_SCREENS_AND_CONTROLS.md) — every screen, button, tab, and control
4. [03_ARCHITECTURE.md](./03_ARCHITECTURE.md) — frontend, backend, auth, storage, ML, voice
5. [04_DATA_AND_REQUEST_FLOW.md](./04_DATA_AND_REQUEST_FLOW.md) — tables, access rules, click-to-storage flow
6. [05_HISTORY_AND_PLANS.md](./05_HISTORY_AND_PLANS.md) — what landed on `main`, what is unmerged, what is only implied
7. [06_RUN_CONFIGURE_DEMO.md](./06_RUN_CONFIGURE_DEMO.md) — how to run, configure, and demo without secrets
8. [07_GAPS_CONFLICTS_SAFETY.md](./07_GAPS_CONFLICTS_SAFETY.md) — gaps, doc/code conflicts, rules a future tool must not break
9. [08_FILE_MAP.md](./08_FILE_MAP.md) — folder and file map

Then open the matching source files.

## Status labels used in this guide

| Label | Meaning |
|---|---|
| **Implemented on `main`** | Present in the current `main` tree and wired into a live route or API |
| **In the repo, not wired** | File exists, but no live route or caller uses it |
| **Unmerged branch only** | Exists on an open PR branch, not on `main` |
| **Planned / implied** | Mentioned in docs, TODOs, or branch intent, but not built on `main` |
| **Decorative** | Visible UI with no clinical or navigation effect |
| **Partial** | UI exists, but a condition, missing caller, or auth mismatch can stop it |

## Older docs still in the repo

| File | Role |
|---|---|
| `README.md` | Short folder map and local run commands |
| `docs/PROJECT_ORDER.md` | Earlier reading-order overview (PR #3). Some statements are now stale; see gaps |
| `docs/APP_README.md` | Longer application README, stack, endpoints |
| `PROJECT_KNOWLEDGE.md` | Compact architecture notes. Contains account emails; do not copy credentials |
| `DEMO_GUIDE.md` | Synthetic demo walkthrough. Contains demo account details; do not copy passwords into new docs |
| `ml/README.md`, `model/README.md`, `voice_pipeline/README.md` | Offline/workspace docs for those folders |
| `docs/architecture-diagram.svg` | System diagram |

## Hard rules for any future change

These are product rules the code currently supports. Do not weaken them.

1. **Assist-only.** Medistory does not diagnose, prescribe, or invent treatment.
2. **No invented doses.** Missing, illegible, high-risk, or multi-strength doses stay empty and go to verification. The live Gemini extractor prompt says never invent facts, dates, values, or quotes. The offline Qwen model prompt says never guess a missing dose.
3. **`patient_id` scoping.** Clinical reads, chat, voice, uploads, and citations stay inside one patient record after `verify_patient_access`.
4. **Citations.** Clinical answers must point at stored facts/pages. The server drops citation ids that do not belong to that patient.
5. **Documented vs medication-indicated.** A written diagnosis is not the same as a condition inferred only from a medicine. Voice search and anatomy keep those tiers separate.
6. **Admin is not a clinician.** Admins get `403` on clinical patient APIs.
7. **Anatomy stays gated.** Personalized findings unlock only after at least one document has `processing_status === 'done'`. The landing hero does not show the anatomy explorer.
8. **No secrets in git or docs.** Env var names only.

## What this documentation change does not do

It does not change application behavior, UI, backend, database, models, or deploy config. It does not merge PRs or deploy.

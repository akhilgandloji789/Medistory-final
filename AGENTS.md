# Instructions for coding agents

Read [`docs/guide/00_START_HERE.md`](docs/guide/00_START_HERE.md) before changing this repository. That guide is the detailed map of product intent, screens, controls, architecture, data, history, run steps, gaps, and safety rules.

Then follow the numbered files in `docs/guide/`.

## Rules

- Treat current `main` code as the source of truth. If a doc disagrees with code, trust the code and record the disagreement.
- Do not invent features, buttons, endpoints, scores, credentials, or plans.
- Keep clinical work assist-only. Do not add diagnosis, prescribing, or invented doses.
- Keep every clinical read, chat, voice query, upload, and citation scoped to one `patient_id` after access checks.
- Keep documented conditions separate from medication-indicated context.
- Keep citations server-checked against that patient’s stored facts.
- Keep anatomy gated until a document has `processing_status === 'done'`. Do not put the anatomy explorer on the landing hero.
- Admins must stay blocked from clinical charts and PDFs.
- Do not commit `.env` files, API keys, passwords, tokens, or private patient data. List env var names only.
- Do not treat unmerged branches as shipped. Open PRs at the time of the guide: #1 voice-pipeline connection, #2 prescription-model website bridge.
- Camera Capture is present on current `main` beside file upload. Older notes that say file-only are stale for the website UI. The offline Qwen CLI still documents file/image input only.

## Existing docs

`README.md`, `docs/PROJECT_ORDER.md`, `docs/APP_README.md`, `PROJECT_KNOWLEDGE.md`, and `DEMO_GUIDE.md` remain in the repo. Prefer `docs/guide/` when they conflict, after verifying the code.

# History, current main, and unmerged work

This chapter uses git history and pull requests. It does not treat open PRs as shipped.

Documented `main` SHA: `5a7105260af7c9fa727fbd39f8100f489e57e188`.

## Commits on `main` (oldest to newest)

| SHA | What landed |
|---|---|
| `b163a92` | Initial commit |
| `9fcc56c` | Import Medistory full-stack voice, search, and organ mapping base |
| `ec316e1` | ML pipeline with patient-scoped lookup cache |
| `4214717` | Qwen2.5-VL QLoRA prescription model configs, matcher, and inference |
| `3062878` | Integrate the studio UI while keeping **file-only** upload and gated anatomy |
| `c871739` | Short folder-map README |
| `44391c9` | Studio UI can boot without production secrets; leftover capture copy dropped |
| `6d389f3` | `docs/PROJECT_ORDER.md` reading-order guide (PR #3) |
| `2ac3220` | Port the final studio UI and keep the patient-scoped voice pipeline (PR #4). This commit restored Camera Capture beside file upload |
| `0d7037a` | Black night theme with readable text (PR #5) |

Merged PRs:

| PR | Title | Merged |
|---|---|---|
| #3 | Add a reading-order guide for the Medistory repo and website | yes |
| #4 | Port the final studio UI into Medistory-final | yes |
| #5 | Port the black night theme and keep text readable | yes |

## What is implemented on `main`

- Role portals for patient, doctor, and admin
- Firebase sign-in plus API profile/role checks
- PDF and photo upload, camera stills, processing, citations
- Timeline, radar, missing history, compare/time machine, 20s brief, Ask AI
- Gated 3D anatomy explorer
- MedistoryID QR and public scan/share views
- Patient-scoped voice APIs
- Header voice control that can call those APIs when a real patient is in scope
- Gemini extraction and generative answers
- Deterministic conflict and gap rules
- Offline `ml/` and `model/` workspaces that the live website does not call

## Open pull requests (not on `main`)

Do not merge these as part of documentation work. Describe them only.

### PR #1 — `cursor/connect-voice-pipeline-f03b`

Title: Connect Aarya voice control to the patient-scoped pipeline.

Status: **open, unmerged**. Branch tip `85abfd0`. Merge-base with current `main` is `44391c9`, which is **before** the studio UI port and night theme. A raw diff against current `main` therefore also shows unrelated studio-UI files. Use the PR’s own commit, not a blind `main...branch` file list, to see intent.

What that commit would change, according to its message and file list:

- Send the global voice control’s search/ask through stored-record voice APIs when a chart is open
- Keep local navigation
- Treat clinical phrases such as “back pain” as search
- Request microphone access before recognition starts
- Touch `VoiceAgentContext.jsx`, `voiceCommands.js`, `VoiceCommandBar.jsx`, and related tests
- Add `frontend/src/lib/micPermission.js`

Current `main` already sends header clinical queries through the voice pipeline when a stored patient UUID is in scope (`VoiceAgentContext.runClinicalQuery`). PR #1 is therefore **not** the only connection. It is additional voice-control work that has not been rebased onto the studio UI. Do not assume PR #1’s exact behavior is what `main` does today.

The name “Aarya” appears in the PR #1 commit message. Current `main` source does not use that name in the frontend grep performed for this guide.

### PR #2 — `cursor/rx-model-website-bridge-ac83`

Title: Keep Gemini extraction and ensemble it with the step457 prescription model.

Status: **open, unmerged**. Commits `832cea1` and `9f073f1`. Same older merge-base `44391c9`.

What it would change:

- Optional GPU HTTP service around the step457 adapter (`model/service/`)
- Backend client/ensemble/mapper so prescription images can call that service when `RX_MODEL_URL` is set
- Keep Gemini for typed PDFs and failed GPU calls
- Merge Gemini and Qwen medications; send disagreements or single-model lines to verification
- Docs file `docs/RX_MODEL_SERVICE.md` on that branch only
- Extra env names on that branch (not on `main`): see the PR diff, including `RX_MODEL_URL`

On current `main`, the website still uses Gemini only for live extraction.

## Other remote branch

`origin/review/local-work-dec-25` contains “Save local Medistory-final connection review and Android watch-connection scaffold for review.” That work is not on `main` and is not an open PR in the list above. Treat it as unmerged local/review material. This guide does not claim an Android watch feature is shipped.

## Planned or implied, not built on `main`

These are labeled by source. They are not shipped features.

| Item | Source | Status |
|---|---|---|
| Connect/refine global voice beyond current `main` | PR #1 | Unmerged |
| Optional Qwen GPU bridge and Gemini+Qwen ensemble | PR #2 | Unmerged |
| Exact-prompt MIRAGE eval of `run2_ckpt300` | `model/README.md` | Pending in that README |
| Live website calling formulary matcher / 253k snap | Landing/ML copy vs live Gemini pipeline | Not wired on `main` |
| Frontend create/revoke emergency share links | Backend `POST/DELETE /me/share` with no frontend caller | API present, UI absent |
| Demo quick-login button | `RoleAuthPanel.handleDemoQuickSignIn` | Dead UI path; `/auth/demo-login` is not a backend route |
| `VoiceCommandBar` on production charts | `docs/PROJECT_ORDER.md` says chart pages render it | On `main`, only `/demo/workspace` mounts it |
| Android watch connection | `review/local-work-dec-25` | Unmerged review branch |

No TODO/FIXME comments in application source were found that define a formal roadmap. If a future plan is not in a PR, doc, or comment, it is not recorded here.

## Camera history

1. Older integration commit `3062878`: file-only upload.
2. Later commit `44391c9`: leftover capture copy dropped.
3. `docs/PROJECT_ORDER.md` (PR #3, before the final studio port): “There is no live camera capture on `main`.”
4. PR #4 / `2ac3220`: final studio UI port. Current `main` has `CameraCaptureModal` and Camera Capture buttons beside file upload.
5. `README.md` now says Camera Capture is beside file/PDF upload.
6. `model/README.md` and `ml/eval` voice demo still say file/image only. That remains true for those offline tools.

Current website UI on `main`: **Camera Capture and file upload are both offered.**

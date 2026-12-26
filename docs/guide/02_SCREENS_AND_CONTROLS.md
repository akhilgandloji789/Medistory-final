# Screens, controls, and buttons

This chapter inventories user-facing screens on `main` at `5a71052`. Labels are the visible strings in the current JSX. If a control is decorative, partial, or unwired, that is stated.

Shared chrome used on many screens is described once, then each route lists its own controls.

Wiring words:

- **Wired** — handler reaches navigation, local state that the page uses, or a real API
- **Partial** — works only under a condition, or a known gap exists
- **Decorative** — visual only
- **Unwired** — code exists but no live route mounts it

---

## Shared chrome

### Portal shell — `frontend/src/components/layout/AppShell.jsx`

Used by patient, doctor, and admin pages. Not used on landing, sign-in, share, MedistoryID, or demo workspace.

| Control | Label | What it does | Why it exists |
|---|---|---|---|
| Logo link | Medistory logo | Goes to `/` | Leave the portal without signing out |
| Nav items | Role nav from `frontend/src/lib/nav.js` | Route change; closes mobile drawer | Primary portal navigation |
| Identity text | Profile name / email, `{role} workspace` | Display only | Show who is signed in |
| **Sign out** | Sign out | Firebase + Supabase sign-out, then `/login` | End the session |
| Footer line | Evidence-first · not a diagnosis | Display only | Clinical boundary |
| Mobile menu | Open / close navigation menu | Drawer | Small screens |
| Drawer backdrop | (tap) | Close drawer | Same |
| Header voice | `VoiceTriggerButton` | Opens the voice panel | Hands-free nav and, when a patient is in scope, cited search |
| Theme toggle | Moon/sun button | Switches light parchment / night ultramarine | Readability; PR #5 |

Idle timeout: `AuthContext` signs the user out after 15 minutes of inactivity.

### Theme toggle — `ThemeToggleButton.jsx`

Aria labels: “Switch to light parchment theme” / “Switch to night ultramarine theme”. Title: “Light mode” / “Night mode”. Client-only. Present on landing and `AppShell`. Not on sign-in.

### Header voice control — `VoiceTriggerButton.jsx` + `VoiceAgentContext.jsx`

| Control | Label | What it does | API / code |
|---|---|---|---|
| Closed orb | aria “Open voice navigation and search” | Expands the bar | Local |
| Query field | placeholder “Search or cmd…” | Submit runs `runVoiceInput` | `parseVoiceIntent` then navigate/scroll/camera/anatomy or clinical query |
| Mic | start/stop listening | Browser speech recognition; also requests microphone | Partial: browser and iframe policy dependent |
| Language | EN / हिंदी / తెలుగు | Sets recognition and TTS language | Local |
| Collapse | aria “Collapse voice control” | Closes panel | Local |
| Dismiss | X | Clears reply | Local |
| Play / Pause / Resume / Stop | those words | Speaks or stops the reply | Browser speech or pipeline playback |
| Jump to match (N) | Jump to match | Scrolls/highlights DOM matches | Local + `ClinicalFocusContext` |
| Open full tab for mic | that phrase | Opens a standalone URL when mic is blocked in an iframe | `getStandaloneMicUrl` |

Navigation intents (explicit phrases only) include home, camera, upload, timeline/history, anatomy, back, and scroll. Anything else is treated as a clinical query.

Clinical query rules on `main`:

- No patient in scope → “Open a patient record first…”
- Demo id `demo-patient` → local fixture search, not the live API
- Real patient UUID → `pipeline.search` then `askStream` against `/api/voice/*`
- Answers append stored-record sources when ids are present

Patient id resolution (`voiceCommands.js`):

- `/doctor/patients/:id` uses that id
- `/demo/workspace` uses the open demo id
- `useOpenPatientScope` sets `openPatientId` on doctor dashboard, doctor upload/history/chat/alerts, doctor chart, patient dashboard, and patient history
- `/patient/*` can also use `selfPatientId` from `GET /me/record`
- `/medistory-id/:token` does **not** register a voice patient id, even after a doctor scan. Header clinical search on that route is partial.

Fallback floating voice orb appears on routes without a header trigger: demo, share, MedistoryID, forgot/reset password, accept invitation.

### Camera Capture modal — `CameraCaptureModal.jsx`

Used on patient dashboard, patient documents, doctor dashboard, doctor chart Docs tab, doctor upload workspace, MedistoryID doctor workspace, and demo workspace.

| Control | Label | What it does |
|---|---|---|
| Close | aria “Close camera capture” | Stops the stream and closes |
| Backdrop / Escape | — | Same |
| Flip | Flip | Switches front/rear camera |
| Capture Photo | Capture Photo | Draws a JPEG still named `prescription-capture-….jpg` |
| Retake | Retake | Restarts preview |
| Use Photo | Use Photo | Passes the file to the parent upload pipeline |
| Upload File / PDF Instead | that label | Closes and opens the file picker when the parent provided a fallback |
| Try Camera Again | that label | Retries `getUserMedia` after an error |

If the camera is missing or permission is denied, the modal tells the user to upload a file instead.

### PDF citation viewer — `DocumentViewerModal.jsx`

| Control | What it does | API |
|---|---|---|
| Split compare / Side by side | Layout toggle | Local |
| Prev / next page | PDF page | Local after signed URL load |
| Zoom in / out | Scale | Local |
| Open Tab | Opens the signed URL | URL from `GET /documents/{id}/signed-url` |
| Close | Dismiss | Local |
| Bbox hotspot | Focuses the cited excerpt | Uses stored `bbox` / quote when the opener passed them |
| Compare divider | Drag/keyboard resize | Local |

Signed URLs are short-lived (backend: 300 seconds). The modal subtitle mentions a private signed URL.

### Anatomy explorer — `AnatomyExplorer.jsx` + `Anatomy3DCanvas.jsx`

Mounted on patient dashboard, patient history, doctor dashboard, doctor chart Anatomy tab, doctor clinical suite, MedistoryID doctor suite, and demo workspace.

| Control | What it does | Status |
|---|---|---|
| Gender Auto / Female / Male / Neutral | Changes 3D proportions | Wired, visual |
| Layers All / Muscles / Nerves / Skeleton & Bones / Organs | Filters the 3D layers | Wired |
| Upload Report | Parent callback | Wired where the parent passed `onRequestUpload` |
| Camera Capture | Parent callback | Wired where the parent passed `onRequestCamera` |
| Substructure chips | Selects a region/substructure | Wired |
| Body systems Heart, Nerves, Endocrine, Metabolic, Renal, Skeleton | Selects a region | Wired; counts stay empty until a document is `done` |
| Fact `p.{n}` | Opens the citation viewer | Wired when the parent passed `onOpenDocument` |
| Anterior / Posterior / Lateral / Reset | Camera presets | Wired |
| Drag / scroll | Orbit and zoom | Wired |
| ECG strip “Sinus · 72 BPM · 0.83s” | Visual trace | Decorative. Title switches between “Live ECG” and “Cardiac Reference” after unlock |
| Legend Documented / Medication-indicated / Lab | Key | Decorative |

Unlock rule: `evaluateAnatomyReadiness` is true only when `documents` contains at least one `processing_status === 'done'`. Overview `processedCount` cannot unlock it.

### Disclaimer banner — `DisclaimerBanner.jsx`

Text: “AI-assisted, for clinician review, not a diagnosis. Synthetic patient data only.” Shown on emergency passport and MedistoryID views. No controls.

### Custom cursor — `CustomCursor.jsx`

Decorative pointer label from `data-cursor`. Disabled for coarse pointers or reduced motion.

### Unwired UI files

| File | Status |
|---|---|
| `pages/LoginPage.jsx` | Not mounted. `/login` renders `SignInPage` |
| `components/voice/VoiceCommandModal.jsx` | Not imported |
| `components/ui/LivingAnatomy.jsx` | Not imported |
| `components/ui/AnatomyFigure.jsx` | Not imported |
| `components/doctor/AnatomyUnlockPrompt.jsx` | Not imported |
| `components/voice/VoiceCommandBar.jsx` | Mounted only on `/demo/workspace` |
| `components/doctor/TwentySecondBrief.jsx` | Mounted only on `/demo/workspace` |
| `components/upload/ReportCaptureBar.jsx` | Mounted only on `/demo/workspace` |
| `RoleAuthPanel.handleDemoQuickSignIn` | Function exists; no button binds it. It would call `/auth/demo-login`, and no such backend route exists on `main` |

---

## Public landing — `/` — `LandingPage.jsx`

Layout: public video backdrop. No anatomy explorer.

| Control | Label | Action | Status |
|---|---|---|---|
| Logo | logo | `/` | Wired |
| Walkthrough | Walkthrough | Scroll to `#story-chapter` | Wired |
| Upload Flow | Upload Flow | Scroll to `#workflow` | Wired |
| How It Works | How It Works | Scroll to `#features` | Wired |
| Sign In | Sign In | `/signin` | Wired |
| Voice + theme | see shared chrome | — | Wired |
| Upload Report / Sign In | that label | `/signin` | Wired. Does not upload on this page |
| See How It Works | that label | Scroll to story | Wired |
| Scroll to explore | that label | Scroll to story | Wired |
| Hero pointer parallax | — | CSS variables | Decorative |
| 3D heart | — | Hover state | Decorative |
| Glass widgets (BPM, percents, etc.) | marketing numbers | none | Decorative |
| Scroll hairline | — | progress bar | Decorative |
| Feature arc tabs `01`–`04` and cards | Camera Capture & File Upload; 20-Second Clinical Brief; Report-Driven Patient Views; Role-Based Access & Citations | Jump/scroll the arc | Wired for scroll only. No upload on landing |
| Story step tabs and side rail | STEP labels | Jump story step | Wired |
| Story missing-dose demo | Confirm / Reset to null | Local story state | Decorative story |
| Story citation chips | e.g. Rx p.1 | Opens a story citation modal | Decorative story |
| Citation modal Done / X | Done | Close | Wired |
| Continue to Sign In | that label | `/signin` | Wired |
| Workflow cards | Sign in by role; Upload or capture a report; Review verified clinical insights | none | Informational |
| Footer Upload Report / Sign In | that label | `/signin` | Wired |

Landing copy mentions Camera Capture. The landing page itself has no camera or file input.

---

## Sign-in — `/signin` and `/login` — `SignInPage.jsx` + `RoleAuthPanel.jsx`

| Control | Label | Action | Status |
|---|---|---|---|
| Back to Medistory | that label | `/` | Wired |
| Voice | header voice | — | Wired. Clinical search has no patient |
| Logo | logo | `/` | Wired |
| Role cards | Patient / Doctor / Admin | Select role | Wired. Descriptions: “Timeline, Anatomy Explorer & MedistoryID”; “Patient charts, conflicts & 20s Brief”; “Clinicians, consent & audit logs” |
| Log in / Sign up | those tabs | Switch mode | Wired |
| Full name | Full name | Signup field | Wired |
| Medical specialty | Medical specialty | Doctor signup field | Wired |
| Email / Password | those labels | Firebase email auth | Wired when Firebase env is configured |
| Forgot password? | that link | `/forgot-password` | Wired |
| Submit | Sign in as {Role} / Sign up as {Role} | Firebase auth, then `POST /auth/onboard`, then role home | Wired when Firebase is configured |
| Continue with Google | that label | Popup or redirect, then onboard | Wired for Patient/Doctor. Admin Google shows an error |
| Admin signup blocker | invitation-only message | Blocks admin self-signup | Wired |
| Return to Overview | that link | `/` | Wired |

Query params: `?role=patient|doctor|admin`, `?redirect=/path` (must start with `/`).

The role cards contain `demoEmail` values in source. Those are not shown as a quick-login button. Do not copy credentials into docs.

`LoginPage.jsx` is an older compact sign-in page and is not routed.

---

## Password recovery

### `/forgot-password` — `ForgotPasswordPage.jsx`

| Control | Label | Action | Status |
|---|---|---|---|
| Back to sign in | that label | `/login` | Wired |
| Email address | that field | Local | Wired |
| Send reset link | that label / Sending link... | `sendPasswordResetEmail` when Firebase is configured | Partial: Firebase-only. If Firebase is unset, the page still follows the success path after the try |

### `/reset-password` and `/accept-invitation` — `SetPasswordPage.jsx`

| Control | Label | Action | Status |
|---|---|---|---|
| New password / Confirm | those fields | Local. Minimum 8 characters | Wired |
| Save password | that label | `supabase.auth.updateUser({ password })` | Partial: needs a Supabase recovery/invite session. Forgot-password email is Firebase, so the two stacks can disagree |

---

## Emergency passport — `/share/:token` — `EmergencyPassportView.jsx`

Read-only. No login required.

| Control | Action | API | Status |
|---|---|---|---|
| Load | Fetch passport | `GET /share/{token}` with `skipAuth` | Wired |
| Retry | Reload | same | Wired |
| Display | Patient code, expiry, views, allergies, contacts, conditions, meds, procedures | — | Read-only |
| Disclaimer | — | — | Display |
| Fallback voice orb | Navigation only | No patient scope | Partial |

No upload, camera, or share-create button on this page. Creating a share link is a backend capability (`POST /me/share`) with no current frontend caller.

---

## MedistoryID scan — `/medistory-id/:token` — `MedistoryIDScanView.jsx`

### Non-doctor / public

| Control | Label | Action | Status |
|---|---|---|---|
| Load | — | `GET /medistory-id/{token}` skipAuth | Wired |
| Doctor Sign In / Continue with Google | that label | `/login?role=doctor&redirect=/medistory-id/:token` | Wired |
| View My MedistoryID | that label | `/patient/medistory-id` | Wired if a patient is signed in |
| Retry | Retry | Reload | Wired |
| Clinical summary cards | allergies, contact, conditions, meds | Display | Read-only |

### Signed-in doctor

Load uses `POST /medistory-id/scan` with `{ token_or_url }`. That verifies the QR, links access, and returns the clinical bundle.

| Control | Label | Action | API |
|---|---|---|---|
| Open Full Patient Chart / Full Chart | those labels | `/doctor/patients/:id` | Navigation |
| Patient Directory / Directory | those labels | `/doctor/patients` | Navigation |
| Upload PDF / File | that label | Upload then process | `POST /patients/:id/documents`, `POST /documents/:id/process` |
| Camera Capture | that label | Modal → same pipeline | Same |
| View PDF | that label | Citation viewer | Signed URL |
| Clinical suite tabs | Anatomy, Timeline, AI Chat, Alerts, 20s Brief, Compare, Missing | Same tab components as the doctor chart | Patient APIs |
| Chat | Ask and citations | `POST /patients/:id/chat` | Doctor-only |

Anatomy upload/camera buttons inside the suite are not passed on this page; upload lives in the section above.

---

## Demo workspace — `/demo/workspace` — `DemoWorkspacePage.jsx`

Local fixture. No persistence. `patientId` is `demo-patient`.

| Control | Label | Action | Status |
|---|---|---|---|
| VoiceCommandBar | Search, Ask, Hold to Talk, EN/हिंदी/తెలుగు, 20-Sec Clinical Brief, chips thyroid/diabetes/blood pressure, Play/Pause/Replay/Stop | Fixture search/brief | Wired locally |
| TwentySecondBrief | Play 20-second brief and playback | Local/TTS | Wired to static brief |
| AnatomyExplorer | Upload Report / Camera when locked | Unlocks local fixture | Wired locally |
| ReportCaptureBar | Upload PDF or photo | Fake process, unlocks anatomy | Local only |
| Camera Capture | that label | Modal → unlock | Local only |

This is the only live route that mounts `VoiceCommandBar`.

---

## Patient portal

Nav (`PATIENT_NAV`): Dashboard, My History, Ask AI, My Documents, MedistoryID, Doctor Access, Profile.

Patient APIs are mostly `/me/*`. The backend resolves the patient from the signed-in profile.

### `/patient` — `PatientDashboard.jsx`

Loads `GET /me/access`, `GET /me/record`, `GET /me/insights`.

| Control | Label | Action | Status |
|---|---|---|---|
| Open alerts link | `{N} open alert(s)` | `/patient/history` | Wired when count > 0 |
| Manage Doctor Access / Doctor Access | those labels | `/patient/access` | Wired |
| MedistoryID | that label | `/patient/medistory-id` | Wired |
| Verified ring and fact/PDF counts | — | Display | Wired data |
| Anatomy explorer | see shared | Upload goes to `/patient/documents`; Camera opens modal | Wired |
| Camera Use Photo | — | `POST /me/documents` then `POST /me/documents/{id}/process` | Wired |
| Camera fallback | Upload File / PDF Instead | `/patient/documents` | Wired |
| Anatomy `p.{n}` | — | Citation viewer | Wired |
| Retry | Retry | Reload | Wired |

### `/patient/history` — `MyHistoryPage.jsx`

| Control | Label | Action | Status |
|---|---|---|---|
| Ask Medistory AI | that label | `/patient/chat` | Wired |
| Alert / verified contradiction cards | — | Display | Wired data, no click actions |
| Anatomy upload and camera | Upload Report / Camera Capture | Both navigate to `/patient/documents` | Partial for camera: no in-page modal |
| TimelineTab | filters, player, citations | `GET /patients/{id}/timeline` | Wired. `canEditFacts={false}` so Verify/Edit/Reject are hidden |
| Retry | Retry | Reload | Wired |

### `/patient/chat` — `PatientChatPage.jsx` + `ChatTab.jsx`

`apiPrefix="/me"`, `mode="patient"`.

| Control | Label | Action | API |
|---|---|---|---|
| Suggested chips | four patient questions, including a 5-minute visit summary | Send | `POST /me/chat` |
| Input | Ask a question or tap a topic... | Type | Local |
| Ask | Ask | Send | `POST /me/chat` |
| Citation buttons | `{filename} · p.{n}` | Open viewer with quote/bbox | Signed URL |
| Retry | Retry | Reload history | `GET /me/chat/conversations` |

`?q=` auto-sends once.

Patient chat subtitle says “Gemini-powered clinical Q&A grounded strictly in your uploaded medical PDFs.” The service answers from stored facts and the dossier, not by re-reading PDFs on every question.

### `/patient/documents` — `MyDocumentsPage.jsx`

Subtitle currently says “Upload medical PDFs directly to Supabase Storage”. The page actually posts to FastAPI `/me/documents`. The API stores the object; the browser is not the clinical storage path.

| Control | Label | Action | API |
|---|---|---|---|
| Upload PDF / File | that label / Uploading... | File picker, multiple, PDF and images | `POST /me/documents` then process |
| Camera Capture | that label | Modal → same queue | Same |
| View Summary / Hide Summary | those labels | Toggle dossier text | `GET /me/dossier` |
| Download .txt | that label | Download | Signed URL or blob |
| Refresh | Refresh / Updating... | `POST /me/dossier/regenerate` | Wired |
| Extract Facts | that label | Re-process | `POST /me/documents/{id}/process` |
| Confirm Identity & Extract | that label | Process with `confirm_identity` | Same, when the error mentions identity |
| View PDF | that label | Viewer without citation bbox | Signed URL |
| Upload Medical PDF | empty-state action | Opens file input | Wired |
| Retry | Retry | Reload | Wired |

Limits enforced by the API: 15 MB, 40 pages, PDF/JPG/PNG/WEBP. Images become a one-page PDF.

### `/patient/medistory-id` and `/patient/passport` — `PassportQRPage.jsx`

| Control | Label | Action | Status |
|---|---|---|---|
| QR | generated from `{origin}/medistory-id/{token}` | Display | Wired from `GET /me/medistory-id` |
| Copy ID Link | that label | Clipboard | Wired |
| Download QR | that label | PNG download | Wired |
| Print Card | that label | `window.print()` | Wired |
| Clinical card summary | allergies, contact, conditions, meds | Display | Read-only |
| Linked doctor Active badges | Active | Display | Wired |
| Retry | Retry | Reload | Wired |

No create/revoke emergency-share buttons on this page.

### `/patient/access` — `DoctorAccessPage.jsx`

| Control | Label | Action | API |
|---|---|---|---|
| Email | placeholder `doctor@hospital.org` | Local | — |
| Grant Access | Grant Access / Sharing... | Grant by email | `POST /me/access/grant` |
| Optional consent expiry | datetime | Sent on approve | Local until approve |
| Approve Access | that label | Approve pending row | `PATCH /me/access/{id}` |
| Revoke Immediately | that label | Revoke | `PATCH /me/access/{id}` |
| Retry | Retry | Reload | `GET /me/access` |

### `/patient/profile` — `ProfilePage.jsx`

Read-only demographics from `GET /me/record`. Retry on error. No edit/save controls.

---

## Doctor portal

Nav: Dashboard, Patient Directory, Patient History, Ask AI, Alerts & Radar, Upload Files.

Doctors only see patients with active consent.

### `/doctor` — `DoctorDashboard.jsx`

Loads `GET /patients`, then overview and discrepancies for the first 12 patients.

| Control | Label | Action | Status |
|---|---|---|---|
| Upload Patient Files | that label | `/doctor/upload` | Wired |
| Upload MedistoryID QR / Upload QR | those labels | Opens QR scanner | Wired |
| Open Patient Directory / Directory | those labels | `/doctor/patients` | Wired |
| Patient anatomy select | patient names | Chooses which chart the explorer shows | Wired |
| All / Open / Verified | those filters | Filters contradiction cards | Wired |
| Contradiction card actions | Mark Reviewed, Verify Contradiction, Reopen, optional note, `p.N` sources | `PATCH /discrepancies/{id}` | Wired |
| Anatomy camera | Camera Capture | Upload for the selected patient, then process | Partial. Upload uses `POST /patients/{id}/documents`. Process then calls `POST /patients/{id}/documents/{docId}/process`, which is **not** a backend route. The live doctor process route is `POST /documents/{docId}/process`. The dashboard swallows the process error and still reloads. |
| Record Clarity ring and stat pills | — | Display | Decorative/computed |
| Retry | Retry | Reload | Wired |

### `/doctor/patients` — `PatientDirectoryPage.jsx`

| Control | Label | Action |
|---|---|---|
| Search | Filter by name or patient code... | Client filter of `GET /patients` |
| Upload MedistoryID QR | that label | QR scanner → `/medistory-id/:token` |
| Row name/code | — | Open chart |
| History | History | Chart `?tab=timeline` |
| AI Chat | AI Chat | Chart `?tab=chat` |
| Upload & Docs | Upload & Docs | Chart `?tab=documents` |
| Open Chart | Open Chart | `/doctor/patients/:id` |

### `/doctor/patients/:patientId` — `PatientDetailPage.jsx`

Tabs, in order: **Overview**, **Anatomy**, **Timeline**, **Compare**, **Radar**, **20s Brief**, **Missing**, **Docs**, **AI Chat**. `selectTab` writes `?tab=` except Overview, which clears the param.

| Control | Label | Action | Status |
|---|---|---|---|
| Back to Patient Directory | that label | `/doctor/patients` | Wired |
| Overview stat cards | Documents, Facts, Conflicts, Not Found | Display | Wired data |
| Open Radar | that label | Switches tab locally | Partial: does not update `?tab=` |
| Docs: Upload PDF / File | that label | Upload + process | Wired |
| Docs: Camera Capture | that label | Modal → same | Wired |
| Docs: View | View | Viewer | Wired |
| Docs: Retry / Process | those labels | `POST /documents/{id}/process` | Wired |
| Other tabs | see clinical components below | — | Wired |

### `/doctor/upload`, `/doctor/history`, `/doctor/chat`, `/doctor/alerts` — `DoctorUploadPage.jsx`

Same page component. `pageKey` changes title and the initial clinical-suite tab:

| Route | Title | Initial suite tab |
|---|---|---|
| `/doctor/upload` | Upload Patient Files | timeline |
| `/doctor/history` | Patient Health History | timeline |
| `/doctor/chat` | Ask Medistory AI (Doctor) | chat |
| `/doctor/alerts` | Alerts & Contradiction Radar | radar |

| Control | Label | Action | API |
|---|---|---|---|
| New Walk-in Patient / Close Form | those labels | Toggle form | Local |
| Walk-in fields | Patient full name *, DOB, Sex, Blood | Local | — |
| Create & Select Patient | that label | Create walk-in | `POST /patients` |
| Active Patient Record | select | Choose patient | `GET /patients` |
| Upload PDF / File | that label | Upload + process | documents APIs |
| Camera Capture | that label | Modal → same | same |
| Full Chart View / Full Chart | those labels | Open `PatientDetailPage` | Navigation |
| Extract Facts / Confirm Identity & Extract | those labels | Re-process | process API |
| View PDF | that label | Viewer | Signed URL |
| Upload Medical PDF | empty state | File input | Wired |
| Clinical suite | see below | — | Wired |

### Doctor clinical suite — `DoctorClinicalSuite.jsx`

Used on upload/history/chat/alerts pages and on the MedistoryID doctor view. Tabs: **Anatomy**, **Timeline**, **AI Chat**, **Alerts**, **20s Brief**, **Compare**, **Missing**. No Overview or Docs tab here.

Attention banner lists open discrepancies. Read-only.

---

## Clinical tab components

### Timeline — `TimelineTab.jsx`

| Control | Effect | API |
|---|---|---|
| Oldest → Newest / Newest → Oldest | Client sort | — |
| All, Diagnoses, Medications, Allergies, Labs, Procedures, Hospital visits | `category` | `GET /patients/{id}/timeline` |
| Year, From date, To date | date filters | same |
| Show rejected facts | `include_rejected=true` | same |
| Prev / Play / Pause / Next, slider, date ticks | Milestone player | Local |
| Fact pills | Open inspector | Local |
| Details (+N more) / Hide Details | Expand | Local |
| View Report / View Original Report | Viewer | Signed URL |
| Inspector: View Original Record (Page N) | Viewer with quote/bbox | Signed URL |
| Inspector: Verify / Edit / Reject / Save & Verify Edit | Doctor only (`canEditFacts`) | `PATCH /facts/{id}` |
| Edit fields | Value, Unit, Dosage, Frequency, Clinician note | same |

Patients see the timeline without verify/edit/reject.

### Radar — `RadarTab.jsx`

| Control | API |
|---|---|
| All / Open / Verified | Local filter of `GET /patients/{id}/discrepancies` |
| Optional note | Sent as `resolution_note` |
| Mark Reviewed | `PATCH /discrepancies/{id}` status `reviewed` |
| Verify Contradiction / Verify | status `resolved` |
| Reopen | status `open` |
| Source `p.N` | Viewer |

### Missing history — `MissingHistoryTab.jsx`

| Control | API |
|---|---|
| Mark Reviewed | `PATCH /missing/{id}` status `reviewed` |
| Resolve | status `resolved` |

No reopen control for closed missing items.

### Compare — `CompareTab.jsx`

| Control | API |
|---|---|
| What Changed Since Last Visit | `POST /patients/{id}/compare` mode `last-visit` |
| Time Machine (Year vs Today) | mode `year` plus Snapshot Year and Compare |
| Visit vs Today | mode `visit` plus Select Visit and Compare |
| `p.N` on diff rows | Viewer |

Mount runs `last-visit` automatically. Narrative is requested (`include_narrative: true`).

### 20s Brief — `BriefTab.jsx`

| Control | Action |
|---|---|
| Play / Play Again / Pause / Resume / Stop | Local 20s visual player. No audio in this player. Resume is the label shown after Pause |
| Chapter buttons | Jump to 0–5s, 5–10s, 10–15s, 15–20s |
| Stored Summary / Hide Summary | Toggle dossier text |
| Download .txt | Client download |
| Regenerate | `POST .../brief/regenerate` and `POST .../dossier/regenerate` |
| Print / PDF | `window.print()` |

Also shows brief sections, `LabTrendChart` (only if at least two dated HbA1c points), and the gated anatomy explorer.

### Chat — `ChatTab.jsx`

Doctor suggested chips include a 5-minute summary, disagreement/interaction questions, critical details, and missing dates. Input placeholder: “Ask about this patient...”. **Ask** posts to `/patients/{id}/chat`. Citations open the viewer.

### QR scanner — `QRScannerModal.jsx`

Title: “Scan or Upload MedistoryID QR”.

| Control | Label | Action |
|---|---|---|
| Mode | Upload Image / Camera Capture | Switch |
| Drop zone | Drop a MedistoryID QR image here | Local `jsQR` decode |
| Upload QR Image | that label | File decode |
| Use Camera | that label | Switch to camera |
| Retry Camera | that label | Restart preview |
| Upload Image Instead | that label | Switch to upload |
| Flip Camera | that label | Facing mode |
| Capture & Decode | that label | Snap and decode |
| Paste field | Or paste MedistoryID link / token | Local |
| Open | Open | Navigate to `/medistory-id/:token` |
| Close | aria “Close QR dialog” | Close |

Decode is local. The backend is called after navigation to the scan view.

---

## Admin portal

Nav: Dashboard, Doctors, Patients, Access Control, Audit Logs. No clinical chart routes.

### `/admin` — `AdminDashboard.jsx`

| Control | API / status |
|---|---|
| Metric cards | `GET /admin/stats` |
| Document Pipeline Breakdown bar chart | same, aggregate statuses only |
| Zero Clinical Access panel | Decorative policy copy |
| Retry | Reload |

### `/admin/doctors` — `AdminDoctorsPage.jsx`

Fields: full name, email, specialty. **Create Doctor Invite** → `POST /admin/doctors`. **Copy Invite Link** copies the returned link. List: `GET /admin/doctors`.

### `/admin/patients` — `AdminPatientsPage.jsx`

Fields: full name, patient code, email, DOB, sex, blood group, emergency contact name/phone. **Create Patient Invite** → `POST /admin/patients`. **Copy Invite Link**. List: `GET /admin/patients` (metadata, not charts).

### `/admin/access` — `AdminAccessPage.jsx`

Doctor select, patient select, optional expiry. **Assign Access (Pending)** → `POST /admin/access`. **Revoke** → `PATCH /admin/access/{id}`. Subtitle: patient consent is required to activate; admin can revoke.

### `/admin/audit` — `AdminAuditPage.jsx`

Filter field placeholder “Filter by action (e.g. document, access)...”. **Filter** → `GET /admin/audit?action=`. Rows are read-only.

---

## Unknown or easy-to-misread controls

- Landing “Upload Report / Sign In” does not upload. It opens sign-in.
- Doctor dashboard “Upload MedistoryID QR” opens the QR scanner, not a report upload.
- `MyDocumentsPage` subtitle mentions direct Supabase Storage upload; the code uses FastAPI.
- Header voice on a public page cannot search a chart.
- `/demo/workspace` looks like the clinical product but does not persist uploads.

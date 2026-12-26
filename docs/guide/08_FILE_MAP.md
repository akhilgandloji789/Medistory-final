# Folder and file map

Use this map to find the code behind each feature. Paths are relative to the repository root.

## Root

| Path | What it is |
|---|---|
| `README.md` | Short folder map and run commands. Points at this guide |
| `AGENTS.md` | Coding-agent entry rules |
| `docs/guide/` | This detailed guide |
| `docs/PROJECT_ORDER.md` | Earlier reading-order overview |
| `docs/APP_README.md` | Longer application README |
| `docs/architecture-diagram.svg` | System diagram |
| `docs/medistory-banner.svg` | Banner with the “Five Minutes, Ten Years of History” tagline |
| `PROJECT_KNOWLEDGE.md` | Compact notes |
| `DEMO_GUIDE.md` | Synthetic demo walkthrough |
| `Medistory_AI_Jury_Deck.pptx` | Presentation deck |
| `firebase.json`, `.firebaserc` | Frontend hosting |
| `render.yaml` | Backend deploy blueprint |
| `Start-Backend.cmd`, `Start-Medistory.cmd` | Windows launch helpers |
| `frontend/` | React studio UI |
| `backend/` | FastAPI API, schema, tests, scripts |
| `voice_pipeline/` | Reusable voice package |
| `ml/` | Prescription ML workspace, not the live API |
| `model/` | Qwen adapters and standalone inference, not called by `main` website |

## Frontend routes → files

| Route | File |
|---|---|
| `/` | `frontend/src/pages/LandingPage.jsx` |
| `/signin`, `/login` | `frontend/src/pages/SignInPage.jsx` |
| `/forgot-password` | `frontend/src/pages/ForgotPasswordPage.jsx` |
| `/reset-password`, `/accept-invitation` | `frontend/src/pages/SetPasswordPage.jsx` |
| `/share/:token` | `frontend/src/pages/EmergencyPassportView.jsx` |
| `/medistory-id/:token` | `frontend/src/pages/MedistoryIDScanView.jsx` |
| `/demo/workspace` | `frontend/src/pages/DemoWorkspacePage.jsx` |
| `/patient` | `frontend/src/pages/patient/PatientDashboard.jsx` |
| `/patient/history` | `frontend/src/pages/patient/MyHistoryPage.jsx` |
| `/patient/chat` | `frontend/src/pages/patient/PatientChatPage.jsx` |
| `/patient/documents` | `frontend/src/pages/patient/MyDocumentsPage.jsx` |
| `/patient/medistory-id`, `/patient/passport` | `frontend/src/pages/patient/PassportQRPage.jsx` |
| `/patient/access` | `frontend/src/pages/patient/DoctorAccessPage.jsx` |
| `/patient/profile` | `frontend/src/pages/patient/ProfilePage.jsx` |
| `/doctor` | `frontend/src/pages/doctor/DoctorDashboard.jsx` |
| `/doctor/patients` | `frontend/src/pages/doctor/PatientDirectoryPage.jsx` |
| `/doctor/patients/:patientId` | `frontend/src/pages/doctor/PatientDetailPage.jsx` |
| `/doctor/upload`, `/history`, `/chat`, `/alerts` | `frontend/src/pages/doctor/DoctorUploadPage.jsx` |
| `/admin` | `frontend/src/pages/admin/AdminDashboard.jsx` |
| `/admin/doctors` | `frontend/src/pages/admin/AdminDoctorsPage.jsx` |
| `/admin/patients` | `frontend/src/pages/admin/AdminPatientsPage.jsx` |
| `/admin/access` | `frontend/src/pages/admin/AdminAccessPage.jsx` |
| `/admin/audit` | `frontend/src/pages/admin/AdminAuditPage.jsx` |

Route table source: `frontend/src/App.jsx`. Nav labels: `frontend/src/lib/nav.js`.

## Frontend feature → files

| Feature | Files |
|---|---|
| App boot and routes | `frontend/src/main.jsx`, `App.jsx` |
| Auth session | `context/AuthContext.jsx`, `lib/firebase.js`, `lib/supabase.js`, `components/auth/ProtectedRoute.jsx`, `RoleAuthPanel.jsx` |
| API client | `lib/api.js` |
| Portal chrome | `components/layout/AppShell.jsx` |
| Theme | `context/ThemeContext.jsx`, `components/ui/ThemeToggleButton.jsx`, `lib/themeWipe.js`, `index.css` |
| Landing story | `components/landing/*`, `hooks/useLandingLenis.js` |
| Camera stills | `components/ui/CameraCaptureModal.jsx` |
| File upload bar (demo) | `components/upload/ReportCaptureBar.jsx` |
| Timeline | `components/doctor/TimelineTab.jsx` |
| Radar | `components/doctor/RadarTab.jsx` |
| Missing history | `components/doctor/MissingHistoryTab.jsx` |
| Compare / time machine | `components/doctor/CompareTab.jsx` |
| 20s brief | `components/doctor/BriefTab.jsx`, `lib/briefPlayer.js` |
| Spoken demo brief | `components/doctor/TwentySecondBrief.jsx` |
| Chat | `components/doctor/ChatTab.jsx` |
| PDF citations | `components/doctor/DocumentViewerModal.jsx` |
| Anatomy | `AnatomyExplorer.jsx`, `Anatomy3DCanvas.jsx`, `lib/anatomyGating.js`, `lib/anatomyModel3D.js`, `lib/anatomyGender.js` |
| QR scan | `components/doctor/QRScannerModal.jsx` |
| Header voice | `components/ui/VoiceTriggerButton.jsx`, `context/VoiceAgentContext.jsx`, `lib/voiceCommands.js` |
| Demo voice bar | `components/voice/VoiceCommandBar.jsx` → `@voice-pipeline` |
| Clinical focus / open patient | `context/ClinicalFocusContext.jsx`, `hooks/useOpenPatientScope.js` |
| Unwired leftovers | `LoginPage.jsx`, `VoiceCommandModal.jsx`, `LivingAnatomy.jsx`, `AnatomyFigure.jsx`, `AnatomyUnlockPrompt.jsx` |

## Backend

| Concern | Path |
|---|---|
| App entry | `backend/app/main.py` |
| Settings | `backend/app/core/config.py` |
| Auth | `backend/app/core/auth.py` |
| Access | `backend/app/core/access.py` |
| Audit | `backend/app/core/audit.py` |
| Rate limit | `backend/app/core/rate_limit.py` |
| Security headers / errors | `backend/app/core/security.py` |
| Health | `backend/app/routers/health.py` |
| Auth routes | `backend/app/routers/auth.py` |
| Admin | `backend/app/routers/admin.py` |
| Patients | `backend/app/routers/patients.py` |
| Documents | `backend/app/routers/documents.py` |
| Patient self | `backend/app/routers/me.py` |
| Facts | `backend/app/routers/facts.py` |
| Timeline | `backend/app/routers/timeline.py` |
| Analysis | `backend/app/routers/analysis.py` |
| Chat | `backend/app/routers/chat.py` |
| Share / QR | `backend/app/routers/share.py` |
| Voice mount | `backend/app/routers/voice.py`, `voice_pipeline_boot.py` |
| PDF pipeline | `backend/app/services/pdf_pipeline.py` |
| Gemini | `backend/app/services/gemini_client.py` |
| Deterministic extract fallback | `backend/app/services/deterministic_extractor.py` |
| Analyzers | `backend/app/services/analyzers.py` |
| Chat / brief / compare / dossier | `chat_service.py`, `brief_service.py`, `compare_service.py`, `summary_dossier_service.py` |
| Prompts | `backend/app/prompts/` |
| Schema | `backend/supabase/schema.sql` |
| Fast-pipeline migration | `backend/supabase/migrations/20261225_fast_pipeline.sql` |
| Seed / demo PDFs / dossier backfill | `backend/scripts/` |
| Tests | `backend/tests/` |
| Image | `backend/Dockerfile` |

## Voice, ML, model

| Concern | Path |
|---|---|
| Voice engine | `voice_pipeline/backend/voice_pipeline/engine.py` |
| Voice router factory | `voice_pipeline/backend/voice_pipeline/router.py` |
| Disease/salt catalog | `voice_pipeline/backend/voice_pipeline/disease_salt_lookup.py` |
| Organ mapping | `voice_pipeline/backend/voice_pipeline/organ_mapping.py` |
| Voice React bar | `voice_pipeline/frontend/VoiceCommandBar.jsx` |
| Voice tests | `voice_pipeline/tests/` |
| ML workspace | `ml/README.md`, `ml/scripts/`, `ml/eval/`, `ml/prepared/` |
| Qwen model | `model/README.md`, `model/inference/predict.py`, `model/adapters/` |

## Suggested first source files after this guide

1. `frontend/src/App.jsx`
2. `frontend/src/lib/nav.js`
3. One patient page and `PatientDetailPage.jsx`
4. `backend/app/main.py`
5. `backend/app/services/pdf_pipeline.py`
6. `backend/app/core/access.py`
7. `backend/supabase/schema.sql`
8. `voice_pipeline/README.md`, `ml/README.md`, `model/README.md`

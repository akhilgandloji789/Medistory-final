# Watch connection: Android Health Connect integration (scaffold)

Status: local review scaffold only. Nothing here is committed, pushed, deployed, or migrated.
Based on `akhilgandloji789/medistory-ui-studio` main `ef088d6aa39f1811f406e42fa383bd42220bd6bf`.

Scope decision (latest request): **Android only, through Google Health Connect.**

## Files

| File | Purpose |
|---|---|
| `healthTypes.js` | JSDoc models for heart rate, steps, sleep, SpO2 and blood pressure, all scoped by `patient_id`; validation and display formatting. |
| `healthApiClient.js` | Web API client for stored readings, built on the existing `frontend/src/lib/api.js` helper (same base URL and Bearer token rules). Also holds the batch upload contract for reference. |
| `VitalsPanel.jsx` | React panel that shows stored readings as a timeline, with connection state, last sync, and the browser limitation notice. **Not mounted into any page.** |
| `android/AndroidManifest.snippet.xml` | Health Connect permissions to merge into a companion app manifest. |
| `android/HealthConnectReader.kt` | Reads the five record types from Health Connect using Changes tokens, with a time-range fallback. |
| `android/MedistoryHealthUploadClient.kt` | Sends batches to the Render `medistory-api` backend. |
| `android/HealthConnectSyncWorker.kt` | One sync pass: read, upload, then save tokens only after success. |
| `android/HealthConnectSyncScheduler.kt` | WorkManager scheduler that polls every 5 to 10 minutes. |
| `android/SyncStateStore.kt` | Stores the connection id, Changes tokens and poll interval on the phone. |
| `proposed_wearables_schema.sql` | Proposed Supabase tables. **Not applied.** |

The React frontend is `frontend/` (React 18 + Vite, JavaScript/JSX, Tailwind). The root `src/` only holds anatomy images. The backend is the FastAPI app in `backend/`, deployed on Render as `medistory-api`.

## Can the web app do this?

**No, not for collection.** Health Connect is an on-device Android API (`androidx.health.connect.client`). A browser, including the React app on Firebase Hosting (`https://medistory-1.web.app`) or Chrome on Android, has no API to read it. There is no web SDK for Health Connect.

The web app **can** display and query readings after they have been synced and stored. That is what `VitalsPanel.jsx` does.

A **native Android companion app is required** to read Health Connect. It is not in this repo yet; the Kotlin files are a scaffold for it.

## What the Android app reads

| Metric | Health Connect record | Permission | Stored as |
|---|---|---|---|
| Heart rate | `HeartRateRecord` (series) | `READ_HEART_RATE` | one row per bpm sample, `bpm` |
| Steps | `StepsRecord` (interval) | `READ_STEPS` | count per interval, `count` |
| Sleep | `SleepSessionRecord` (interval) | `READ_SLEEP` | minutes between start and end, `min` |
| SpO2 | `OxygenSaturationRecord` | `READ_OXYGEN_SATURATION` | percentage, `%` |
| Blood pressure | `BloodPressureRecord` | `READ_BLOOD_PRESSURE` | `value` = systolic, `secondary_value` = diastolic, `mmHg` |

Background reads also need `android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND`. If the patient does not grant it, sync still works while the app is open.

By default an app can read Health Connect data only back to 30 days before permission was first granted, unless it holds the history permission. The scaffold does not request history.

Data reaches Health Connect only if the watch or its vendor app writes it there. Watches whose apps do not write to Health Connect will not show up.

## Polling every 5 to 10 minutes

- Target: check for new Health Connect data every 5 to 10 minutes (default 7).
- **WorkManager periodic work cannot do this.** `PeriodicWorkRequest` has a minimum repeat interval of 15 minutes (`MIN_PERIODIC_INTERVAL_MILLIS`).
- Design used: a chain of one-time `OneTimeWorkRequest`s. Each `HealthConnectSyncWorker` run enqueues the next run with an initial delay of 5 to 10 minutes. A sync also runs when the app opens.
- A 15 minute periodic job is kept only as a watchdog, to restart the chain if the process was killed before it scheduled the next run.
- Each run reads incrementally with Health Connect **Changes tokens** (one per metric). If a token expired (unused tokens expire within 30 days), it re-reads the last 7 days; duplicates are ignored by the backend upsert.
- Tokens are saved only after the upload succeeds, so a failed upload is retried without losing changes.

Honest limits:
- WorkManager is best-effort. Doze, App Standby and OEM battery savers can delay runs past 10 minutes, especially overnight.
- The end-to-end delay also depends on when the watch app writes into Health Connect.
- So this is near-live, typically minutes, not a second-by-second stream.

## Architecture

```
Watch / vendor app
      | writes
      v
Health Connect on the Android phone
      | native companion app reads (Health Connect SDK), every 5-10 min via WorkManager chain
      v
POST https://medistory-api.onrender.com/wearables/samples/batch   (Render FastAPI, proposed)
      | patient_id resolved from signed-in patients.profile_id
      v
Supabase: wearable_connections, wearable_samples (RLS on, patient_id scoped)
      |
      +--> React web app: VitalsPanel timeline (GET /patients/{patient_id}/wearables/...)
      +--> Voice assistant: later, a patient-scoped lookup in the existing FastAPI voice path
```

### Proposed backend endpoints (not implemented)

Backend routes are mounted at the root (for example `/patients/{patient_id}/timeline`). The web helper prefixes `/api` only as its local fallback base. The existing `GET /health` is the service liveness check, so these use `/wearables`.

- `POST /wearables/connections`: patient records consent for Health Connect. Patient role only.
- `POST /wearables/samples/batch`: up to 500 samples. Patient role only. `patient_id` comes from the token, never the body. Upsert on `(patient_id, source, source_record_id, metric)`. Applies `deleted_source_record_ids`.
- `GET /me/wearables/connections`: the signed-in patient's connections.
- `GET /patients/{patient_id}/wearables/summary`: latest values, steps today, last sleep, connections, last sync.
- `GET /patients/{patient_id}/wearables/samples?metric=&from=&to=&limit=`: timeline rows.
- `POST /wearables/connections/{id}/revoke`: stop syncing, optionally delete that source's samples.

Every patient read goes through the existing `verify_patient_access`: a patient sees only their own record, a doctor needs active `doctor_patient_access`, admins are denied. The backend uses the Supabase service role, which bypasses RLS, so this check is mandatory.

### Storage

See `proposed_wearables_schema.sql` (not applied). Wearable rows stay out of `medical_facts`, which holds document-extracted facts with `source_page` and `source_text`. They are not sent through the Qwen or Gemini document extraction path.

## Privacy

- Explicit consent per connection and metric; revoke stops syncing and can delete stored samples.
- Every row and query is scoped by `patient_id`. Doctors see data only through active access grants.
- HTTPS in transit; Supabase encrypts at rest. Do not log reading values. The Android app never holds the Supabase service role key.
- Record connect, sync, view and revoke events in `audit_logs`.
- For users in India, treat this as personal data under the Digital Personal Data Protection Act: consent, stated purpose, deletion on withdrawal.
- Show readings as device data for clinician review. Medistory assists doctors and does not diagnose. Never derive a dose or diagnosis from a wearable reading, and never invent a reading: missing values show "No reading".

## Review notes

- `VitalsPanel.jsx` is not mounted. Tailwind's `content` is `./src/**` inside `frontend/`, so add `../watch-connection/**/*.jsx` there before relying on its utility classes.
- The Kotlin files are not part of a Gradle project and were not compiled (no Kotlin toolchain on the review machine).
- Until the `/wearables` endpoints exist, the panel shows "Device readings are not available yet" on a 404.

# Voice Pipeline

Reusable Spotlight voice assistant for any FastAPI + React/Vite app. Drop this folder into a project, mount the FastAPI router, and render `<VoiceCommandBar />`.

## Female TTS priority

1. ElevenLabs **Rachel** (`ELEVENLABS_VOICE_ID=21m00Tcm4TlvDq8ikWAM`, `eleven_flash_v2_5`) when `ELEVENLABS_API_KEY` is set
2. `edge-tts` Indian neural female voices: `en-IN-NeerjaNeural`, `hi-IN-SwaraNeural`, `te-IN-ShrutiNeural`
3. `gTTS`
4. Browser `speechSynthesis`, preferring female voices (`Neerja`, `Heera`, `Swara`, `Shruti`, `Kalpana`, `Zira`, `Samantha`, Google female) and deprioritizing male names (`David`, `Ravi`, `Mark`, `Prabhat`, `Madhur`, `Mohan`)

## Environment

```bash
ELEVENLABS_API_KEY=
ELEVENLABS_VOICE_ID=21m00Tcm4TlvDq8ikWAM
```

Install backend extras:

```bash
pip install -r voice_pipeline/backend/requirements.txt
```

## FastAPI mount (3 lines)

```python
from voice_pipeline.host import configure_host
from voice_pipeline.router import create_voice_router
app.include_router(create_voice_router(get_current_user=get_current_user, verify_patient_access=verify_patient_access), prefix="/api/voice")
```

Call `configure_host(get_supabase_admin=..., generate_structured_json=...)` once at startup so search/brief can read stored records. TTS works without a database.

## React / Vite

Copy `voice_pipeline/frontend/` into the app, or alias it:

```js
resolve: { alias: { '@voice-pipeline': path.resolve(__dirname, '../voice_pipeline/frontend') } }
```

```jsx
import { VoiceCommandBar } from '@voice-pipeline/VoiceCommandBar.jsx'

<VoiceCommandBar patientId={patientId} apiRequest={apiRequest} apiAudioRequest={apiAudioRequest} />
```

The bar includes Search + Ask, Hold to Talk (`en-IN` / `hi-IN` / `te-IN`), language toggle, 20-second brief, demo chips, and Play / Pause / Replay / Stop.

Low-latency playback:

- Instant barge-in aborts in-flight query/TTS fetches, stops the active audio element, clears the sentence queue, and cancels `speechSynthesis`.
- `POST /api/voice/query/stream` emits SSE `sentence` events, then a `done` event with verified citations. The client plays sentence 1 immediately and prefetches later sentences.
- Chart-open snapshots stay pinned by `(patientId, dataVersion)` and are reused for search, ask, and organ focus until a new report is processed.

## Tests

```bash
pytest voice_pipeline/tests/
```

## Medistory

This repo keeps thin adapters so existing commands still work:

```bash
pytest backend/tests/test_voice_assistant.py
cd frontend && npm run build
```

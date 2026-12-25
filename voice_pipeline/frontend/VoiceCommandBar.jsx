import { useEffect, useMemo, useRef, useState } from 'react'
import { Mic, Pause, Play, RotateCcw, Search, Square } from 'lucide-react'
import { localSearchSnapshot } from './localVoiceSearch.js'
import { useVoicePipeline } from './useVoicePipeline.js'

const MIC_PERMISSION_DENIED_MESSAGE = 'Mic permission denied. Allow access or type.'

async function ensureMicrophoneAccess() {
  if (typeof navigator === 'undefined') return { ok: false, reason: 'unavailable' }
  try {
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query({ name: 'microphone' })
      if (status.state === 'denied') return { ok: false, reason: 'denied' }
    }
  } catch {
    // Some browsers reject microphone permission queries.
  }
  if (!navigator.mediaDevices?.getUserMedia) return { ok: true }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    stream.getTracks().forEach((track) => track.stop())
    return { ok: true }
  } catch (err) {
    const name = err?.name || ''
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
      return { ok: false, reason: 'denied' }
    }
    return { ok: false, reason: 'unavailable' }
  }
}

function isStoredPatientId(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || '').trim())
}

const noopFocus = {
  setSearchResult: () => {},
  setOrganHotspots: () => {},
  snapshot: null,
  focusFacts: () => {},
}

async function defaultApiRequest(path, { method = 'GET', body, signal } = {}) {
  const response = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  })
  if (!response.ok) throw new Error(`Request failed (${response.status})`)
  return response.json()
}

async function defaultApiAudioRequest(path, body, { signal } = {}) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  const contentType = response.headers.get('content-type') || ''
  if (!response.ok) return { kind: 'unavailable' }
  if (contentType.includes('audio')) {
    return { kind: 'audio', blob: await response.blob(), provider: response.headers.get('X-TTS-Provider') }
  }
  return { kind: 'json', payload: await response.json() }
}

async function defaultApiStreamRequest(path, body, { signal, onEvent } = {}) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!response.ok || !response.body) throw new Error(`Stream failed (${response.status})`)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const chunks = buffer.split('\n\n')
    buffer = chunks.pop() || ''
    for (const chunk of chunks) {
      let event = 'message'
      let data = ''
      chunk.split('\n').forEach((line) => {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        if (line.startsWith('data:')) data += line.slice(5).trim()
      })
      if (data) onEvent?.(event, JSON.parse(data))
    }
  }
}

const LANGUAGES = [
  { id: 'en-IN', label: 'EN' },
  { id: 'hi-IN', label: 'हिंदी' },
  { id: 'te-IN', label: 'తెలుగు' },
]

const DEMO_CHIPS = [
  { id: 'thyroid', label: 'thyroid' },
  { id: 'diabetes', label: 'diabetes' },
  { id: 'blood pressure', label: 'blood pressure' },
]

export function VoiceCommandBar({
  patientId,
  fixtureSearch = null,
  fixtureBrief = null,
  onAction = null,
  apiRequest = defaultApiRequest,
  apiAudioRequest = defaultApiAudioRequest,
  apiStreamRequest = defaultApiStreamRequest,
  useFocus = null,
}) {
  const [query, setQuery] = useState('')
  const [language, setLanguage] = useState('en-IN')
  const [listening, setListening] = useState(false)
  const [searchResult, setLocalSearch] = useState(null)
  const recognitionRef = useRef(null)
  const focus = useFocus ? useFocus() : noopFocus
  const pipeline = useVoicePipeline({
    patientId,
    language,
    dataVersion: focus.getPinnedSnapshot?.(patientId)?.data_version || focus.snapshot?.data_version || null,
    apiRequest,
    apiAudioRequest,
    apiStreamRequest,
  })
  const { answer, busy, playback, bargeIn, lastSpokenRef, audioRef } = pipeline

  const SpeechRecognition = useMemo(
    () => (typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null),
    []
  )

  const stopPlayback = () => {
    bargeIn()
  }

  const playText = async (text) => {
    if (!text) return
    lastSpokenRef.current = text
    await pipeline.speak(text)
  }

  const applySearch = (payload) => {
    setLocalSearch(payload)
    focus.setSearchResult(payload)
    if (payload?.all_organ_hotspots) focus.setOrganHotspots(payload.all_organ_hotspots)
    const factIds = [
      ...(payload?.documented_condition || []).map((item) => item.fact_id),
      ...(payload?.matching_tablets || []).map((item) => item.fact_id),
    ]
    const organ = payload?.matched_condition?.organ || null
    focus.focusFacts(factIds, organ)
  }

  const runSearch = async (text) => {
    const q = (text || query).trim()
    if (!q) return
    try {
      const pinned = focus.getPinnedSnapshot?.(patientId) || focus.snapshot
      if (fixtureSearch) {
        const payload = fixtureSearch(q)
        applySearch(payload)
        pipeline.setAnswer(payload.answer_text || '')
        return payload
      }
      if (pinned) {
        const localPayload = localSearchSnapshot(pinned, q)
        applySearch(localPayload)
        pipeline.setAnswer(localPayload.answer_text || '')
        return localPayload
      }
      const payload = await apiRequest(`/api/voice/search/${patientId}?q=${encodeURIComponent(q)}`)
      applySearch(payload)
      pipeline.setAnswer(payload.answer_text || '')
      return payload
    } catch (err) {
      if (err?.name === 'AbortError') return null
      pipeline.setAnswer(err.message || 'Search unavailable')
      return null
    }
  }

  const runAsk = async (text) => {
    const q = (text || query).trim()
    if (!q) return
    const controller = bargeIn()
    try {
      await runSearch(q)
      if (isStoredPatientId(patientId)) {
        const payload = await pipeline.askStream(q, {
          signal: controller.signal,
          onDone: (done) => {
            if (done?.search) applySearch(done.search)
            if (done?.organ_hotspots) focus.setOrganHotspots(done.organ_hotspots)
            if (done?.action && onAction) onAction(done)
            if (done?.target_language) setLanguage(done.target_language)
          },
        })
        return payload
      }
      if (fixtureSearch) {
        const payload = fixtureSearch(q)
        pipeline.setAnswer(payload.answer_text || '')
        await pipeline.speakSentences(payload.answer_text || '', { signal: controller.signal })
        return payload
      }
    } catch (err) {
      if (err?.name === 'AbortError') return
      pipeline.setAnswer(err.message || 'Ask unavailable')
    }
  }

  const runBrief = async () => {
    const controller = bargeIn()
    try {
      const payload = fixtureBrief
        ? fixtureBrief
        : await apiRequest(`/api/voice/brief/${patientId}?language=${language}`, { signal: controller.signal })
      const spoken = payload.spoken_handoff || payload.answer_text || ''
      pipeline.setAnswer(spoken)
      if (payload.organ_hotspots) focus.setOrganHotspots(payload.organ_hotspots)
      await pipeline.speakSentences(spoken, { signal: controller.signal })
    } catch (err) {
      if (err?.name === 'AbortError') return
      pipeline.setAnswer(err.message || 'Brief unavailable')
    }
  }

  const startHold = async () => {
    bargeIn()
    if (!SpeechRecognition) {
      pipeline.setAnswer('Speech recognition is not available in this browser.')
      return
    }
    const mic = await ensureMicrophoneAccess()
    if (!mic.ok) {
      pipeline.setAnswer(
        mic.reason === 'denied'
          ? MIC_PERMISSION_DENIED_MESSAGE
          : 'Microphone is unavailable here. Type your query or retry.'
      )
      return
    }
    const recognition = new SpeechRecognition()
    recognition.lang = language
    recognition.interimResults = false
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || ''
      setQuery(transcript)
      runAsk(transcript)
    }
    recognition.onerror = (event) => {
      if (event.error === 'not-allowed') {
        pipeline.setAnswer(MIC_PERMISSION_DENIED_MESSAGE)
      }
      setListening(false)
    }
    recognition.onend = () => setListening(false)
    recognitionRef.current = recognition
    setListening(true)
    recognition.start()
  }

  const stopHold = () => {
    recognitionRef.current?.stop()
    setListening(false)
  }

  useEffect(() => () => stopPlayback(), [])

  return (
    <section
      className="no-print rounded-[6px] bg-parchment-elevated p-4 hairline"
      data-testid="voice-command-bar"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-cobalt">Spotlight command</p>
          <h2 className="font-display text-2xl text-ink">Search and ask this record</h2>
        </div>
        <div className="flex rounded-[4px] bg-parchment p-1 hairline" role="group" aria-label="Language">
          {LANGUAGES.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setLanguage(item.id)}
              className={`min-h-[36px] rounded-[3px] px-3 text-xs font-semibold ${
                language === item.id ? 'bg-cobalt text-parchment' : 'text-ink'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <form
        className="mt-3 flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault()
          bargeIn()
          runSearch(query)
        }}
      >
        <label className="sr-only" htmlFor="voice-command-input">
          Search or ask
        </label>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-cobalt" />
          <input
            id="voice-command-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search a disease, salt, lab, or year — or ask the record"
            className="input-ios min-h-[48px] w-full pl-9"
          />
        </div>
        <button type="submit" className="btn-ios-secondary min-h-[48px]" disabled={busy}>
          Search
        </button>
        <button
          type="button"
          className="btn-ios-primary min-h-[48px]"
          disabled={busy}
          onClick={() => {
            bargeIn()
            runAsk(query)
          }}
        >
          Ask
        </button>
        <button
          type="button"
          className={`btn-ios-secondary min-h-[48px] ${listening ? 'bg-cobalt text-parchment' : ''}`}
          onMouseDown={startHold}
          onMouseUp={stopHold}
          onMouseLeave={stopHold}
          onTouchStart={(e) => {
            e.preventDefault()
            startHold()
          }}
          onTouchEnd={stopHold}
          aria-pressed={listening}
        >
          <Mic className="h-4 w-4" />
          Hold to Talk
        </button>
      </form>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            bargeIn()
            runBrief()
          }}
          className="btn-ios-primary min-h-[40px] text-xs"
          disabled={busy}
        >
          20-Sec Clinical Brief
        </button>
        {DEMO_CHIPS.map((chip) => (
          <button
            key={chip.id}
            type="button"
            className="btn-ios-soft min-h-[40px]"
            onClick={() => {
              bargeIn()
              setQuery(chip.label)
              runSearch(chip.label)
            }}
          >
            {chip.label}
          </button>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-ios-secondary min-h-[40px] text-xs"
          onClick={async () => {
            if (playback === 'paused') {
              const resumed = await pipeline.resumePlayback()
              if (resumed) return
            }
            playText(answer || lastSpokenRef.current)
          }}
        >
          <Play className="h-4 w-4" />
          Play
        </button>
        <button
          type="button"
          className="btn-ios-secondary min-h-[40px] text-xs"
          onClick={() => pipeline.pausePlayback()}
        >
          <Pause className="h-4 w-4" />
          Pause
        </button>
        <button type="button" className="btn-ios-secondary min-h-[40px] text-xs" onClick={() => playText(lastSpokenRef.current || answer)}>
          <RotateCcw className="h-4 w-4" />
          Replay
        </button>
        <button type="button" className="btn-ios-secondary min-h-[40px] text-xs" onClick={stopPlayback}>
          <Square className="h-4 w-4" />
          Stop
        </button>
        <span className="self-center text-[11px] text-muted-slate">Playback {playback}</span>
      </div>

      {answer && (
        <p className="mt-3 rounded-[4px] bg-parchment px-3 py-2 text-sm text-ink hairline" data-testid="voice-answer">
          {answer}
        </p>
      )}

      {searchResult && (
        <div className="mt-3 grid gap-3 md:grid-cols-2" data-testid="voice-search-results">
          <div className="rounded-[4px] bg-parchment p-3 hairline">
            <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-cobalt">Documented Condition</h3>
            {(searchResult.documented_condition || []).length === 0 ? (
              <p className="mt-2 text-xs text-muted-slate">No written diagnosis on file for this query.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {searchResult.documented_condition.map((item) => (
                  <li key={item.fact_id || item.name}>
                    <button
                      type="button"
                      className="text-left font-semibold text-ink"
                      onClick={() => focus.focusFacts([item.fact_id], searchResult.matched_condition?.organ)}
                    >
                      {item.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-[4px] bg-parchment p-3 hairline">
            <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-review">Medication-Indicated Context</h3>
            {(searchResult.matching_tablets || []).length === 0 &&
            (searchResult.medication_indicated_context || []).length === 0 ? (
              <p className="mt-2 text-xs text-muted-slate">No matching tablets in this patient history.</p>
            ) : (
              <ul className="mt-2 space-y-2 text-sm">
                {(searchResult.medication_indicated_context || []).map((item) => (
                  <li key={`ind-${item.fact_id || item.name}`}>
                    <button
                      type="button"
                      className="text-left"
                      onClick={() => focus.focusFacts([item.fact_id], searchResult.matched_condition?.organ)}
                    >
                      <span className="font-semibold">{item.name}</span> {item.dosage || ''}
                      <span className="mt-0.5 block text-[11px] text-review">no written diagnosis on file</span>
                    </button>
                  </li>
                ))}
                {(searchResult.matching_tablets || [])
                  .filter(
                    (tablet) =>
                      !(searchResult.medication_indicated_context || []).some((item) => item.fact_id === tablet.fact_id)
                  )
                  .map((item) => (
                    <li key={`tab-${item.fact_id || item.id || item.name}`}>
                      <button
                        type="button"
                        className="text-left"
                        onClick={() =>
                          focus.focusFacts([item.fact_id || item.id], searchResult.matched_condition?.organ)
                        }
                      >
                        <span className="font-semibold">{item.name}</span> {item.dosage || ''}
                        <span className="mt-0.5 block text-[11px] text-muted-slate">
                          Matching tablet from this patient history
                        </span>
                      </button>
                    </li>
                  ))}
              </ul>
            )}
          </div>
          {(searchResult.same_salt_duplicates || []).length > 0 && (
            <div className="md:col-span-2 rounded-[4px] border border-alert-red/40 bg-alert-red/5 p-3">
              <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-alert-red">Same-Salt Duplicate Brands</h3>
              <ul className="mt-2 space-y-1 text-xs">
                {searchResult.same_salt_duplicates.map((item, idx) => (
                  <li key={item.discrepancy_id || idx}>{item.statement}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

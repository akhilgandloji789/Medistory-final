import { useCallback, useEffect, useRef, useState } from 'react'
import { Pause, Play, Square } from 'lucide-react'
import { apiAudioRequest } from '../../lib/api'
import { speakWithBrowserFemaleVoice } from '../../lib/voicePlayback'

const DURATION_MS = 20000

function clipWords(text, maxWords) {
  const words = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  if (words.length <= maxWords) return words.join(' ')
  return `${words.slice(0, maxWords).join(' ')}.`
}

export function buildTwentySecondScript(brief) {
  if (!brief) return ''
  const diagnoses = (brief.diagnoses || []).map((item) => item.name).filter(Boolean).slice(0, 4)
  const meds = (brief.latest_documented_medications || [])
    .map((item) => [item.name, item.dosage].filter(Boolean).join(' '))
    .filter(Boolean)
    .slice(0, 4)
  const allergies = (brief.allergies_and_uncertainties || []).map((item) => item.name).filter(Boolean).slice(0, 3)
  const conflicts = brief.record_conflicts?.length || 0
  const missing = brief.missing_information?.length || 0

  const sentences = [
    clipWords(brief.overview || 'No overview is documented in the uploaded records.', 42),
    diagnoses.length ? `Documented conditions: ${diagnoses.join(', ')}.` : 'No conditions are documented.',
    meds.length ? `Latest medicines: ${meds.join(', ')}.` : 'No medicines are documented.',
    allergies.length ? `Allergies and uncertainties: ${allergies.join(', ')}.` : 'No allergies are documented.',
    `${conflicts} record conflict${conflicts === 1 ? '' : 's'} and ${missing} missing item${missing === 1 ? '' : 's'} need clinician review.`,
  ]
  return sentences.join(' ')
}

export function TwentySecondBrief({ brief }) {
  const [status, setStatus] = useState('idle') // idle | playing | paused
  const [elapsedMs, setElapsedMs] = useState(0)
  const statusRef = useRef('idle')
  const startedAtRef = useRef(0)
  const elapsedBeforePauseRef = useRef(0)
  const rafRef = useRef(0)
  const timeoutRef = useRef(0)
  const intervalRef = useRef(0)
  const utteranceRef = useRef(null)
  const abortRef = useRef(null)
  const audioRef = useRef(null)
  const audioUrlRef = useRef(null)
  const playbackGenRef = useRef(0)

  const setStatusSafe = (next) => {
    statusRef.current = next
    setStatus(next)
  }

  const clearTimers = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    if (timeoutRef.current) window.clearTimeout(timeoutRef.current)
    if (intervalRef.current) window.clearInterval(intervalRef.current)
    rafRef.current = 0
    timeoutRef.current = 0
    intervalRef.current = 0
  }

  const haltMedia = () => {
    playbackGenRef.current += 1
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel()
    }
    utteranceRef.current = null
    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
    }
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.removeAttribute('src')
      audioRef.current.load()
      audioRef.current = null
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current)
      audioUrlRef.current = null
    }
  }

  const stop = useCallback(() => {
    clearTimers()
    haltMedia()
    elapsedBeforePauseRef.current = 0
    startedAtRef.current = 0
    setElapsedMs(0)
    setStatusSafe('idle')
  }, [])

  const tick = () => {
    if (statusRef.current !== 'playing') return
    const next = elapsedBeforePauseRef.current + (performance.now() - startedAtRef.current)
    if (next >= DURATION_MS) {
      stop()
      return
    }
    setElapsedMs(next)
    rafRef.current = requestAnimationFrame(tick)
  }

  const speak = async (script, generation, signal) => {
    if (!script) return
    try {
      const result = await apiAudioRequest(
        '/api/voice/tts',
        { text: script, language: 'en-IN' },
        { signal }
      )
      if (generation !== playbackGenRef.current || statusRef.current === 'idle') return
      if (result.kind === 'audio' && result.blob) {
        const url = URL.createObjectURL(result.blob)
        const audio = new Audio(url)
        audioRef.current = audio
        audioUrlRef.current = url
        audio.onended = () => {
          if (audioUrlRef.current === url) {
            URL.revokeObjectURL(url)
            audioUrlRef.current = null
          }
          if (generation === playbackGenRef.current && statusRef.current === 'playing') stop()
        }
        if (statusRef.current === 'playing') {
          await audio.play()
        }
        if (generation !== playbackGenRef.current || statusRef.current === 'idle') {
          audio.pause()
        }
        return
      }
    } catch (err) {
      if (err?.name === 'AbortError' || generation !== playbackGenRef.current) return
      // Browser female voice fallback.
    }
    if (generation !== playbackGenRef.current || statusRef.current !== 'playing') return
    await speakWithBrowserFemaleVoice(script, 'en-IN')
    if (generation === playbackGenRef.current && statusRef.current === 'playing') stop()
  }

  const play = () => {
    const script = buildTwentySecondScript(brief)
    haltMedia()
    abortRef.current = new AbortController()
    const generation = playbackGenRef.current
    elapsedBeforePauseRef.current = 0
    startedAtRef.current = performance.now()
    setElapsedMs(0)
    setStatusSafe('playing')
    speak(script, generation, abortRef.current.signal)
    rafRef.current = requestAnimationFrame(tick)
    timeoutRef.current = window.setTimeout(() => stop(), DURATION_MS)
    intervalRef.current = window.setInterval(() => {
      if (statusRef.current === 'playing' && window.speechSynthesis?.paused) {
        window.speechSynthesis.resume()
      }
    }, 4000)
  }

  const pause = () => {
    if (statusRef.current !== 'playing') return
    elapsedBeforePauseRef.current += performance.now() - startedAtRef.current
    clearTimers()
    window.speechSynthesis?.pause()
    audioRef.current?.pause()
    setElapsedMs(elapsedBeforePauseRef.current)
    setStatusSafe('paused')
  }

  const resume = () => {
    if (statusRef.current !== 'paused') return
    startedAtRef.current = performance.now()
    setStatusSafe('playing')
    window.speechSynthesis?.resume()
    audioRef.current?.play().catch(() => {})
    rafRef.current = requestAnimationFrame(tick)
    const remaining = Math.max(0, DURATION_MS - elapsedBeforePauseRef.current)
    timeoutRef.current = window.setTimeout(() => stop(), remaining)
  }

  useEffect(() => () => stop(), [stop])

  const remainingSec = Math.max(0, Math.ceil((DURATION_MS - elapsedMs) / 1000))
  const progress = Math.min(100, (elapsedMs / DURATION_MS) * 100)
  const active = status === 'playing' || status === 'paused'

  return (
    <section
      className="no-print daylight-card p-4 sm:p-5"
      data-testid="twenty-second-brief"
      data-state={status}
      aria-live="polite"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl text-ink">20-second brief</h2>
          <p className="mt-1 text-sm text-muted-slate">
            A spoken summary of the cited record. Stop ends speech, timers, and playback immediately.
          </p>
        </div>
        <p className="tabular-clinical text-sm text-ink">
          {active ? `${remainingSec}s left` : '20s'}
        </p>
      </div>

      <div className="mt-4 h-1.5 overflow-hidden rounded-[3px] bg-parchment-recessed" aria-hidden="true">
        <div
          className="h-full origin-left bg-cobalt"
          style={{ transform: `scaleX(${progress / 100})`, transition: 'transform 120ms linear' }}
        />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {status === 'idle' && (
          <button type="button" onClick={play} className="btn-ios-primary min-h-[44px] min-w-[44px]">
            <Play className="h-4 w-4" />
            Play 20-second brief
          </button>
        )}
        {status === 'playing' && (
          <button type="button" onClick={pause} className="btn-ios-secondary min-h-[44px] min-w-[44px]">
            <Pause className="h-4 w-4" />
            Pause
          </button>
        )}
        {status === 'paused' && (
          <button type="button" onClick={resume} className="btn-ios-primary min-h-[44px] min-w-[44px]">
            <Play className="h-4 w-4" />
            Resume
          </button>
        )}
        {active && (
          <button
            type="button"
            onClick={stop}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-[4px] bg-alert-red px-4 text-sm font-semibold text-parchment"
            aria-label="Stop 20-second brief"
          >
            <Square className="h-4 w-4" />
            Stop
          </button>
        )}
      </div>
    </section>
  )
}

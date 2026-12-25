import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Mic } from 'lucide-react'
import { useAuth } from './AuthContext'
import { useClinicalFocus } from './ClinicalFocusContext'
import { VoiceCommandModal } from '../components/voice/VoiceCommandModal'
import { apiAudioRequest, apiRequest, apiStreamRequest } from '../lib/api'
import { localSearchSnapshot } from '../lib/localVoiceSearch'
import { ensureMicrophoneAccess, MIC_PERMISSION_DENIED_MESSAGE } from '../lib/micPermission'
import { useVoicePipeline } from '@voice-pipeline/useVoicePipeline.js'
import {
  formatCitedPipelineReply,
  isStoredPatientId,
  NO_PATIENT_OPEN_MESSAGE,
  parseVoiceIntent,
  pickPreferredFemaleVoice,
  pipelineMatchesFromSearch,
  resolveVoicePatientId,
} from '../lib/voiceCommands'

const VoiceAgentContext = createContext(null)

function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null
  return window.SpeechRecognition || window.webkitSpeechRecognition || null
}

function getSpeechSynthesis() {
  if (typeof window === 'undefined') return null
  return window.speechSynthesis || null
}

function prefersReducedMotionNow() {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function highlightElementBriefly(el) {
  if (!el) return
  el.classList.remove('voice-search-hit')
  void el.offsetWidth
  el.classList.add('voice-search-hit')
  window.setTimeout(() => {
    el.classList.remove('voice-search-hit')
  }, 2600)
}

function tryOpenCameraOnCurrentPage() {
  if (typeof document === 'undefined') return false
  const candidates = Array.from(document.querySelectorAll('button'))
  const camBtn = candidates.find((b) => {
    const label = `${b.getAttribute('aria-label') || ''} ${b.textContent || ''}`.toLowerCase()
    return label.includes('camera capture') || label.includes('take photo')
  })
  if (camBtn) {
    camBtn.click()
    return true
  }
  return false
}

export function VoiceAgentProvider({ children }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { profile } = useAuth()
  const focus = useClinicalFocus()

  const [open, setOpen] = useState(false)
  const [language, setLanguage] = useState('en-IN')
  const [query, setQuery] = useState('')
  const [transcript, setTranscript] = useState('')
  const [status, setStatus] = useState('idle') // 'idle' | 'listening' | 'thinking' | 'result'
  const [speechError, setSpeechError] = useState('')
  const [replyText, setReplyText] = useState('')
  const [matches, setMatches] = useState([])
  const [ttsState, setTtsState] = useState('idle') // 'idle' | 'speaking' | 'paused'
  const [ttsVoiceName, setTtsVoiceName] = useState('')
  const [voices, setVoices] = useState([])
  const [selfPatientId, setSelfPatientId] = useState(null)

  const recognitionRef = useRef(null)
  const latestTranscriptRef = useRef('')
  const thinkingTimerRef = useRef(0)
  const holdActiveRef = useRef(false)
  const permissionWaitRef = useRef(false)
  const usedPipelinePlaybackRef = useRef(false)
  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), [])
  const ttsSupported = useMemo(() => Boolean(getSpeechSynthesis()), [])

  const patientId = resolveVoicePatientId({
    pathname: location.pathname,
    openPatientId: focus.openPatientId,
    selfPatientId,
  })

  const pipeline = useVoicePipeline({
    patientId: isStoredPatientId(patientId) ? patientId : null,
    language,
    dataVersion: focus.getPinnedSnapshot?.(patientId)?.data_version || focus.snapshot?.data_version || null,
    apiRequest,
    apiAudioRequest,
    apiStreamRequest,
  })
  const pipelineRef = useRef(pipeline)
  pipelineRef.current = pipeline

  useEffect(() => {
    const synth = getSpeechSynthesis()
    if (!synth) return undefined
    const loadVoices = () => {
      const list = synth.getVoices() || []
      setVoices(list)
    }
    loadVoices()
    synth.addEventListener?.('voiceschanged', loadVoices)
    return () => {
      synth.removeEventListener?.('voiceschanged', loadVoices)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    if (profile?.role !== 'patient') {
      setSelfPatientId(null)
      return undefined
    }
    apiRequest('/me/record')
      .then((record) => {
        if (!cancelled) setSelfPatientId(record?.patient?.id || null)
      })
      .catch(() => {
        if (!cancelled) setSelfPatientId(null)
      })
    return () => {
      cancelled = true
    }
  }, [profile?.role])

  const stopSpeech = useCallback(() => {
    pipelineRef.current.bargeIn()
    const synth = getSpeechSynthesis()
    if (synth) {
      try {
        synth.cancel()
      } catch {
        // ignore cancel error
      }
    }
    usedPipelinePlaybackRef.current = false
    setTtsState('idle')
  }, [])

  const speakText = useCallback(
    (text) => {
      const synth = getSpeechSynthesis()
      if (!synth || !text) return
      try {
        pipelineRef.current.bargeIn()
        synth.cancel()
        const utterance = new window.SpeechSynthesisUtterance(text)
        utterance.lang = language
        const chosen = pickPreferredFemaleVoice(voices.length ? voices : synth.getVoices(), language)
        if (chosen) {
          utterance.voice = chosen
          setTtsVoiceName(chosen.name)
        } else {
          setTtsVoiceName('')
        }
        utterance.rate = 0.98
        utterance.pitch = 1.03
        utterance.onstart = () => setTtsState('speaking')
        utterance.onpause = () => setTtsState('paused')
        utterance.onresume = () => setTtsState('speaking')
        utterance.onend = () => setTtsState('idle')
        utterance.onerror = () => setTtsState('idle')
        usedPipelinePlaybackRef.current = false
        setTtsState('speaking')
        synth.speak(utterance)
      } catch {
        setTtsState('idle')
      }
    },
    [language, voices]
  )

  const speakPipelineText = useCallback(
    async (text) => {
      const spoken = String(text || '').trim()
      if (!spoken) return
      usedPipelinePlaybackRef.current = true
      setTtsVoiceName('Pipeline TTS')
      setTtsState('speaking')
      try {
        await pipelineRef.current.speak(spoken)
      } finally {
        if (pipelineRef.current.playback !== 'paused') setTtsState('idle')
      }
    },
    []
  )

  const stopListeningOnly = useCallback(() => {
    holdActiveRef.current = false
    if (permissionWaitRef.current) return
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop()
      } catch {
        // ignore stop error
      }
    }
  }, [])

  const closeVoicePanel = useCallback(() => {
    stopListeningOnly()
    stopSpeech()
    window.clearTimeout(thinkingTimerRef.current)
    setOpen(false)
    setStatus('idle')
  }, [stopListeningOnly, stopSpeech])

  const openVoicePanel = useCallback(() => {
    setSpeechError('')
    setOpen(true)
  }, [])

  const toggleVoicePanel = useCallback(() => {
    if (open) closeVoicePanel()
    else openVoicePanel()
  }, [open, closeVoicePanel, openVoicePanel])

  const jumpToMatch = useCallback(
    (match) => {
      if (match?.factId) {
        focus.focusFacts([match.factId])
      }
      const el = match?.element
      if (!el) {
        setOpen(false)
        return
      }
      setOpen(false)
      window.setTimeout(() => {
        el.scrollIntoView({
          behavior: prefersReducedMotionNow() ? 'auto' : 'smooth',
          block: 'center',
        })
        highlightElementBriefly(el)
      }, 80)
    },
    [focus]
  )

  const finishClinicalReply = useCallback(
    async (spoken, nextMatches = []) => {
      setMatches(nextMatches)
      setReplyText(spoken)
      setStatus('result')
      await speakPipelineText(spoken)
    },
    [speakPipelineText]
  )

  const runClinicalQuery = useCallback(
    async (rawQuery) => {
      const clinicalQuery = String(rawQuery || '').trim()
      if (!patientId) {
        await finishClinicalReply(NO_PATIENT_OPEN_MESSAGE)
        return
      }

      if (!isStoredPatientId(patientId)) {
        const snapshot = focus.getPinnedSnapshot?.(patientId) || focus.snapshot
        if (!snapshot) {
          await finishClinicalReply(NO_PATIENT_OPEN_MESSAGE)
          return
        }
        const localPayload = localSearchSnapshot(snapshot, clinicalQuery)
        if (localPayload?.all_organ_hotspots) focus.setOrganHotspots(localPayload.all_organ_hotspots)
        const factIds = [
          ...(localPayload?.documented_condition || []).map((item) => item.fact_id),
          ...(localPayload?.matching_tablets || []).map((item) => item.fact_id),
        ]
        focus.focusFacts(factIds, localPayload?.matched_condition?.organ || null)
        const spoken = formatCitedPipelineReply(
          localPayload.answer_text,
          [],
          localPayload.matching_records || []
        )
        await finishClinicalReply(spoken, pipelineMatchesFromSearch(localPayload))
        return
      }

      const controller = pipelineRef.current.bargeIn()
      try {
        const searchPayload = await pipelineRef.current.search(clinicalQuery, { signal: controller.signal })
        if (searchPayload) {
          focus.setSearchResult(searchPayload)
          if (searchPayload.all_organ_hotspots) focus.setOrganHotspots(searchPayload.all_organ_hotspots)
          const factIds = [
            ...(searchPayload.documented_condition || []).map((item) => item.fact_id),
            ...(searchPayload.matching_tablets || []).map((item) => item.fact_id),
          ]
          focus.focusFacts(factIds, searchPayload.matched_condition?.organ || null)
          setMatches(pipelineMatchesFromSearch(searchPayload))
        }

        const donePayload = await pipelineRef.current.askStream(clinicalQuery, {
          signal: controller.signal,
          onDone: (done) => {
            if (done?.search) {
              focus.setSearchResult(done.search)
              setMatches(pipelineMatchesFromSearch(done.search))
            }
            if (done?.organ_hotspots) focus.setOrganHotspots(done.organ_hotspots)
            if (done?.target_language) setLanguage(done.target_language)
          },
        })

        const spoken = formatCitedPipelineReply(
          donePayload?.answer_text || searchPayload?.answer_text || pipelineRef.current.answer,
          donePayload?.citations || [],
          searchPayload?.matching_records || []
        )
        setReplyText(spoken)
        setStatus('result')
        usedPipelinePlaybackRef.current = true
        setTtsVoiceName('Pipeline TTS')
        setTtsState(pipelineRef.current.playback === 'playing' ? 'speaking' : 'idle')
      } catch (err) {
        if (err?.name === 'AbortError') return
        const message =
          err?.status === 401
            ? 'Sign in to search this patient record. No clinical facts, doses, or diagnoses are assumed.'
            : err?.message || 'The stored-record voice pipeline is unavailable right now.'
        setReplyText(message)
        setStatus('result')
        speakText(message)
      }
    },
    [finishClinicalReply, focus, patientId, speakText]
  )

  const runVoiceInput = useCallback(
    (rawText) => {
      const text = String(rawText || '').trim()
      if (!text) return
      window.clearTimeout(thinkingTimerRef.current)
      setQuery(text)
      setTranscript(text)
      setSpeechError('')
      setMatches([])
      setStatus('thinking')

      const intent = parseVoiceIntent(text, {
        role: profile?.role || null,
        pathname: location.pathname,
      })

      thinkingTimerRef.current = window.setTimeout(() => {
        if (intent.type === 'navigate') {
          setReplyText(intent.label)
          setStatus('result')
          speakText(intent.label)
          navigate(intent.to)
          window.setTimeout(() => setOpen(false), 620)
          return
        }

        if (intent.type === 'back') {
          setReplyText(intent.label)
          setStatus('result')
          speakText(intent.label)
          navigate(-1)
          window.setTimeout(() => setOpen(false), 550)
          return
        }

        if (intent.type === 'scroll') {
          const delta = Math.round(window.innerHeight * 0.65) * (intent.direction === 'down' ? 1 : -1)
          setReplyText(intent.label)
          setStatus('result')
          speakText(intent.label)
          window.scrollBy({
            top: delta,
            behavior: prefersReducedMotionNow() ? 'auto' : 'smooth',
          })
          return
        }

        if (intent.type === 'camera') {
          const openedNow = tryOpenCameraOnCurrentPage()
          if (openedNow) {
            setReplyText('Opening file upload.')
            setStatus('result')
            speakText('Opening file upload.')
            setOpen(false)
            return
          }
          setReplyText(intent.label)
          setStatus('result')
          speakText(intent.label)
          navigate(intent.fallbackRoute)
          if (intent.fallbackRoute !== '/signin') {
            window.setTimeout(() => {
              setOpen(false)
              tryOpenCameraOnCurrentPage()
            }, 650)
          } else {
            window.setTimeout(() => setOpen(false), 750)
          }
          return
        }

        if (intent.type === 'anatomy') {
          const onPage = document.querySelector('[data-testid="anatomy-explorer"]')
          setReplyText(intent.label)
          setStatus('result')
          speakText(intent.label)
          if (onPage) {
            setOpen(false)
            window.setTimeout(() => {
              onPage.scrollIntoView({
                behavior: prefersReducedMotionNow() ? 'auto' : 'smooth',
                block: 'center',
              })
              highlightElementBriefly(onPage)
            }, 90)
          } else {
            navigate(intent.to)
            window.setTimeout(() => {
              setOpen(false)
              const target = document.querySelector('[data-testid="anatomy-explorer"]')
              if (target) {
                target.scrollIntoView({
                  behavior: prefersReducedMotionNow() ? 'auto' : 'smooth',
                  block: 'center',
                })
                highlightElementBriefly(target)
              }
            }, 650)
          }
          return
        }

        runClinicalQuery(intent.query)
      }, 180)
    },
    [location.pathname, navigate, profile?.role, runClinicalQuery, speakText]
  )

  const startRecognition = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) {
      setSpeechError(
        'Browser speech recognition is unavailable here. Please type your command or tap a demo chip.'
      )
      setStatus('idle')
      return
    }

    try {
      const recognition = new Ctor()
      recognition.lang = language
      recognition.interimResults = true
      recognition.continuous = false
      recognition.maxAlternatives = 1

      recognition.onresult = (event) => {
        let combined = ''
        for (let i = 0; i < event.results.length; i += 1) {
          combined += event.results[i][0].transcript
        }
        latestTranscriptRef.current = combined.trim()
        setTranscript(latestTranscriptRef.current)
        setQuery(latestTranscriptRef.current)
      }

      recognition.onerror = (event) => {
        if (event.error === 'no-speech') {
          setSpeechError('No speech detected. Hold to Talk again or type your query.')
        } else if (event.error === 'not-allowed') {
          setSpeechError(MIC_PERMISSION_DENIED_MESSAGE)
        } else {
          setSpeechError('Could not capture voice right now. Type your query or retry.')
        }
        setStatus('idle')
      }

      recognition.onend = () => {
        const finalText = latestTranscriptRef.current
        recognitionRef.current = null
        if (finalText) {
          runVoiceInput(finalText)
        } else {
          setStatus((prev) => (prev === 'listening' ? 'idle' : prev))
        }
      }

      recognitionRef.current = recognition
      recognition.start()
    } catch {
      setSpeechError('Could not start voice recognition. Type your query or tap a chip.')
      setStatus('idle')
    }
  }, [language, runVoiceInput])

  const handleStartListening = useCallback(async () => {
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) {
      setSpeechError(
        'Browser speech recognition is unavailable here. Please type your command or tap a demo chip.'
      )
      return
    }
    stopSpeech()
    setSpeechError('')
    latestTranscriptRef.current = ''
    setTranscript('')
    setMatches([])
    setStatus('listening')
    holdActiveRef.current = true
    permissionWaitRef.current = true

    const mic = await ensureMicrophoneAccess()
    permissionWaitRef.current = false
    if (!mic.ok) {
      holdActiveRef.current = false
      setSpeechError(
        mic.reason === 'denied'
          ? MIC_PERMISSION_DENIED_MESSAGE
          : 'Microphone is unavailable here. Type your query or retry.'
      )
      setStatus('idle')
      return
    }

    startRecognition()
    if (!holdActiveRef.current && recognitionRef.current) {
      // Permission prompt can release Hold to Talk; keep listening until speech ends.
      return
    }
  }, [startRecognition, stopSpeech])

  const handleStopListening = useCallback(() => {
    stopListeningOnly()
  }, [stopListeningOnly])

  const handlePlayReply = useCallback(async () => {
    if (usedPipelinePlaybackRef.current) {
      if (ttsState === 'paused' || pipelineRef.current.playback === 'paused') {
        const resumed = await pipelineRef.current.resumePlayback()
        if (resumed) {
          setTtsState('speaking')
          return
        }
      }
      if (replyText) await speakPipelineText(replyText)
      return
    }
    const synth = getSpeechSynthesis()
    if (!synth || !replyText) return
    if (ttsState === 'paused') {
      try {
        synth.resume()
        setTtsState('speaking')
        return
      } catch {
        // fall through to fresh speak
      }
    }
    speakText(replyText)
  }, [replyText, speakPipelineText, speakText, ttsState])

  const handlePauseReply = useCallback(() => {
    if (usedPipelinePlaybackRef.current) {
      pipelineRef.current.pausePlayback()
      setTtsState('paused')
      return
    }
    const synth = getSpeechSynthesis()
    if (!synth) return
    try {
      synth.pause()
      setTtsState('paused')
    } catch {
      // ignore pause error
    }
  }, [])

  useEffect(() => {
    return () => {
      stopListeningOnly()
      stopSpeech()
      window.clearTimeout(thinkingTimerRef.current)
    }
  }, [stopListeningOnly, stopSpeech])

  const path = location.pathname
  const hasHeaderTrigger =
    path === '/' ||
    path === '/signin' ||
    path === '/login' ||
    path.startsWith('/doctor') ||
    path.startsWith('/patient') ||
    path.startsWith('/admin')

  const value = useMemo(
    () => ({
      isOpen: open,
      isListening: status === 'listening',
      openVoicePanel,
      closeVoicePanel,
      toggleVoicePanel,
    }),
    [open, status, openVoicePanel, closeVoicePanel, toggleVoicePanel]
  )

  return (
    <VoiceAgentContext.Provider value={value}>
      {children}

      {!hasHeaderTrigger && (
        <button
          type="button"
          onClick={openVoicePanel}
          data-testid="voice-edge-tab"
          aria-label="Open voice navigation and search"
          className="fixed right-0 top-24 z-40 inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-l-xl border border-r-0 border-[#CFC7AB] bg-[#FBF8EC] px-2.5 text-[#1525A8] shadow-[0_8px_22px_-10px_rgba(13,22,94,0.28)] hover:border-[#1525A8] hover:bg-[#EFEAD5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1525A8]"
        >
          <Mic className="h-4 w-4" aria-hidden="true" />
        </button>
      )}

      <VoiceCommandModal
        open={open}
        onClose={closeVoicePanel}
        query={query}
        onQueryChange={setQuery}
        onSubmitQuery={runVoiceInput}
        language={language}
        onLanguageChange={setLanguage}
        status={status}
        transcript={transcript}
        speechSupported={speechSupported}
        speechError={speechError}
        onStartListening={handleStartListening}
        onStopListening={handleStopListening}
        replyText={replyText}
        matches={matches}
        onJumpToMatch={jumpToMatch}
        ttsSupported={ttsSupported}
        ttsState={ttsState}
        ttsVoiceName={ttsVoiceName}
        onPlayReply={handlePlayReply}
        onPauseReply={handlePauseReply}
        onStopReply={stopSpeech}
        onRunChip={(chipLabel) => runVoiceInput(chipLabel)}
        patientOpen={Boolean(patientId)}
      />
    </VoiceAgentContext.Provider>
  )
}

export function useVoiceAgent() {
  const ctx = useContext(VoiceAgentContext)
  if (!ctx) {
    return {
      isOpen: false,
      isListening: false,
      openVoicePanel: () => {},
      closeVoicePanel: () => {},
      toggleVoicePanel: () => {},
    }
  }
  return ctx
}

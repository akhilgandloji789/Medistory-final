import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from './AuthContext'
import { useClinicalFocus } from './ClinicalFocusContext'
import { VoiceTriggerButton } from '../components/ui/VoiceTriggerButton'
import { apiAudioRequest, apiRequest, apiStreamRequest } from '../lib/api'
import { localSearchSnapshot } from '../lib/localVoiceSearch'
import { useVoicePipeline } from '@voice-pipeline/useVoicePipeline.js'
import {
  formatCitedPipelineReply,
  getStandaloneMicUrl,
  isStoredPatientId,
  NO_PATIENT_OPEN_MESSAGE,
  parseVoiceIntent,
  pickPreferredFemaleVoice,
  pipelineMatchesFromSearch,
  resolveMicBlockedMessage,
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

function isRunningInIframe() {
  if (typeof window === 'undefined') return false
  try {
    return window.self !== window.top
  } catch {
    return true
  }
}

function isMicrophoneBlockedByPolicy() {
  if (typeof document === 'undefined') return false
  try {
    const policy = document.permissionsPolicy || document.featurePolicy
    if (policy && typeof policy.allowsFeature === 'function') {
      return policy.allowsFeature('microphone') === false
    }
  } catch {
    // ignore policy API errors
  }
  return false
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
  const [micBlockedInFrame, setMicBlockedInFrame] = useState(false)
  const [replyText, setReplyText] = useState('')
  const [matches, setMatches] = useState([])
  const [ttsState, setTtsState] = useState('idle') // 'idle' | 'speaking' | 'paused'
  const [voices, setVoices] = useState([])
  const [selfPatientId, setSelfPatientId] = useState(null)

  const recognitionRef = useRef(null)
  const listenAttemptRef = useRef(0)
  const latestTranscriptRef = useRef('')
  const thinkingTimerRef = useRef(0)
  const usedPipelinePlaybackRef = useRef(false)
  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), [])
  const ttsSupported = useMemo(() => Boolean(getSpeechSynthesis()), [])
  const standaloneMicUrl = useMemo(
    () => getStandaloneMicUrl(location.pathname, location.search, location.hash),
    [location.pathname, location.search, location.hash]
  )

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

  // Load available browser SpeechSynthesis voices
  useEffect(() => {
    const synth = getSpeechSynthesis()
    if (!synth) return undefined
    const loadVoices = () => setVoices(synth.getVoices() || [])
    loadVoices()
    synth.addEventListener?.('voiceschanged', loadVoices)
    return () => synth.removeEventListener?.('voiceschanged', loadVoices)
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
        if (chosen) utterance.voice = chosen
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

  const speakPipelineText = useCallback(async (text) => {
    const spoken = String(text || '').trim()
    if (!spoken) return
    usedPipelinePlaybackRef.current = true
    setTtsState('speaking')
    try {
      await pipelineRef.current.speak(spoken)
    } finally {
      if (pipelineRef.current.playback !== 'paused') setTtsState('idle')
    }
  }, [])

  const stopListening = useCallback(() => {
    listenAttemptRef.current += 1
    const rec = recognitionRef.current
    if (rec) {
      try {
        rec.stop()
      } catch {
        // ignore stop error
      }
      recognitionRef.current = null
    }
    setStatus((prev) => (prev === 'listening' ? 'idle' : prev))
  }, [])

  const closeVoicePanel = useCallback(() => {
    stopListening()
    stopSpeech()
    window.clearTimeout(thinkingTimerRef.current)
    setOpen(false)
    setSpeechError('')
    setMicBlockedInFrame(false)
    setStatus('idle')
  }, [stopListening, stopSpeech])

  const openVoicePanel = useCallback(() => {
    setSpeechError('')
    setMicBlockedInFrame(false)
    setOpen(true)
  }, [])

  const toggleVoicePanel = useCallback(() => {
    if (open) closeVoicePanel()
    else openVoicePanel()
  }, [open, closeVoicePanel, openVoicePanel])

  const clearFeedback = useCallback(() => {
    stopSpeech()
    setReplyText('')
    setMatches([])
    setSpeechError('')
    setMicBlockedInFrame(false)
    setTranscript('')
    setStatus((prev) => (prev === 'listening' ? prev : 'idle'))
  }, [stopSpeech])

  const jumpToMatch = useCallback(
    (match) => {
      if (match?.factId) {
        focus.focusFacts([match.factId])
      }
      const el = match?.element
      if (!el) return
      el.scrollIntoView({
        behavior: prefersReducedMotionNow() ? 'auto' : 'smooth',
        block: 'center',
      })
      highlightElementBriefly(el)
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
          return
        }

        if (intent.type === 'back') {
          setReplyText(intent.label)
          setStatus('result')
          speakText(intent.label)
          navigate(-1)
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
            setReplyText('Opening Camera Capture.')
            setStatus('result')
            speakText('Opening Camera Capture.')
            return
          }
          setReplyText(intent.label)
          setStatus('result')
          speakText(intent.label)
          navigate(intent.fallbackRoute)
          if (intent.fallbackRoute !== '/signin') {
            window.setTimeout(() => {
              tryOpenCameraOnCurrentPage()
            }, 650)
          }
          return
        }

        if (intent.type === 'anatomy') {
          const onPage = document.querySelector('[data-testid="anatomy-explorer"]')
          setReplyText(intent.label)
          setStatus('result')
          speakText(intent.label)
          if (onPage) {
            onPage.scrollIntoView({
              behavior: prefersReducedMotionNow() ? 'auto' : 'smooth',
              block: 'center',
            })
            highlightElementBriefly(onPage)
          } else {
            navigate(intent.to)
            window.setTimeout(() => {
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

        // Clinical search stays patient-scoped and cites stored records.
        runClinicalQuery(intent.query)
      }, 120)
    },
    [language, location.pathname, navigate, profile?.role, runClinicalQuery, speakText]
  )

  const startListening = useCallback(async () => {
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) {
      setMicBlockedInFrame(false)
      setSpeechError('Voice recognition unavailable in this browser. Type your command instead.')
      setStatus('idle')
      return
    }

    const inIframe = isRunningInIframe()
    const policyBlocked = isMicrophoneBlockedByPolicy()
    if (policyBlocked) {
      setMicBlockedInFrame(inIframe)
      setSpeechError(resolveMicBlockedMessage({ inIframe, lang: language }))
      setStatus('idle')
      return
    }

    stopSpeech()
    setSpeechError('')
    setMicBlockedInFrame(false)
    latestTranscriptRef.current = ''
    setTranscript('')
    setMatches([])
    setStatus('listening')

    const attemptId = listenAttemptRef.current + 1
    listenAttemptRef.current = attemptId

    // Request real browser microphone permission first so browsers show the prompt when allowed
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        // Release stream immediately so SpeechRecognition can bind the mic cleanly
        stream.getTracks().forEach((track) => track.stop())
      } catch (err) {
        if (listenAttemptRef.current !== attemptId) return
        const name = err?.name || ''
        if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setMicBlockedInFrame(false)
          setSpeechError('No microphone found on this device. Type your command instead.')
        } else if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
          setMicBlockedInFrame(inIframe || policyBlocked)
          setSpeechError(resolveMicBlockedMessage({ inIframe: inIframe || policyBlocked, lang: language }))
        } else {
          setMicBlockedInFrame(inIframe)
          setSpeechError(resolveMicBlockedMessage({ inIframe, lang: language }))
        }
        setStatus('idle')
        return
      }
    }

    if (listenAttemptRef.current !== attemptId) return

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
        recognitionRef.current = null
        if (event.error === 'no-speech') {
          setMicBlockedInFrame(false)
          setSpeechError('No speech detected. Tap mic again or type.')
        } else if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          const blockedInFrame = isRunningInIframe() || isMicrophoneBlockedByPolicy()
          setMicBlockedInFrame(blockedInFrame)
          setSpeechError(resolveMicBlockedMessage({ inIframe: blockedInFrame, lang: language }))
        } else if (event.error === 'aborted') {
          setSpeechError('')
        } else {
          setMicBlockedInFrame(false)
          setSpeechError('Could not capture voice. Type your command.')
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
      recognitionRef.current = null
      const blockedInFrame = isRunningInIframe() || isMicrophoneBlockedByPolicy()
      setMicBlockedInFrame(blockedInFrame)
      setSpeechError(
        blockedInFrame
          ? resolveMicBlockedMessage({ inIframe: true, lang: language })
          : 'Could not start microphone. Type your command.'
      )
      setStatus('idle')
    }
  }, [language, runVoiceInput, stopSpeech])

  // Click-to-toggle mic: tap once starts listening, tap again stops listening
  const toggleListening = useCallback(() => {
    if (status === 'listening') {
      stopListening()
    } else {
      startListening()
    }
  }, [status, startListening, stopListening])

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
        // fall through to speak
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

  // Collapse on Escape globally whenever expanded
  useEffect(() => {
    if (!open) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeVoicePanel()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, closeVoicePanel])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopListening()
      stopSpeech()
      window.clearTimeout(thinkingTimerRef.current)
    }
  }, [stopListening, stopSpeech])

  // Header trigger already rendered on main routes; fallback ONLY on standalone routes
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
      status,
      language,
      setLanguage,
      query,
      setQuery,
      transcript,
      speechSupported,
      speechError,
      micBlockedInFrame,
      standaloneMicUrl,
      replyText,
      matches,
      ttsSupported,
      ttsState,
      openVoicePanel,
      closeVoicePanel,
      toggleVoicePanel,
      toggleListening,
      startListening,
      stopListening,
      runVoiceInput,
      clearFeedback,
      jumpToMatch,
      handlePlayReply,
      handlePauseReply,
      stopSpeech,
    }),
    [
      open,
      status,
      language,
      query,
      transcript,
      speechSupported,
      speechError,
      micBlockedInFrame,
      standaloneMicUrl,
      replyText,
      matches,
      ttsSupported,
      ttsState,
      openVoicePanel,
      closeVoicePanel,
      toggleVoicePanel,
      toggleListening,
      startListening,
      stopListening,
      runVoiceInput,
      clearFeedback,
      jumpToMatch,
      handlePlayReply,
      handlePauseReply,
      stopSpeech,
    ]
  )

  return (
    <VoiceAgentContext.Provider value={value}>
      {children}

      {/* Minimal top-right orb fallback ONLY on standalone routes without a header */}
      {!hasHeaderTrigger && (
        <div className="fixed right-3 top-3 z-40">
          <VoiceTriggerButton />
        </div>
      )}
    </VoiceAgentContext.Provider>
  )
}

export function useVoiceAgent() {
  const ctx = useContext(VoiceAgentContext)
  if (!ctx) {
    return {
      isOpen: false,
      isListening: false,
      status: 'idle',
      language: 'en-IN',
      setLanguage: () => {},
      query: '',
      setQuery: () => {},
      transcript: '',
      speechSupported: false,
      speechError: '',
      micBlockedInFrame: false,
      standaloneMicUrl: getStandaloneMicUrl('/'),
      replyText: '',
      matches: [],
      ttsSupported: false,
      ttsState: 'idle',
      openVoicePanel: () => {},
      closeVoicePanel: () => {},
      toggleVoicePanel: () => {},
      toggleListening: () => {},
      startListening: () => {},
      stopListening: () => {},
      runVoiceInput: () => {},
      clearFeedback: () => {},
      jumpToMatch: () => {},
      handlePlayReply: () => {},
      handlePauseReply: () => {},
      stopSpeech: () => {},
    }
  }
  return ctx
}

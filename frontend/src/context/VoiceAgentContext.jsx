import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Mic } from 'lucide-react'
import { useAuth } from './AuthContext'
import { VoiceCommandModal } from '../components/voice/VoiceCommandModal'
import {
  buildSearchSummary,
  getStandaloneMicUrl,
  parseVoiceIntent,
  resolveMicBlockedMessage,
  pickPreferredFemaleVoice,
  searchVisiblePage,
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
  // Force reflow so repeat jumps re-trigger the crisp highlight outline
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
  const [ttsVoiceName, setTtsVoiceName] = useState('')
  const [voices, setVoices] = useState([])

  const recognitionRef = useRef(null)
  const latestTranscriptRef = useRef('')
  const thinkingTimerRef = useRef(0)
  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), [])
  const ttsSupported = useMemo(() => Boolean(getSpeechSynthesis()), [])
  const standaloneMicUrl = useMemo(
    () => getStandaloneMicUrl(location.pathname, location.search, location.hash),
    [location.pathname, location.search, location.hash]
  )

  // Load available browser SpeechSynthesis voices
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

  const stopSpeech = useCallback(() => {
    const synth = getSpeechSynthesis()
    if (synth) {
      try {
        synth.cancel()
      } catch {
        // ignore cancel error
      }
    }
    setTtsState('idle')
  }, [])

  const speakText = useCallback(
    (text) => {
      const synth = getSpeechSynthesis()
      if (!synth || !text) return
      try {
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
        setTtsState('speaking')
        synth.speak(utterance)
      } catch {
        setTtsState('idle')
      }
    },
    [language, voices]
  )

  const stopListeningOnly = useCallback(() => {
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

  const jumpToMatch = useCallback((match) => {
    const el = match?.element
    if (!el) return
    setOpen(false)
    window.setTimeout(() => {
      el.scrollIntoView({
        behavior: prefersReducedMotionNow() ? 'auto' : 'smooth',
        block: 'center',
      })
      highlightElementBriefly(el)
    }, 80)
  }, [])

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

        // Default: honest local search across visible page content & active records
        const found = searchVisiblePage(intent.query)
        setMatches(found)
        const summary = buildSearchSummary(intent.query, found, language)
        setReplyText(summary)
        setStatus('result')
        speakText(summary)
      }, 180)
    },
    [language, location.pathname, navigate, profile?.role, speakText]
  )

  const handleStartListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) {
      setMicBlockedInFrame(false)
      setSpeechError(
        'Browser speech recognition is unavailable here. Please type your command or tap a demo chip.'
      )
      return
    }
    // Embedded pages can block the microphone by permissions policy. Say so, and offer this site in its own tab.
    if (isMicrophoneBlockedByPolicy()) {
      const inIframe = isRunningInIframe()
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
        } else if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          const blockedInFrame = isRunningInIframe() || isMicrophoneBlockedByPolicy()
          setMicBlockedInFrame(blockedInFrame)
          setSpeechError(
            blockedInFrame
              ? resolveMicBlockedMessage({ inIframe: true, lang: language })
              : 'Microphone permission denied. Allow mic access or type below.'
          )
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
  }, [language, runVoiceInput, stopSpeech])

  const handleStopListening = useCallback(() => {
    stopListeningOnly()
  }, [stopListeningOnly])

  const handlePlayReply = useCallback(() => {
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
  }, [replyText, speakText, ttsState])

  const handlePauseReply = useCallback(() => {
    const synth = getSpeechSynthesis()
    if (!synth) return
    try {
      synth.pause()
      setTtsState('paused')
    } catch {
      // ignore pause error
    }
  }, [])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopListeningOnly()
      stopSpeech()
      window.clearTimeout(thinkingTimerRef.current)
    }
  }, [stopListeningOnly, stopSpeech])

  // Determine whether the active route already renders VoiceTriggerButton in its header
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

      {/* Slim edge tab fallback ONLY on standalone routes without a header */}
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
        micBlockedInFrame={micBlockedInFrame}
        standaloneMicUrl={standaloneMicUrl}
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

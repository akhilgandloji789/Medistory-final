import { useEffect, useRef } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  ArrowUpRight,
  Compass,
  Mic,
  MicOff,
  Pause,
  Play,
  Search,
  Square,
  Volume2,
  X,
} from 'lucide-react'
import { VOICE_DEMO_CHIPS, VOICE_LANGUAGES } from '../../lib/voiceCommands'

const EASE_OUT = [0.23, 1, 0.32, 1]

const NAV_HINTS = [
  'go home',
  'go to sign in',
  'open upload',
  'open upload',
  'open timeline',
  'open anatomy',
  'go back',
  'scroll down',
  'scroll up',
]

export function VoiceCommandModal({
  open,
  onClose,
  query,
  onQueryChange,
  onSubmitQuery,
  language,
  onLanguageChange,
  status, // 'idle' | 'listening' | 'thinking' | 'result'
  transcript,
  speechSupported,
  speechError,
  micBlockedInFrame = false,
  standaloneMicUrl = '',
  onStartListening,
  onStopListening,
  replyText,
  matches,
  onJumpToMatch,
  ttsSupported,
  ttsState, // 'idle' | 'speaking' | 'paused'
  ttsVoiceName,
  onPlayReply,
  onPauseReply,
  onStopReply,
  onRunChip,
}) {
  const prefersReduced = useReducedMotion()
  const inputRef = useRef(null)
  const isListening = status === 'listening'

  // Focus search input when panel opens; close on Escape
  useEffect(() => {
    if (!open) return undefined
    const t = window.setTimeout(() => {
      inputRef.current?.focus()
    }, 60)

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(t)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose])

  const handleFormSubmit = (e) => {
    e.preventDefault()
    onSubmitQuery(query)
  }

  const stateLabel =
    status === 'listening'
      ? 'Listening'
      : status === 'thinking'
        ? 'Thinking'
        : status === 'result'
          ? 'Result'
          : 'Ready'

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[70] flex items-start justify-center px-3 sm:px-6 pt-[max(4.5rem,9vh)] pb-6 overflow-y-auto overscroll-contain"
          role="dialog"
          aria-modal="true"
          aria-labelledby="voice-panel-title"
          data-voice-panel="true"
          data-testid="voice-spotlight-panel"
        >
          {/* Warm muted parchment backdrop */}
          <motion.div
            initial={prefersReduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0 }}
            transition={{ duration: prefersReduced ? 0 : 0.18, ease: EASE_OUT }}
            onClick={onClose}
            aria-hidden="true"
            className="fixed inset-0 bg-[#0D165E]/32 backdrop-blur-[2px]"
          />

          {/* Spotlight-style Editorial Voice Panel */}
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, y: -14, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -10, scale: 0.985 }}
            transition={{ duration: prefersReduced ? 0 : 0.24, ease: EASE_OUT }}
            className="relative z-10 w-full max-w-2xl rounded-[22px] border border-[#CFC7AB] bg-[#FBF8EC] text-[#11163A] shadow-[0_28px_72px_-24px_rgba(13,22,94,0.34),0_1px_0_rgba(255,255,255,0.85)_inset] overflow-hidden"
          >
            {/* Top Header Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCD5B9] bg-[#F6F2DF] px-4 sm:px-5 py-3.5">
              <div className="flex items-center gap-3 min-w-0">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#0D165E]/20 bg-[#1525A8] text-[#F6F2DF]">
                  <Mic className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-[#535775]">
                    Medistory Voice · Local & Cited
                  </p>
                  <h2
                    id="voice-panel-title"
                    className="font-display text-base sm:text-lg font-bold tracking-tight text-[#1525A8] truncate"
                  >
                    Search & Navigate
                  </h2>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {/* Language Toggle: EN | हिंदी | తెలుగు */}
                <div
                  role="radiogroup"
                  aria-label="Voice recognition and reply language"
                  className="inline-flex rounded-xl border border-[#CFC7AB] bg-[#EFEAD5] p-0.5"
                >
                  {VOICE_LANGUAGES.map((lang) => {
                    const active = language === lang.id
                    return (
                      <button
                        key={lang.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`voice-lang-${lang.id}`}
                        onClick={() => onLanguageChange(lang.id)}
                        className={`min-h-[36px] min-w-[40px] rounded-[9px] px-2.5 text-[11px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1525A8] transition-[background-color,color] duration-150 ${
                          active
                            ? 'bg-[#1525A8] text-[#F6F2DF]'
                            : 'text-[#11163A] hover:text-[#1525A8]'
                        }`}
                        title={lang.label}
                      >
                        {lang.short}
                      </button>
                    )
                  })}
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close voice panel"
                  data-testid="voice-close-btn"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#DCD5B9] bg-[#FBF8EC] text-[#1525A8] hover:border-[#1525A8] hover:bg-[#EFEAD5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1525A8]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Panel Body */}
            <div className="p-4 sm:p-5 space-y-4">
              {/* Search + Ask Field & Hold to Talk */}
              <form onSubmit={handleFormSubmit} className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="pointer-events-none h-4 w-4 text-[#535775] absolute left-3.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    ref={inputRef}
                    type="text"
                    value={query}
                    onChange={(e) => onQueryChange(e.target.value)}
                    placeholder='Search page or say "open upload", "open anatomy"…'
                    aria-label="Search and ask by voice or text"
                    data-testid="voice-search-input"
                    className="w-full min-h-[46px] rounded-xl border border-[#CFC7AB] bg-[#FFFFFF] pl-10 pr-4 text-sm text-[#11163A] placeholder:text-[#535775]/80 focus:border-[#1525A8] focus:outline-none focus:ring-2 focus:ring-[#1525A8]/25"
                  />
                </div>

                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    data-testid="voice-hold-to-talk-btn"
                    onPointerDown={(e) => {
                      e.preventDefault()
                      onStartListening()
                    }}
                    onPointerUp={onStopListening}
                    onPointerLeave={() => {
                      if (isListening) onStopListening()
                    }}
                    onPointerCancel={onStopListening}
                    onKeyDown={(e) => {
                      if ((e.key === ' ' || e.key === 'Enter') && !isListening) {
                        e.preventDefault()
                        onStartListening()
                      }
                    }}
                    onKeyUp={(e) => {
                      if ((e.key === ' ' || e.key === 'Enter') && isListening) {
                        e.preventDefault()
                        onStopListening()
                      }
                    }}
                    aria-pressed={isListening}
                    aria-label="Hold to talk"
                    className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-xl border text-xs sm:text-sm font-semibold whitespace-nowrap select-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1525A8] transition-[background-color,border-color,color,transform] duration-150 ${
                      isListening
                        ? 'border-[#0D165E] bg-[#0D165E] text-[#F6F2DF]'
                        : 'border-[#1525A8] bg-[#1525A8] text-[#F6F2DF] hover:bg-[#0D165E]'
                    }`}
                  >
                    {isListening ? (
                      <MicOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>{isListening ? 'Release to Run' : 'Hold to Talk'}</span>
                  </button>

                  <button
                    type="submit"
                    data-testid="voice-run-btn"
                    className="inline-flex items-center justify-center min-h-[46px] min-w-[46px] px-3.5 rounded-xl border border-[#CFC7AB] bg-[#F6F2DF] text-xs sm:text-sm font-semibold text-[#1525A8] hover:border-[#1525A8] hover:bg-[#EFEAD5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1525A8]"
                  >
                    Ask
                  </button>
                </div>
              </form>

              {/* Demo Chips + State Indicator */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2" aria-label="Demo search chips">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#535775]">
                    Try:
                  </span>
                  {VOICE_DEMO_CHIPS.map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      data-testid={`voice-chip-${chip.id}`}
                      onClick={() => onRunChip(chip.label)}
                      className="min-h-[36px] rounded-lg border border-[#CFC7AB] bg-[#F6F2DF] px-3 text-xs font-semibold text-[#1525A8] hover:border-[#1525A8] hover:bg-[#EFEAD5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1525A8]"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                {/* Listening / Thinking / Result / Ready Status Indicator */}
                <div
                  data-testid="voice-status"
                  data-voice-state={status}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#DCD5B9] bg-[#F6F2DF] px-2.5 py-1.5 text-[11px] font-mono font-bold uppercase tracking-[0.12em] text-[#1525A8]"
                >
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 rounded-full ${
                      status === 'listening'
                        ? 'bg-[#B91C1C]'
                        : status === 'thinking'
                          ? 'bg-[#1525A8] opacity-75'
                          : status === 'result'
                            ? 'bg-[#1525A8]'
                            : 'bg-[#535775]/55'
                    }`}
                  />
                  <span>{stateLabel}</span>
                </div>
              </div>

              {/* Unsupported Speech Notice or Recognition Error */}
              {(!speechSupported || speechError) && (
                <div
                  role="status"
                  className="rounded-xl border border-[#CFC7AB] bg-[#EFEAD5] px-3.5 py-2.5 text-xs text-[#11163A]"
                >
                  {speechError ||
                    'Browser speech recognition is unavailable in this browser. You can still type commands or tap the demo chips above.'}
                  {micBlockedInFrame && standaloneMicUrl && (
                    <a
                      href={standaloneMicUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="voice-open-standalone-link"
                      className="mt-2 inline-flex items-center gap-1.5 font-semibold text-[#1525A8] underline underline-offset-2"
                    >
                      Open Medistory in its own tab
                    </a>
                  )}
                </div>
              )}

              {/* Live Transcript Readout */}
              <div className="rounded-xl border border-[#DCD5B9] bg-[#F6F2DF]/80 px-4 py-3">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#535775] mb-1">
                  Live Transcript
                </p>
                <p
                  data-testid="voice-transcript"
                  className="text-sm text-[#11163A] min-h-[20px] leading-relaxed"
                >
                  {transcript || 'Say a navigation command or search term, or type above.'}
                </p>
              </div>

              {/* Result / Reply Card + Play / Pause / Stop */}
              {(replyText || status === 'thinking' || status === 'result') && (
                <div
                  data-testid="voice-result-card"
                  className="rounded-2xl border border-[#CFC7AB] bg-[#FFFFFF] p-4 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <Volume2 className="h-4 w-4 text-[#1525A8] mt-0.5 shrink-0" aria-hidden="true" />
                      <div className="min-w-0 space-y-1">
                        <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#1525A8]">
                          {status === 'thinking' ? 'Searching current page…' : 'Spoken Reply'}
                        </p>
                        <p className="text-sm text-[#11163A] leading-relaxed">
                          {status === 'thinking'
                            ? 'Scanning visible headings, records, and clinical sections.'
                            : replyText}
                        </p>
                      </div>
                    </div>

                    {/* Play / Pause / Stop SpeechSynthesis Controls */}
                    {ttsSupported && replyText && status === 'result' && (
                      <div
                        className="inline-flex items-center gap-1.5 shrink-0"
                        aria-label="Spoken reply playback controls"
                      >
                        {ttsState === 'speaking' ? (
                          <button
                            type="button"
                            onClick={onPauseReply}
                            data-testid="voice-tts-pause"
                            aria-label="Pause spoken reply"
                            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-lg border border-[#1525A8] bg-[#1525A8] text-xs font-semibold text-[#F6F2DF] hover:bg-[#0D165E] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1525A8]"
                          >
                            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Pause</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={onPlayReply}
                            data-testid="voice-tts-play"
                            aria-label={ttsState === 'paused' ? 'Resume spoken reply' : 'Play spoken reply'}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-lg border border-[#1525A8] bg-[#1525A8] text-xs font-semibold text-[#F6F2DF] hover:bg-[#0D165E] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1525A8]"
                          >
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{ttsState === 'paused' ? 'Resume' : 'Play'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={onStopReply}
                          data-testid="voice-tts-stop"
                          aria-label="Stop spoken reply"
                          disabled={ttsState === 'idle'}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-lg border border-[#CFC7AB] bg-[#F6F2DF] text-xs font-semibold text-[#1525A8] hover:border-[#1525A8] hover:bg-[#EFEAD5] disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1525A8]"
                        >
                          <Square className="h-3 w-3" aria-hidden="true" />
                          <span>Stop</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {ttsVoiceName && status === 'result' && (
                    <p className="text-[11px] font-mono text-[#535775]">
                      Voice: {ttsVoiceName}
                    </p>
                  )}

                  {/* Clickable Jump-to-Match Results */}
                  {matches && matches.length > 0 && status === 'result' && (
                    <div className="pt-2 border-t border-[#E8E3CC] space-y-2">
                      <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#535775]">
                        Matches on this page ({matches.length})
                      </p>
                      <ul className="space-y-1.5 max-h-44 overflow-y-auto overscroll-contain pr-1">
                        {matches.map((m) => (
                          <li key={m.id}>
                            <button
                              type="button"
                              onClick={() => onJumpToMatch(m)}
                              className="w-full text-left flex items-start justify-between gap-2 rounded-xl border border-[#DCD5B9] bg-[#FBF8EC] px-3 py-2 text-xs hover:border-[#1525A8] hover:bg-[#F6F2DF] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1525A8]"
                            >
                              <div className="min-w-0">
                                <p className="font-semibold text-[#1525A8] truncate">{m.heading}</p>
                                <p className="text-[#535775] mt-0.5 line-clamp-2">{m.snippet}</p>
                              </div>
                              <ArrowUpRight className="h-3.5 w-3.5 text-[#1525A8] shrink-0 mt-0.5" aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Local Navigation Command Hints */}
              <div className="pt-2 border-t border-[#DCD5B9]">
                <div className="flex items-center gap-1.5 mb-2 text-[10px] font-mono font-bold uppercase tracking-[0.14em] text-[#535775]">
                  <Compass className="h-3.5 w-3.5 text-[#1525A8]" aria-hidden="true" />
                  <span>Voice navigation commands (handled locally)</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {NAV_HINTS.map((cmd) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => onSubmitQuery(cmd)}
                      className="min-h-[32px] rounded-md border border-[#DCD5B9] bg-[#F6F2DF]/80 px-2.5 text-[11px] font-medium text-[#11163A] hover:border-[#1525A8] hover:text-[#1525A8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1525A8]"
                    >
                      {cmd}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}

import { useEffect, useId, useRef } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ExternalLink, Mic, MicOff, Pause, Play, Search, Square, X } from 'lucide-react'
import { useVoiceAgent } from '../../context/VoiceAgentContext'
import { VOICE_LANGUAGES } from '../../lib/voiceCommands'

const EASE_OUT = [0.23, 1, 0.32, 1]
const SPRING_PILL = { type: 'spring', stiffness: 520, damping: 38, mass: 0.65 }

// Muted editorial status tones — used strictly as a hairline ring and small index dot
const STATUS_IDLE_RING = '#CF7F7F'
const STATUS_IDLE_HALO = '#E6B8B8'
const STATUS_LIVE_RING = '#5E9E7A'
const STATUS_LIVE_HALO = '#9AC8AD'

// Override base button transition so ONLY transform & opacity ever animate
const CONTROL_MOTION =
  '[transition-property:transform,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none'

/**
 * Crafted circular Medistory acoustic instrument mark.
 * - Butter-Cream surface with Royal Ultramarine ink (matches Sign In button family)
 * - Muted light red ring + index dot when idle
 * - Muted light green ring + index dot with quiet pulse while listening
 */
function MedistoryInstrumentMark({ listening, reducedMotion, size = 'md' }) {
  const ringColor = listening ? STATUS_LIVE_RING : STATUS_IDLE_RING
  const haloColor = listening ? STATUS_LIVE_HALO : STATUS_IDLE_HALO
  const dim = size === 'sm' ? 'h-6 w-6' : 'h-7 w-7'

  return (
    <span className={`relative inline-flex ${dim} shrink-0 items-center justify-center`} aria-hidden="true">
      <svg viewBox="0 0 36 36" className="h-full w-full overflow-visible">
        {/* Quiet outer pulse halo — GPU transform & opacity only while listening */}
        <motion.circle
          cx="18"
          cy="18"
          r="15.5"
          fill="none"
          stroke={haloColor}
          strokeWidth="1.2"
          style={{ transformOrigin: '18px 18px' }}
          animate={
            listening && !reducedMotion
              ? { scale: [0.96, 1.12, 0.96], opacity: [0.3, 0.85, 0.3] }
              : { scale: 1, opacity: 0.4 }
          }
          transition={
            listening && !reducedMotion
              ? { duration: 2.1, repeat: Infinity, ease: 'easeInOut' }
              : { duration: 0.18, ease: EASE_OUT }
          }
        />

        {/* Hairline status ring — muted light red (idle) / muted light green (listening) */}
        <circle
          cx="18"
          cy="18"
          r="12.25"
          fill="none"
          stroke={ringColor}
          strokeWidth="1.5"
          strokeLinecap="round"
        />

        {/* Minimal 3-bar acoustic reticle in locked Royal Ultramarine ink (cream in night mode) */}
        <line x1="13.5" y1="15.5" x2="13.5" y2="20.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="18" y1="12.5" x2="18" y2="23.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="22.5" y1="15.5" x2="22.5" y2="20.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />

        {/* Small precision index dot on the upper-right bevel */}
        <circle cx="27.2" cy="8.8" r="2.6" fill="var(--surface-panel, #FBF8EC)" />
        <motion.circle
          cx="27.2"
          cy="8.8"
          r="1.95"
          fill={ringColor}
          style={{ transformOrigin: '27.2px 8.8px' }}
          animate={
            listening && !reducedMotion
              ? { scale: [1, 1.25, 1], opacity: [0.8, 1, 0.8] }
              : { scale: 1, opacity: 1 }
          }
          transition={
            listening && !reducedMotion
              ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' }
              : { duration: 0.16 }
          }
        />
      </svg>
    </span>
  )
}

/**
 * Header voice control built as a precision editorial instrument:
 * - Closed: 44x44px circular Butter-Cream mark with hairline border and Royal Ultramarine ink
 * - Expanded: slim rounded-xl horizontal capsule on the same header line with:
 *     1. Compact search / command field
 *     2. Mic toggle button (status ring & small dot only — never a filled red/green button)
 *     3. Segmented EN | हिंदी | తెలుగు switch with Framer Motion sliding active pill
 */
export function VoiceTriggerButton({ className = '' }) {
  const scopeId = useId()
  const prefersReduced = useReducedMotion()
  const inputRef = useRef(null)
  const {
    isOpen,
    isListening,
    status,
    language,
    setLanguage,
    query,
    setQuery,
    speechError,
    micBlockedInFrame,
    standaloneMicUrl,
    replyText,
    matches,
    ttsSupported,
    ttsState,
    toggleVoicePanel,
    toggleListening,
    runVoiceInput,
    clearFeedback,
    jumpToMatch,
    handlePlayReply,
    handlePauseReply,
    stopSpeech,
  } = useVoiceAgent()

  useEffect(() => {
    if (isOpen) {
      const id = window.setTimeout(() => inputRef.current?.focus(), 60)
      return () => window.clearTimeout(id)
    }
    return undefined
  }, [isOpen])

  const handleSubmit = (e) => {
    e.preventDefault()
    runVoiceInput(query)
  }

  const showResultStrip = isOpen && (Boolean(replyText) || Boolean(speechError))
  const statusRingColor = isListening ? STATUS_LIVE_RING : STATUS_IDLE_RING

  return (
    <div
      data-voice-panel="true"
      className={`relative h-11 w-11 shrink-0 ${className}`}
    >
      {/* Closed circular instrument control (44x44px touch target) */}
      <button
        type="button"
        onClick={toggleVoicePanel}
        data-testid="voice-trigger-btn"
        data-voice-listening={isListening ? 'true' : 'false'}
        data-cursor="Voice"
        aria-label={isOpen ? 'Collapse voice control' : 'Open voice navigation and search'}
        aria-expanded={isOpen}
        className={`inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#CFC7AB] bg-[#FBF8EC] text-[#1525A8] shadow-[0_1px_0_rgba(255,255,255,0.9)_inset,0_4px_12px_-6px_rgba(17,22,58,0.12)] hover:border-[#1525A8]/55 hover:bg-[#EFEAD5] active:scale-[0.96] disabled:opacity-45 disabled:pointer-events-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1525A8] ${CONTROL_MOTION}`}
      >
        <MedistoryInstrumentMark listening={isListening} reducedMotion={prefersReduced} />
      </button>

      {/* In-place expanded slim horizontal capsule (same header line, rounded-xl matching Sign In) */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, scaleX: 0.84, x: 8 }}
            animate={{ opacity: 1, scaleX: 1, x: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, scaleX: 0.88, x: 6 }}
            transition={{ duration: prefersReduced ? 0 : 0.2, ease: EASE_OUT }}
            style={{ transformOrigin: 'right center' }}
            data-testid="voice-inline-bar"
            className="max-sm:fixed max-sm:left-2.5 max-sm:right-2.5 max-sm:top-2.5 sm:absolute sm:right-0 sm:top-0 sm:flex sm:flex-col sm:items-end z-50"
          >
            <div className="flex h-11 w-full sm:w-max items-center rounded-xl border border-[#CFC7AB] bg-[#FBF8EC] pl-3 shadow-[0_1px_0_rgba(255,255,255,0.92)_inset,0_10px_26px_-14px_rgba(17,22,58,0.2)]">
              {/* 1. Compact search / command field */}
              <form
                onSubmit={handleSubmit}
                className="flex flex-1 min-w-0 items-center gap-2 pr-2 sm:flex-none sm:w-[168px] lg:w-[200px]"
              >
                <Search className="h-3.5 w-3.5 shrink-0 text-[#535775]" aria-hidden="true" />
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search or cmd…"
                  aria-label="Type a search or navigation command"
                  data-testid="voice-search-input"
                  className="h-9 w-full min-w-0 bg-transparent text-[13px] font-medium text-[#11163A] placeholder:text-[#535775]/75 focus:outline-none focus-visible:ring-0"
                />
              </form>

              <span className="h-5 w-px bg-[#DCD5B9] shrink-0" aria-hidden="true" />

              {/* 2. Click-to-toggle Mic button (44x44px, butter-cream surface, muted status ring & dot ONLY) */}
              <button
                type="button"
                onClick={toggleListening}
                data-testid="voice-mic-btn"
                data-listening={isListening ? 'true' : 'false'}
                aria-pressed={isListening}
                aria-label={isListening ? 'Stop voice listening' : 'Start voice listening'}
                className={`relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-transparent text-[#1525A8] hover:bg-[#EFEAD5]/75 active:scale-[0.95] disabled:opacity-45 disabled:pointer-events-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#1525A8] ${CONTROL_MOTION}`}
              >
                {/* Muted hairline status ring — NO filled red or green button */}
                <span
                  aria-hidden="true"
                  className="relative inline-flex h-8 w-8 items-center justify-center rounded-full border-[1.5px] bg-[#FBF8EC]"
                  style={{ borderColor: statusRingColor }}
                >
                  {isListening ? (
                    <MicOff className="h-3.5 w-3.5 text-[#1525A8]" aria-hidden="true" />
                  ) : (
                    <Mic className="h-3.5 w-3.5 text-[#1525A8]" aria-hidden="true" />
                  )}

                  {/* Small muted status dot */}
                  <motion.span
                    aria-hidden="true"
                    className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ring-2 ring-[#FBF8EC]"
                    style={{ backgroundColor: statusRingColor }}
                    animate={
                      isListening && !prefersReduced
                        ? { scale: [1, 1.32, 1], opacity: [0.8, 1, 0.8] }
                        : { scale: 1, opacity: 1 }
                    }
                    transition={
                      isListening && !prefersReduced
                        ? { duration: 1.7, repeat: Infinity, ease: 'easeInOut' }
                        : { duration: 0.16 }
                    }
                  />
                </span>
              </button>

              <span className="h-5 w-px bg-[#DCD5B9] shrink-0" aria-hidden="true" />

              {/* 3. Segmented language switcher with equal-width cells & sliding active pill (matches /signin role toggle) */}
              <div
                role="radiogroup"
                aria-label="Voice language"
                className="relative inline-grid h-11 shrink-0 grid-cols-3 items-center px-1"
              >
                {/* Recessed butter-cream pill track */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-1 inset-y-1.5 rounded-lg border border-[#DCD5B9] bg-[#EFEAD5]"
                />
                {VOICE_LANGUAGES.map((lang) => {
                  const active = language === lang.id
                  return (
                    <button
                      key={lang.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      aria-label={`Set voice language to ${lang.label}`}
                      data-testid={`voice-lang-${lang.id}`}
                      title={lang.label}
                      onClick={() => setLanguage(lang.id)}
                      className={`relative z-10 inline-flex h-11 min-w-[46px] sm:min-w-[54px] items-center justify-center rounded-lg px-2 text-[11px] font-semibold whitespace-nowrap active:scale-[0.96] disabled:opacity-45 disabled:pointer-events-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-[#1525A8] ${CONTROL_MOTION} ${
                        active
                          ? 'text-[#F6F2DF]'
                          : 'text-[#535775] hover:text-[#11163A]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId={`voice-lang-pill-${scopeId}`}
                          transition={prefersReduced ? { duration: 0 } : SPRING_PILL}
                          aria-hidden="true"
                          className="absolute inset-x-0.5 inset-y-2 -z-10 rounded-md bg-[#1525A8] shadow-[0_3px_10px_-3px_rgba(21,37,168,0.28)]"
                        />
                      )}
                      {lang.short}
                    </button>
                  )
                })}
              </div>

              <span className="h-5 w-px bg-[#DCD5B9] shrink-0" aria-hidden="true" />

              {/* Right anchor circular instrument mark — press to collapse */}
              <button
                type="button"
                onClick={toggleVoicePanel}
                data-testid="voice-collapse-orb"
                aria-label="Collapse voice control"
                className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-r-xl text-[#1525A8] hover:bg-[#EFEAD5]/75 active:scale-[0.96] disabled:opacity-45 disabled:pointer-events-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#1525A8] ${CONTROL_MOTION}`}
              >
                <MedistoryInstrumentMark listening={isListening} reducedMotion={prefersReduced} size="sm" />
              </button>
            </div>

            {/* Quiet parchment result strip directly beneath ONLY after a search/command executes */}
            <AnimatePresence>
              {showResultStrip && (
                <motion.div
                  initial={prefersReduced ? false : { opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReduced ? undefined : { opacity: 0, y: -4 }}
                  transition={{ duration: prefersReduced ? 0 : 0.16, ease: EASE_OUT }}
                  data-testid="voice-result-strip"
                  className="mt-2 w-full sm:w-[440px] sm:max-w-[calc(100vw-2rem)] rounded-xl border border-[#CFC7AB] bg-[#FBF8EC] px-3.5 py-2.5 text-xs text-[#11163A] shadow-[0_10px_24px_-14px_rgba(17,22,58,0.22)] space-y-2"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1 space-y-2">
                      <p className="leading-relaxed">
                        {speechError || replyText}
                      </p>
                      {micBlockedInFrame && standaloneMicUrl && (
                        <a
                          href={standaloneMicUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="voice-open-standalone-link"
                          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#1525A8] px-3 text-[11px] font-semibold text-[#F6F2DF] hover:bg-[#0D165E] active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1525A8] ${CONTROL_MOTION}`}
                        >
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Open full tab for mic</span>
                        </a>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={clearFeedback}
                      aria-label="Dismiss voice reply"
                      className={`inline-flex h-11 w-11 -my-2 -mr-2 shrink-0 items-center justify-center rounded-lg text-[#535775] hover:bg-[#EFEAD5] hover:text-[#1525A8] active:scale-[0.96] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#1525A8] ${CONTROL_MOTION}`}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  {ttsSupported && replyText && status === 'result' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#E4DEC6]">
                      <div className="inline-flex items-center gap-1.5">
                        {ttsState === 'speaking' ? (
                          <button
                            type="button"
                            onClick={handlePauseReply}
                            aria-label="Pause spoken reply"
                            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#1525A8] px-3 text-[11px] font-semibold text-[#F6F2DF] hover:bg-[#0E1978] active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1525A8] ${CONTROL_MOTION}`}
                          >
                            <Pause className="h-3 w-3" aria-hidden="true" />
                            Pause
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handlePlayReply}
                            aria-label={ttsState === 'paused' ? 'Resume spoken reply' : 'Play spoken reply'}
                            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#1525A8] px-3 text-[11px] font-semibold text-[#F6F2DF] hover:bg-[#0E1978] active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1525A8] ${CONTROL_MOTION}`}
                          >
                            <Play className="h-3 w-3" aria-hidden="true" />
                            {ttsState === 'paused' ? 'Resume' : 'Play'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={stopSpeech}
                          disabled={ttsState === 'idle'}
                          aria-label="Stop spoken reply"
                          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#CFC7AB] bg-[#F6F2DF] px-3 text-[11px] font-semibold text-[#1525A8] hover:bg-[#EFEAD5] active:scale-[0.97] disabled:opacity-45 disabled:pointer-events-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1525A8] ${CONTROL_MOTION}`}
                        >
                          <Square className="h-2.5 w-2.5" aria-hidden="true" />
                          Stop
                        </button>
                      </div>

                      {matches.length > 0 && (
                        <button
                          type="button"
                          onClick={() => jumpToMatch(matches[0])}
                          className={`inline-flex min-h-[44px] items-center rounded-lg px-2 text-[11px] font-semibold text-[#1525A8] hover:underline active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1525A8] ${CONTROL_MOTION}`}
                        >
                          Jump to match ({matches.length})
                        </button>
                      )}
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

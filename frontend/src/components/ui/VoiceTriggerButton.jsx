import { Mic } from 'lucide-react'
import { useVoiceAgent } from '../../context/VoiceAgentContext'

/**
 * Compact editorial Voice Agent trigger matching Medistory's Royal Ultramarine (#1525A8)
 * and Warm Butter-Cream (#F6F2DF / #FBF8EC) parchment palette.
 * Accessible name, visible focus ring, >=44x44px touch target, zero chat bubble clutter.
 */
export function VoiceTriggerButton({ className = '', showLabelOnMobile = false }) {
  const { openVoicePanel, isOpen, isListening } = useVoiceAgent()

  return (
    <button
      type="button"
      onClick={openVoicePanel}
      data-testid="voice-trigger-btn"
      data-cursor="Voice"
      aria-label="Open voice navigation and search"
      aria-expanded={isOpen}
      aria-haspopup="dialog"
      className={`inline-flex items-center justify-center gap-2 shrink-0 whitespace-nowrap rounded-xl border min-h-[44px] min-w-[44px] px-3 sm:px-3.5 text-xs sm:text-[13px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1525A8] transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
        isOpen || isListening
          ? 'border-[#0D165E] bg-[#1525A8] text-[#F6F2DF] shadow-[0_6px_18px_-6px_rgba(13,22,94,0.42)]'
          : 'border-[#CFC7AB] bg-[#FBF8EC] text-[#1525A8] hover:border-[#1525A8] hover:bg-[#EFEAD5]'
      } ${className}`}
    >
      <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className={showLabelOnMobile ? 'inline' : 'hidden sm:inline'}>
        {isListening ? 'Listening' : 'Voice'}
      </span>
    </button>
  )
}

import { ShieldAlert } from 'lucide-react'

export function DisclaimerBanner() {
  return (
    <div
      role="note"
      aria-label="Clinical decision disclaimer"
      className="no-print border-b border-[#CFCBF2] bg-gradient-to-r from-[#ECEAF9]/95 via-[#F4F3FD]/95 to-[#E5E2FA]/95 px-4 py-2 text-xs text-primary-navy backdrop-blur-sm"
    >
      <div className="mx-auto flex max-w-7xl items-center justify-center gap-2 text-center font-medium">
        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-soft-lavender text-primary-navy">
          <ShieldAlert className="h-3.5 w-3.5" />
        </span>
        <span>
          AI-assisted, for clinician review, not a diagnosis. Synthetic patient data only.
        </span>
      </div>
    </div>
  )
}

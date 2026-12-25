import { ShieldAlert } from 'lucide-react'

export function DisclaimerBanner() {
  return (
    <div
      role="note"
      aria-label="Clinical decision disclaimer"
      className="no-print border-b border-[rgba(13,22,94,0.16)] bg-parchment px-4 py-2 text-xs text-ink"
    >
      <div className="mx-auto flex max-w-7xl items-center justify-center gap-2 text-center font-medium">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-cobalt" />
        <span>
          Clinician decision support only. Medistory does not diagnose or prescribe. Gaps are questions to verify.
        </span>
      </div>
    </div>
  )
}

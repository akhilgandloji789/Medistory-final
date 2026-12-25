import { Upload } from 'lucide-react'

export function AnatomyUnlockPrompt({ onUpload = null }) {
  return (
    <section
      className="rounded-[6px] bg-parchment-elevated p-5 text-ink hairline"
      data-testid="anatomy-unlock-prompt"
    >
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-cobalt">Anatomy locked</p>
      <h2 className="mt-2 font-display text-2xl leading-tight">Upload a report to open the personalized anatomy view</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted-slate">
        The human body figure and organ hotspot rings appear only after this patient has at least one uploaded and
        processed report. Gender, documented conditions, and medication-indicated salts are then read from that extracted
        record.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {onUpload ? (
          <button type="button" onClick={onUpload} className="btn-ios-primary min-h-[44px]">
            <Upload className="h-4 w-4" />
            Upload a report
          </button>
        ) : (
          <span className="inline-flex min-h-[44px] items-center gap-2 rounded-[4px] bg-cobalt px-4 text-sm font-semibold text-parchment">
            <Upload className="h-4 w-4" />
            Upload a processed report first
          </span>
        )}
      </div>
    </section>
  )
}

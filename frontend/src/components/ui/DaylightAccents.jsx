export function AmbientLavenderWaves() {
  return null
}

export function DaylightWaveBackdrop() {
  return null
}

export function BalanceRing({ percent = 0, label = 'Verified', caption = 'Evidence ratio' }) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)))
  const radius = 44
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference - (clamped / 100) * circumference

  return (
    <div className="relative inline-flex items-center justify-center">
      <svg width="116" height="116" viewBox="0 0 116 116" className="-rotate-90">
        <circle cx="58" cy="58" r={radius} fill="none" stroke="#ECE6CC" strokeWidth="10" />
        <circle
          cx="58"
          cy="58"
          r={radius}
          fill="none"
          stroke="#1525A8"
          strokeWidth="10"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeLinecap="butt"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-display text-3xl text-ink leading-none tabular-clinical">{clamped}%</span>
        <span className="mt-1 text-[11px] font-medium text-muted-slate">{label}</span>
        {caption && <span className="text-[10px] text-muted-slate/80">{caption}</span>}
      </div>
    </div>
  )
}

export function AmbientLavenderWaves() {
  return (
    <div
      aria-hidden="true"
      className="no-print pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      {/* Subtle architectural hairline border rules for editorial polish */}
      <div className="absolute inset-x-0 top-0 h-[3px] bg-[#1525A8]" />
    </div>
  )
}

export function DaylightWaveBackdrop({ variant = 'cream' }) {
  const isNavy = variant === 'navy'
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 600 180"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-full w-full opacity-60 select-none"
      preserveAspectRatio="none"
    >
      <path
        d="M0 156 L600 156"
        stroke={isNavy ? '#F6F2DF' : '#1525A8'}
        strokeWidth="0.6"
        opacity={isNavy ? '0.18' : '0.08'}
      />
      <path
        d="M0 132 L600 132"
        stroke={isNavy ? '#F6F2DF' : '#1525A8'}
        strokeWidth="0.5"
        opacity={isNavy ? '0.12' : '0.05'}
      />
    </svg>
  )
}

export function BalanceRing({ percent = 0, label = 'Verified', caption = 'Evidence ratio' }) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)))
  const radius = 44
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference - (clamped / 100) * circumference

  return (
    <div className="relative inline-flex items-center justify-center">
      <svg width="116" height="116" viewBox="0 0 116 116" className="-rotate-90">
        <circle
          cx="58"
          cy="58"
          r={radius}
          fill="none"
          stroke="var(--border-hairline, #E8E3CC)"
          strokeWidth="9"
        />
        <circle
          cx="58"
          cy="58"
          r={radius}
          fill="none"
          stroke="var(--ink-accent, #1525A8)"
          strokeWidth="9"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-display text-2xl font-bold tabular-nums text-primary-navy leading-none">
          {clamped}%
        </span>
        <span className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-muted-slate">{label}</span>
        {caption && <span className="text-[9px] text-muted-slate">{caption}</span>}
      </div>
    </div>
  )
}

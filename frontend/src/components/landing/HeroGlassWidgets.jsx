import { Check, FileCheck2, ShieldCheck } from 'lucide-react'

const GLASS_CARD_CLASS =
  'hero-glass-widget pointer-events-auto rounded-2xl border border-white/80 bg-[#FFFDF7]/60 backdrop-blur-xl shadow-[0_14px_38px_-14px_rgba(21,37,168,0.22),inset_0_1px_0_rgba(255,255,255,0.92)] transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none'

function RecordClarityCard({ hovered }) {
  const radius = 19
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference * (1 - 0.94)

  return (
    <div
      data-cursor="Verified"
      className={`${GLASS_CARD_CLASS} px-3.5 py-3 w-[166px] sm:w-[174px]`}
    >
      <div className="flex items-center justify-between mb-1.5">
        <span className="font-mono text-[9px] font-bold uppercase tracking-[0.14em] text-[#1525A8]">
          Record Clarity
        </span>
        <ShieldCheck className="h-3.5 w-3.5 text-[#1525A8]/80 shrink-0" />
      </div>
      <div className="flex items-center gap-2.5">
        <svg viewBox="0 0 48 48" className="h-11 w-11 shrink-0" aria-hidden="true">
          <circle
            cx="24"
            cy="24"
            r={radius}
            fill="none"
            stroke="#1525A8"
            strokeOpacity="0.14"
            strokeWidth="4.2"
          />
          <circle
            cx="24"
            cy="24"
            r={radius}
            fill="none"
            stroke="url(#clarity-ring-grad)"
            strokeWidth="4.2"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform="rotate(-90 24 24)"
          />
          <defs>
            <linearGradient id="clarity-ring-grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={hovered ? '#E11D48' : '#1525A8'} />
              <stop offset="100%" stopColor="#3B82F6" />
            </linearGradient>
          </defs>
          <text
            x="24"
            y="27"
            textAnchor="middle"
            className="fill-[#11163A] font-display text-[11px] font-bold tabular-nums"
          >
            94%
          </text>
        </svg>
        <div className="min-w-0 leading-tight">
          <p className="font-display text-xs font-bold text-[#11163A]">Source-Cited</p>
          <p className="text-[10px] text-[#535775] mt-0.5">All pages indexed</p>
        </div>
      </div>
    </div>
  )
}

function LiveEcgCard({ hovered, reducedMotion }) {
  return (
    <div
      data-cursor="Signal"
      className={`${GLASS_CARD_CLASS} px-3.5 py-2.5 w-[178px] sm:w-[190px]`}
    >
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="font-mono text-[9px] font-bold uppercase tracking-[0.14em] text-[#535775]">
          Lead II · Trend
        </span>
        <span
          className={`font-mono text-[10px] font-bold tabular-nums ${
            hovered ? 'text-[#E11D48]' : 'text-[#1525A8]'
          }`}
        >
          72 BPM
        </span>
      </div>

      <svg
        viewBox="0 0 164 36"
        className="w-full h-8 overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="ecg-stroke-grad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#1525A8" stopOpacity="0.2" />
            <stop offset="55%" stopColor={hovered ? '#E11D48' : '#1D4ED8'} stopOpacity="1" />
            <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.85" />
          </linearGradient>
        </defs>
        <path
          d="M2,21 L26,21 L34,21 L39,16 L44,21 L52,21 L56,25 L62,5 L68,31 L73,21 L84,21 C89,14 96,14 101,21 L120,21 L126,24 L132,7 L137,29 L142,21 L162,21"
          fill="none"
          stroke="url(#ecg-stroke-grad)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={
            reducedMotion
              ? ''
              : 'transition-opacity duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]'
          }
          style={{
            opacity: hovered ? 1 : 0.88,
          }}
        />
        <circle
          cx="132"
          cy="7"
          r={hovered ? 3.2 : 2.6}
          fill={hovered ? '#E11D48' : '#1525A8'}
        />
      </svg>

      <div className="mt-1 flex items-center justify-between text-[10px] text-[#535775]">
        <span>HbA1c Trend</span>
        <span className="font-mono font-bold text-[#11163A] tabular-nums">6.4% ↓</span>
      </div>
    </div>
  )
}

function VerifiedMedsCard() {
  const meds = [
    { name: 'Atorvastatin 20 mg', note: 'Verified · Nocte' },
    { name: 'Metformin 500 mg', note: 'Verified · BID' },
  ]

  return (
    <div
      data-cursor="Formulary"
      className={`${GLASS_CARD_CLASS} px-3.5 py-2.5 w-[184px] sm:w-[196px]`}
    >
      <p className="font-mono text-[9px] font-bold uppercase tracking-[0.14em] text-[#535775] mb-1.5">
        Verified Meds
      </p>
      <ul className="space-y-1.5">
        {meds.map((med) => (
          <li key={med.name} className="flex items-start gap-2">
            <span className="mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-[#1525A8] text-[#F6F2DF]">
              <Check className="h-2.5 w-2.5 stroke-[2.8]" />
            </span>
            <div className="min-w-0 leading-tight">
              <p className="text-[11px] font-semibold text-[#11163A] truncate">{med.name}</p>
              <p className="text-[9.5px] text-[#535775]">{med.note}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

function CitedBriefCard() {
  return (
    <div
      data-cursor="Brief"
      className={`${GLASS_CARD_CLASS} px-3.5 py-2.5 w-[176px] sm:w-[186px]`}
    >
      <div className="flex items-center gap-2 mb-1">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#E11D48]/12 text-[#BE123C]">
          <FileCheck2 className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 leading-tight">
          <p className="font-display text-[11px] font-bold text-[#11163A]">5-Min Cited Brief</p>
          <p className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#535775]">
            p.1–4 Referenced
          </p>
        </div>
      </div>
      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1525A8]/12">
        <div
          className="h-full w-4/5 rounded-full"
          style={{
            background: 'linear-gradient(90deg, #1525A8 0%, #3B82F6 60%, #E11D48 100%)',
          }}
        />
      </div>
      <p className="mt-1 flex items-center justify-between text-[9.5px] text-[#535775]">
        <span>20s Audio Ready</span>
        <span className="font-mono font-bold text-[#1525A8]">0 conflicts</span>
      </p>
    </div>
  )
}

/**
 * Frosted glassmorphic Medistory micro-widgets orbiting the 3D translucent glass heart.
 * - Desktop (`variant="desktop-orbit"`): positioned cleanly around the heart periphery
 *   with smooth GPU translate3d parallax.
 * - Mobile (`variant="mobile-grid"`): compact balanced 2-column grid underneath the heart.
 */
export function HeroGlassWidgets({
  variant = 'desktop-orbit',
  hovered = false,
  reducedMotion = false,
}) {
  if (variant === 'mobile-grid') {
    return (
      <div
        aria-label="Clinical platform highlights"
        className="grid grid-cols-2 gap-3 lg:hidden pt-3"
      >
        <div className="flex justify-center [&>div]:w-full">
          <RecordClarityCard hovered={hovered} />
        </div>
        <div className="flex justify-center [&>div]:w-full">
          <LiveEcgCard hovered={hovered} reducedMotion={reducedMotion} />
        </div>
        <div className="flex justify-center [&>div]:w-full">
          <VerifiedMedsCard />
        </div>
        <div className="flex justify-center [&>div]:w-full">
          <CitedBriefCard />
        </div>
      </div>
    )
  }

  const shift = (depthX, depthY) =>
    reducedMotion
      ? undefined
      : {
          transform: `translate3d(calc(var(--px, 0) * ${depthX}px), calc(var(--py, 0) * ${depthY}px), 0)`,
        }

  return (
    <div
      aria-label="Clinical platform highlights"
      className="pointer-events-none hidden lg:block absolute inset-0 z-20"
    >
      {/* Top-Left Orbit: Record Clarity Ring */}
      <div className="absolute -left-12 top-5 will-change-transform" style={shift(-12, -9)}>
        <RecordClarityCard hovered={hovered} />
      </div>

      {/* Top-Right Orbit: Live ECG & HbA1c Sparkline */}
      <div className="absolute -right-12 top-16 will-change-transform" style={shift(14, -10)}>
        <LiveEcgCard hovered={hovered} reducedMotion={reducedMotion} />
      </div>

      {/* Bottom-Left Orbit: Verified Meds */}
      <div className="absolute -left-14 bottom-14 will-change-transform" style={shift(-10, 12)}>
        <VerifiedMedsCard />
      </div>

      {/* Bottom-Right Orbit: 5-Min Cited Brief */}
      <div className="absolute -right-10 bottom-6 will-change-transform" style={shift(12, 10)}>
        <CitedBriefCard />
      </div>
    </div>
  )
}

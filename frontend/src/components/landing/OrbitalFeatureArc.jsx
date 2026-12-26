import { useLayoutEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import {
  Camera,
  Clock,
  FileUp,
  ShieldCheck,
} from 'lucide-react'
import {
  computeOrbitalCardPose,
  getOrbitalApexIndex,
} from '../../lib/orbitalArc'

gsap.registerPlugin(ScrollTrigger)

const ORBITAL_FEATURES = [
  {
    id: 'upload',
    index: '01',
    kicker: 'Intake',
    icon: FileUp,
    title: 'Camera Capture & File Upload',
    description:
      'Snap prescriptions live with your camera or upload medical PDFs and MedistoryID QR images with graceful file fallback.',
    meta: 'PDF · JPG · PNG · Camera fallback',
  },
  {
    id: 'brief',
    index: '02',
    kicker: 'Review',
    icon: Clock,
    title: '20-Second Clinical Brief',
    description:
      'Step through overview, medications, allergy conflicts, and missing follow-ups with Play, Pause, Resume, and Stop controls.',
    meta: 'Fixed 20s pacing · 4 guided chapters',
  },
  {
    id: 'anatomy',
    index: '03',
    kicker: 'Gated Atlas',
    icon: Camera,
    title: 'Report-Driven Patient Views',
    description:
      'Each patient’s personalized clinical view and anatomical findings unlock strictly after a medical report is uploaded and processed.',
    meta: 'Documented vs. medication-indicated',
  },
  {
    id: 'citations',
    index: '04',
    kicker: 'Verification',
    icon: ShieldCheck,
    title: 'Role-Based Access & Citations',
    description:
      'Every clinical statement links back to its original document page inside consent-gated Patient, Doctor, and Admin workspaces.',
    meta: 'Patient · Doctor · Admin portals',
  },
]

export function OrbitalFeatureArc({
  reducedMotion = false,
  onScrollToTarget = null,
}) {
  const sectionRef = useRef(null)
  const stageRef = useRef(null)
  const cardRefs = useRef([])
  const arcTrackRef = useRef(null)
  const scrollTriggerRef = useRef(null)
  const [activeIndex, setActiveIndex] = useState(0)

  const applyOrbitProgress = (progress) => {
    const stageWidth = stageRef.current?.clientWidth || window.innerWidth
    const isMobile = stageWidth < 640
    // Scale orbital radius smoothly across laptop, tablet, and phone viewports
    const radiusX = isMobile
      ? Math.max(250, stageWidth * 0.88)
      : Math.max(400, Math.min(620, stageWidth * 0.52))
    const radiusY = isMobile
      ? 110
      : Math.max(120, Math.min(200, stageWidth * 0.16))
    const spacing = isMobile ? 0.92 : 0.84

    const total = ORBITAL_FEATURES.length
    for (let i = 0; i < total; i += 1) {
      const el = cardRefs.current[i]
      if (!el) continue
      const pose = computeOrbitalCardPose({
        index: i,
        total,
        progress,
        radiusX,
        radiusY,
        spacing,
      })
      el.style.transform = `translate3d(-50%, -50%, 0) translate3d(${pose.x}px, ${pose.y}px, 0) perspective(1200px) rotateY(${pose.rotateY}deg) rotateZ(${pose.rotateZ}deg) scale(${pose.scale})`
      el.style.opacity = String(pose.opacity)
      el.style.zIndex = String(pose.zIndex)
      el.dataset.apex = pose.isApex ? 'true' : 'false'
    }

    if (arcTrackRef.current) {
      arcTrackRef.current.style.transform = `scaleX(${Math.max(0.06, progress).toFixed(4)}) translateZ(0)`
    }

    const idx = getOrbitalApexIndex(progress, total)
    setActiveIndex((prev) => (prev === idx ? prev : idx))
  }

  useLayoutEffect(() => {
    if (reducedMotion) return undefined
    const section = sectionRef.current
    const stage = stageRef.current
    if (!section || !stage) return undefined

    const ctx = gsap.context(() => {
      // Seed exact left -> apex -> right orbital starting frame immediately
      applyOrbitProgress(0)

      scrollTriggerRef.current = ScrollTrigger.create({
        trigger: section,
        pin: stage,
        start: 'top top',
        end: '+=155%',
        scrub: true,
        anticipatePin: 1,
        invalidateOnRefresh: true,
        onUpdate: (self) => applyOrbitProgress(self.progress),
        onRefresh: (self) => applyOrbitProgress(self.progress),
      })
    }, sectionRef)

    return () => {
      scrollTriggerRef.current = null
      ctx.revert()
    }
  }, [reducedMotion]) // eslint-disable-line react-hooks/exhaustive-deps

  const jumpToCard = (idx) => {
    setActiveIndex(idx)
    const st = scrollTriggerRef.current
    if (!st) return
    const progress = ORBITAL_FEATURES.length <= 1 ? 0 : idx / (ORBITAL_FEATURES.length - 1)
    const y = st.start + (st.end - st.start) * progress
    if (onScrollToTarget) {
      onScrollToTarget(y, { offset: 0, duration: 0.72 })
    } else {
      window.scrollTo({ top: y, behavior: 'smooth' })
    }
  }

  // Accessible static grid fallback under prefers-reduced-motion: reduce
  if (reducedMotion) {
    return (
      <section
        id="features"
        data-testid="orbital-feature-arc"
        data-reduced-motion="true"
        aria-labelledby="orbital-heading"
        className="scroll-mt-20 mx-auto max-w-6xl px-4 sm:px-6 py-16 sm:py-20 border-b border-[#DCD5B9]"
      >
        <div className="mb-10 max-w-2xl space-y-2">
          <p className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-[#535775]">
            Core Capabilities
          </p>
          <h2
            id="orbital-heading"
            className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#1525A8] text-balance"
          >
            Designed for clarity, accessibility, and trust
          </h2>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          {ORBITAL_FEATURES.map((feat) => {
            const Icon = feat.icon
            return (
              <article key={feat.id} className="daylight-card p-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#D4CCB0] bg-[#EFEAD5] text-[#1525A8]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="font-mono text-[11px] font-bold text-[#535775] tabular-nums">
                    {feat.index}
                  </span>
                </div>
                <h3 className="font-display text-lg font-bold text-[#1525A8]">
                  {feat.title}
                </h3>
                <p className="text-sm text-[#535775] leading-relaxed">
                  {feat.description}
                </p>
                <p className="font-mono text-[11px] text-[#535775]">{feat.meta}</p>
              </article>
            )
          })}
        </div>
      </section>
    )
  }

  return (
    <section
      ref={sectionRef}
      id="features"
      data-testid="orbital-feature-arc"
      data-active-index={activeIndex}
      aria-labelledby="orbital-heading"
      className="relative scroll-mt-20 border-b border-[#DCD5B9] overflow-x-clip"
    >
      <div
        ref={stageRef}
        className="relative min-h-[100svh] w-full flex flex-col justify-center overflow-hidden"
      >
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 pt-20 pb-8 flex flex-col justify-between gap-6">
          {/* Heading + Orbital Index Switcher */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="max-w-xl space-y-1.5">
              <p className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-[#535775]">
                Core Capabilities · Scroll the Arc
              </p>
              <h2
                id="orbital-heading"
                className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#1525A8] text-balance"
              >
                Designed for clarity, accessibility, and trust
              </h2>
            </div>

            <div
              role="tablist"
              aria-label="Orbital capability cards"
              className="flex flex-wrap items-center gap-1.5 shrink-0"
            >
              {ORBITAL_FEATURES.map((feat, idx) => {
                const isActive = idx === activeIndex
                return (
                  <button
                    key={feat.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    data-cursor="Focus"
                    onClick={() => jumpToCard(idx)}
                    className={`rounded-xl px-3 py-2 min-h-[38px] font-mono text-xs font-semibold whitespace-nowrap border ${
                      isActive
                        ? 'border-[#1525A8] bg-[#1525A8] text-[#F6F2DF]'
                        : 'border-[#D4CCB0] bg-[#FFFDF5] text-[#11163A] hover:border-[#1525A8]/60'
                    }`}
                  >
                    {feat.index}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Orbital Stage Canvas */}
          <div className="relative h-[380px] sm:h-[420px] w-full">
            {/* Architectural dashed circular guide curve */}
            <svg
              aria-hidden="true"
              viewBox="0 0 1200 420"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <path
                d="M -60 360 Q 600 10 1260 360"
                fill="none"
                stroke="#1525A8"
                strokeOpacity="0.16"
                strokeWidth="1.5"
                strokeDasharray="6 6"
              />
              <circle
                cx="600"
                cy="185"
                r="4"
                fill="#1525A8"
                fillOpacity="0.32"
              />
            </svg>

            {/* Orbital Cards moving smoothly LEFT -> APEX -> RIGHT */}
            {ORBITAL_FEATURES.map((feat, idx) => {
              const Icon = feat.icon
              return (
                <article
                  key={feat.id}
                  ref={(el) => {
                    cardRefs.current[idx] = el
                  }}
                  data-testid={`orbital-card-${feat.id}`}
                  data-apex={idx === 0 ? 'true' : 'false'}
                  onClick={() => jumpToCard(idx)}
                  data-cursor={idx === activeIndex ? 'Active' : 'Center'}
                  className="absolute left-1/2 top-1/2 w-[min(82vw,310px)] sm:w-[400px] rounded-[24px] border border-[#CFC7AB] bg-[#FFFDF5] p-5 sm:p-8 shadow-[0_24px_56px_-22px_rgba(17,22,58,0.22),0_4px_12px_-4px_rgba(21,37,168,0.08)] cursor-pointer will-change-transform select-none"
                  style={{
                    transform: 'translate3d(-50%, -50%, 0)',
                  }}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="inline-flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl border border-[#D4CCB0] bg-[#EFEAD5] text-[#1525A8]">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="font-mono text-[11px] sm:text-xs font-bold tabular-nums text-[#535775] whitespace-nowrap">
                      {feat.index} · {feat.kicker}
                    </span>
                  </div>

                  <h3 className="mt-4 sm:mt-5 font-display text-lg sm:text-2xl font-bold tracking-tight text-[#1525A8] text-balance">
                    {feat.title}
                  </h3>

                  <p className="mt-2 sm:mt-2.5 text-sm sm:text-[15px] text-[#535775] leading-relaxed">
                    {feat.description}
                  </p>

                  <div className="mt-4 sm:mt-5 pt-3 border-t border-[#E8E3CC] flex items-center justify-between gap-3 text-[11px] font-mono text-[#535775]">
                    <span className="truncate">{feat.meta}</span>
                    <span className="font-bold text-[#1525A8] whitespace-nowrap shrink-0 tabular-nums">
                      {idx + 1} / {ORBITAL_FEATURES.length}
                    </span>
                  </div>
                </article>
              )
            })}
          </div>

          {/* Hairline progress bar */}
          <div className="flex items-center gap-4">
            <span className="font-mono text-[11px] tabular-nums text-[#535775] shrink-0">
              {ORBITAL_FEATURES[activeIndex]?.index} / 0{ORBITAL_FEATURES.length}
            </span>
            <div
              aria-hidden="true"
              className="h-[2px] flex-1 rounded-full bg-[#1525A8]/15 overflow-hidden"
            >
              <div
                ref={arcTrackRef}
                className="h-full w-full bg-[#1525A8] origin-left will-change-transform"
                style={{ transform: 'scaleX(0.06) translateZ(0)' }}
              />
            </div>
            <span className="text-xs font-medium text-[#535775] whitespace-nowrap">
              Left → Apex → Right
            </span>
          </div>
        </div>
      </div>
    </section>
  )
}

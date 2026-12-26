import { useCallback, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, Upload } from 'lucide-react'
import { MedistoryLogo } from '../components/ui/MedistoryLogo'
import { VoiceTriggerButton } from '../components/ui/VoiceTriggerButton'
import { ThemeToggleButton } from '../components/ui/ThemeToggleButton'
import { useVoiceAgent } from '../context/VoiceAgentContext'
import { ScrollProgressHairline } from '../components/landing/ScrollProgressHairline'
import { HeroHeartAccent } from '../components/landing/HeroHeartAccent'
import { HeroGlassWidgets } from '../components/landing/HeroGlassWidgets'
import { OrbitalFeatureArc } from '../components/landing/OrbitalFeatureArc'
import { ClinicalStoryChapter } from '../components/landing/ClinicalStoryChapter'
import { RevealOnScroll } from '../components/landing/RevealOnScroll'
import {
  useLandingLenis,
  usePrefersReducedMotion,
} from '../hooks/useLandingLenis'

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Sign in by role',
    detail: 'Choose Patient, Doctor, or Admin access on the Sign In page to enter your workspace.',
  },
  {
    step: '02',
    title: 'Upload or capture a report',
    detail: 'Attach medical PDFs or take a clear prescription photo using Camera Capture.',
  },
  {
    step: '03',
    title: 'Review verified clinical insights',
    detail: 'Explore the 20-second brief, timeline, conflicts, and report-backed anatomy inside the patient chart.',
  },
]

export function LandingPage() {
  const reducedMotion = usePrefersReducedMotion()
  const { isOpen: voiceOpen } = useVoiceAgent()
  const [modalOpen, setModalOpen] = useState(false)
  const [heartHovered, setHeartHovered] = useState(false)
  const heroStageRef = useRef(null)
  const { scrollTo } = useLandingLenis({ paused: modalOpen, reducedMotion })

  const handleAnchor = useCallback(
    (e, selector) => {
      e.preventDefault()
      scrollTo(selector)
    },
    [scrollTo]
  )

  const handleHeroPointerMove = useCallback(
    (e) => {
      if (reducedMotion || !heroStageRef.current) return
      const rect = e.currentTarget.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1
      heroStageRef.current.style.setProperty('--px', nx.toFixed(3))
      heroStageRef.current.style.setProperty('--py', ny.toFixed(3))
    },
    [reducedMotion]
  )

  const handleHeroPointerLeave = useCallback(() => {
    if (!heroStageRef.current) return
    heroStageRef.current.style.setProperty('--px', '0')
    heroStageRef.current.style.setProperty('--py', '0')
  }, [])

  return (
    <div className="relative z-10 min-h-screen text-[#11163A] flex flex-col">
      {/* Sleek 2px Royal Ultramarine Scroll Progress Hairline */}
      <ScrollProgressHairline />

      {/* Clean Editorial Top Navigation (3-zone contract, single-line links) */}
      <header className="sticky top-0 z-30 border-b border-[#DCD5B9] bg-[#F6F2DF]/95 backdrop-blur-sm">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <Link to="/" data-cursor="Home" className="shrink-0 whitespace-nowrap">
            <MedistoryLogo size="sm" />
          </Link>

          <nav
            aria-label="Primary navigation"
            aria-hidden={voiceOpen || undefined}
            className={`hidden md:flex items-center gap-6 text-sm font-medium text-[#11163A] transition-opacity duration-150 motion-reduce:transition-none ${
              voiceOpen ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
            <a
              href="#story-chapter"
              data-cursor="Scroll"
              onClick={(e) => handleAnchor(e, '#story-chapter')}
              className="hover:text-[#1525A8] whitespace-nowrap shrink-0"
            >
              Walkthrough
            </a>
            <a
              href="#workflow"
              data-cursor="View"
              onClick={(e) => handleAnchor(e, '#workflow')}
              className="hover:text-[#1525A8] whitespace-nowrap shrink-0"
            >
              Upload Flow
            </a>
            <a
              href="#features"
              data-cursor="View"
              onClick={(e) => handleAnchor(e, '#features')}
              className="hover:text-[#1525A8] whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <VoiceTriggerButton />
            <ThemeToggleButton />
            <Link
              to="/signin"
              data-cursor="Sign in"
              className="btn-ios-primary px-4 sm:px-5 min-h-[44px] text-xs sm:text-sm shrink-0 whitespace-nowrap"
            >
              Sign In
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Opening Hero Fold — atmospheric editorial canvas + pure-code 3D glass heart & frosted clinical micro-widgets */}
        <section
          onPointerMove={handleHeroPointerMove}
          onPointerLeave={handleHeroPointerLeave}
          className="relative overflow-x-clip border-b border-[#DCD5B9]"
        >
          {/* Soft atmospheric ambient depth (Royal Ultramarine + icy cobalt + warm ruby bloom over Butter-Cream) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(60% 72% at 72% 44%, rgba(59,130,246,0.16) 0%, rgba(225,29,72,0.10) 36%, rgba(246,242,223,0) 72%), radial-gradient(48% 58% at 18% 22%, rgba(21,37,168,0.09) 0%, rgba(246,242,223,0) 70%), radial-gradient(42% 48% at 88% 82%, rgba(21,37,168,0.10) 0%, rgba(246,242,223,0) 68%)',
            }}
          />

          <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 pt-8 sm:pt-12 lg:pt-14 pb-10 sm:pb-12 min-h-[calc(100svh-64px)] flex flex-col justify-between">
            <div className="grid gap-8 lg:gap-6 lg:grid-cols-12 items-center my-auto">
              {/* Left Monumental Editorial Typography & Primary CTAs */}
              <div className="lg:col-span-6 relative z-20 max-w-xl space-y-5 sm:space-y-6">
                <p className="hero-enter-d1 font-mono text-xs font-bold uppercase tracking-[0.18em] text-[#1525A8]">
                  Evidence-First Clinical History
                </p>
                <h1 className="hero-enter-d2 font-display text-4xl sm:text-5xl lg:text-[62px] font-bold tracking-[-0.032em] leading-[1.03] text-[#1525A8] text-balance">
                  See what matters most in every medical record.
                </h1>
                <p className="hero-enter-d3 text-base sm:text-lg text-[#4B5172] leading-relaxed max-w-lg">
                  Connect scattered medical PDFs and captured prescriptions into a verified timeline, surface record conflicts with source citations, and review a focused 20-second clinical brief.
                </p>
                <div className="hero-enter-d4 flex flex-wrap items-center gap-3 pt-1">
                  <Link
                    to="/signin"
                    data-cursor="Sign in"
                    className="btn-ios-primary px-6 sm:px-7 py-3 min-h-[46px] text-sm sm:text-base"
                  >
                    <Upload className="h-4 w-4 shrink-0" />
                    Upload Report / Sign In
                  </Link>
                  <a
                    href="#story-chapter"
                    data-cursor="Scroll"
                    onClick={(e) => handleAnchor(e, '#story-chapter')}
                    className="btn-ios-secondary px-5 sm:px-6 py-3 min-h-[46px] text-sm sm:text-base"
                  >
                    See How It Works
                    <ArrowDown className="h-4 w-4 shrink-0" />
                  </a>
                </div>
              </div>

              {/* Right Pure-Code 3D Glass & Crimson Heart + Orbiting Frosted Clinical Micro-Widgets */}
              <div className="lg:col-span-6 hero-enter-d3 relative flex flex-col items-center justify-center lg:px-10">
                <div ref={heroStageRef} className="relative w-full max-w-[560px] flex items-center justify-center">
                  <HeroHeartAccent
                    reducedMotion={reducedMotion}
                    onHoverChange={setHeartHovered}
                  />
                  <HeroGlassWidgets
                    variant="desktop-orbit"
                    hovered={heartHovered}
                    reducedMotion={reducedMotion}
                  />
                </div>

                {/* Balanced 2-column widget grid underneath the heart on mobile/tablet */}
                <div className="w-full max-w-md">
                  <HeroGlassWidgets
                    variant="mobile-grid"
                    hovered={heartHovered}
                    reducedMotion={reducedMotion}
                  />
                </div>
              </div>
            </div>

            <div className="hero-enter-d4 pt-8 mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[#DCD5B9]/75 text-xs text-[#535775]">
              <span>
                Paper Intake · 253k Formulary Snap · Conflict Detection · 5-Minute Cited Brief
              </span>
              <a
                href="#story-chapter"
                onClick={(e) => handleAnchor(e, '#story-chapter')}
                data-cursor="Scroll"
                className="inline-flex items-center gap-1.5 font-semibold text-[#1525A8] hover:underline whitespace-nowrap"
              >
                Scroll to explore
                <ArrowDown className="h-3.5 w-3.5 shrink-0" />
              </a>
            </div>
          </div>
        </section>

        {/* Orbital Hero Feature Cards — left-to-right arc scrub (static grid under reduced motion) */}
        <OrbitalFeatureArc
          reducedMotion={reducedMotion}
          onScrollToTarget={scrollTo}
        />

        {/* Pinned 4-Step Linear-Scrubbed Clinical Transformation Story (~280vh) */}
        <ClinicalStoryChapter
          reducedMotion={reducedMotion}
          onScrollToTarget={scrollTo}
          onModalStateChange={setModalOpen}
        />

        {/* Clear Upload Report / Sign In Workflow — once-only reveal */}
        <section
          id="workflow"
          className="scroll-mt-20 mx-auto max-w-6xl px-4 sm:px-6 py-16 sm:py-20 border-b border-[#DCD5B9]"
        >
          <RevealOnScroll>
            <div className="mb-8 max-w-2xl space-y-2">
              <p className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-[#535775]">
                Upload Report Flow
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#1525A8] text-balance">
                From uploaded records to personalized clinical review
              </h2>
            </div>

            <div className="grid gap-5 md:grid-cols-3">
              {WORKFLOW_STEPS.map((item, idx) => (
                <RevealOnScroll key={item.step} delayMs={idx * 60}>
                  <article className="daylight-card h-full p-6 space-y-2.5">
                    <span className="font-mono text-xs font-bold tracking-[0.14em] text-[#1525A8] tabular-nums">
                      Step {item.step}
                    </span>
                    <h3 className="font-display text-lg font-bold text-[#11163A]">
                      {item.title}
                    </h3>
                    <p className="text-sm text-[#535775] leading-relaxed">
                      {item.detail}
                    </p>
                  </article>
                </RevealOnScroll>
              ))}
            </div>
          </RevealOnScroll>
        </section>
      </main>

      <footer className="border-t border-[#DCD5B9] bg-[#EFEAD5]/60">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[#535775]">
          <span>MEDISTORY AI — Evidence-first clinical history review. Not a medical diagnosis.</span>
          <Link
            to="/signin"
            data-cursor="Sign in"
            className="font-semibold text-[#1525A8] hover:underline whitespace-nowrap"
          >
            Upload Report / Sign In
          </Link>
        </div>
      </footer>
    </div>
  )
}

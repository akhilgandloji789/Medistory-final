import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  ExternalLink,
  FileText,
  ScanLine,
  X,
} from 'lucide-react'
import {
  STORY_CITATIONS,
  STORY_STEPS,
  getStoryStepIndex,
} from '../../lib/storyScroll'

gsap.registerPlugin(ScrollTrigger)

/**
 * Reusable realistic paper stack visual (used in both pinned desktop/mobile story and static reduced-motion fallback).
 */
function PaperStackArt({
  ocrBoxRefs,
  scanBeamRef,
  paperGroupRef,
  rxSheetRef,
  labSheetRef,
  missingDoseResolved,
  onToggleMissingDose,
  staticMode = false,
  showOcrStatic = false,
}) {
  const boxStyle = { opacity: showOcrStatic ? 1 : 0 }

  return (
    <div
      ref={paperGroupRef}
      className="relative w-full max-w-[490px] mx-auto"
      style={{
        transformStyle: 'preserve-3d',
        transform: staticMode
          ? 'perspective(1200px) rotateX(0deg) rotateY(0deg)'
          : 'perspective(1200px) rotateX(8deg) rotateY(-10deg) translate3d(0, 0, 0)',
      }}
    >
      {/* Underlying Lab PDF sheet */}
      <div
        ref={labSheetRef}
        className="relative rounded-2xl border border-[#D4CCB0] bg-[#FAF6E6] p-4 sm:p-5 shadow-[0_18px_40px_-20px_rgba(17,22,58,0.28)]"
        style={{
          transform: staticMode
            ? undefined
            : 'translate3d(20px, 18px, -24px) rotateZ(2.5deg)',
        }}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#DCD5B9] pb-2.5">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#535775]">
              Apollo Diagnostics · Lab Report
            </p>
            <p className="text-xs font-semibold text-[#11163A] mt-0.5">
              Raghavendra Rao · 58 / M
            </p>
          </div>
          <span className="font-mono text-[10px] tabular-nums text-[#535775]">
            12 Nov 2023
          </span>
        </div>

        <div className="mt-3 space-y-2 text-[11px] font-mono tabular-nums text-[#11163A]">
          <div className="flex items-center justify-between py-1 border-b border-dashed border-[#DCD5B9]">
            <span className="text-[#535775]">HbA1c (HPLC)</span>
            <span className="font-bold text-[#B91C1C]">9.1 %</span>
          </div>
          <div className="flex items-center justify-between py-1 border-b border-dashed border-[#DCD5B9]">
            <span className="text-[#535775]">Fasting Glucose</span>
            <span className="font-semibold">184 mg/dL</span>
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-[#535775]">eGFR</span>
            <span className="font-semibold">68 mL/min</span>
          </div>
        </div>
      </div>

      {/* Foreground Scanned Indian Clinic Rx Slip */}
      <div
        ref={rxSheetRef}
        className="relative -mt-20 sm:-mt-24 mr-4 sm:mr-8 rounded-2xl border border-[#CFC7AB] bg-[#FFFDF5] p-4 sm:p-5 shadow-[0_24px_54px_-22px_rgba(17,22,58,0.34)] overflow-hidden"
        style={{
          backgroundImage:
            'repeating-linear-gradient(to bottom, transparent 0px, transparent 31px, rgba(21,37,168,0.045) 32px)',
        }}
      >
        {/* Clinic Letterhead */}
        <div className="flex items-start justify-between gap-2 border-b border-[#1525A8]/25 pb-2.5">
          <div>
            <p className="font-display text-xs sm:text-sm font-bold text-[#1525A8] leading-tight">
              Sri Venkateswara Clinic
            </p>
            <p className="text-[10px] text-[#535775]">
              Diabetes &amp; Heart Care · Hyderabad · Reg. TS-14829
            </p>
          </div>
          <div className="text-right shrink-0">
            <p className="font-mono text-[10px] tabular-nums font-semibold text-[#11163A]">
              18 Jan 2025
            </p>
            <p className="text-[10px] text-[#535775]">Dr. S. K. Rao, MD</p>
          </div>
        </div>

        {/* Handwritten-feel Rx body with pixel-locked per-line OCR bounding boxes */}
        <div className="relative mt-3 space-y-2">
          {/* Scan beam (GPU translateY only) */}
          <div
            ref={scanBeamRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[2px] bg-[#1525A8] shadow-[0_0_16px_2px_rgba(21,37,168,0.55)] will-change-transform"
            style={{
              opacity: showOcrStatic ? 0.35 : 0,
              transform: showOcrStatic
                ? 'translate3d(0, 68px, 0)'
                : 'translate3d(0, 0, 0)',
            }}
          />

          {/* Line 1: Tab. Amaryl 1-0-0 */}
          <div className="relative rounded-lg px-2 py-1.5 flex items-center justify-between gap-2">
            <div
              ref={(el) => {
                if (ocrBoxRefs) ocrBoxRefs.current[0] = el
              }}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-lg border-2 border-[#1525A8] bg-[#1525A8]/5"
              style={boxStyle}
            />
            <span className="relative font-serif italic text-sm sm:text-[15px] text-[#1E2952] leading-tight whitespace-nowrap">
              Rx &nbsp;Tab. Amaryl 1-0-0
            </span>
            <span
              ref={(el) => {
                if (ocrBoxRefs) ocrBoxRefs.current[1] = el
              }}
              style={boxStyle}
              className="relative shrink-0 font-mono text-[9px] font-bold uppercase tracking-wider text-[#1525A8] bg-[#FFFDF5] px-1.5 py-0.5 rounded border border-[#1525A8]/30 whitespace-nowrap"
            >
              Glimepiride · 253k
            </span>
          </div>

          {/* Line 2: Tab. Glycomet 500 — (missing dose flagged as null) */}
          <div className="relative rounded-lg px-2 py-1.5 flex items-center justify-between gap-2">
            <div
              ref={(el) => {
                if (ocrBoxRefs) ocrBoxRefs.current[2] = el
              }}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-lg border-2 border-dashed border-[#B45309] bg-[#D97706]/10"
              style={boxStyle}
            />
            <span className="relative font-serif italic text-sm sm:text-[15px] text-[#1E2952] leading-tight whitespace-nowrap">
              Tab. Glycomet 500 —
            </span>
            <span
              ref={(el) => {
                if (ocrBoxRefs) ocrBoxRefs.current[5] = el
              }}
              style={boxStyle}
              className="relative shrink-0 font-mono text-[9px] font-bold uppercase tracking-wider text-[#B45309] bg-[#FFFDF5] px-1.5 py-0.5 rounded border border-[#B45309]/40 whitespace-nowrap"
            >
              {missingDoseResolved ? 'set: 1-0-1' : 'freq: null'}
            </span>
          </div>

          {/* Line 3: Tab. Telma 40 OD */}
          <div className="rounded-lg px-2 py-1.5 flex items-center justify-between gap-2">
            <span className="font-serif italic text-sm sm:text-[15px] text-[#1E2952] leading-tight whitespace-nowrap">
              Tab. Telma 40 OD
            </span>
            <span className="font-mono text-[10px] text-[#535775] shrink-0">
              morning
            </span>
          </div>

          {/* Line 4: Vitals & HbA1c */}
          <div className="relative mt-1 rounded-lg px-2 py-1.5 border-t border-dashed border-[#DCD5B9] flex items-center justify-between gap-2">
            <div
              ref={(el) => {
                if (ocrBoxRefs) ocrBoxRefs.current[3] = el
              }}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-lg border-2 border-[#1525A8] bg-[#1525A8]/5"
              style={boxStyle}
            />
            <span className="relative font-mono text-[11px] tabular-nums text-[#11163A] whitespace-nowrap">
              BP 142/88 · <strong className="text-[#B91C1C]">HbA1c 9.1%</strong>
            </span>
            <span
              ref={(el) => {
                if (ocrBoxRefs) ocrBoxRefs.current[4] = el
              }}
              style={boxStyle}
              className="relative shrink-0 font-mono text-[9px] font-bold uppercase tracking-wider text-[#1525A8] bg-[#FFFDF5] px-1.5 py-0.5 rounded border border-[#1525A8]/30 whitespace-nowrap"
            >
              LOINC 4548-4
            </span>
          </div>
        </div>

        {/* Interactive clinician tap confirmation for the missing dose */}
        <div className="mt-3 pt-2.5 border-t border-[#E8E3CC] flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-[#535775]">
            Missing dose:{' '}
            <strong className={missingDoseResolved ? 'text-[#1525A8]' : 'text-[#B45309]'}>
              {missingDoseResolved ? 'Confirmed 1-0-1' : 'null (awaiting tap)'}
            </strong>
          </span>
          <button
            type="button"
            onClick={onToggleMissingDose}
            data-cursor={missingDoseResolved ? 'Reset' : 'Confirm'}
            className="inline-flex items-center gap-1 rounded-lg border border-[#D4CCB0] bg-[#EFEAD5] px-2.5 py-1 min-h-[32px] text-[11px] font-semibold text-[#1525A8] hover:bg-[#E5DEC3] focus-visible:outline-2"
          >
            {missingDoseResolved ? (
              <>Reset to null</>
            ) : (
              <>
                <Check className="h-3 w-3 shrink-0" />
                Doctor tap: Confirm
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Accessible Source Citation Preview Modal (pauses Lenis while open).
 */
function CitationModal({ citation, onClose }) {
  useEffect(() => {
    if (!citation) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [citation, onClose])

  if (!citation) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="citation-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#11163A]/45 p-4 backdrop-blur-[2px] overscroll-contain"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto overscroll-contain rounded-2xl border border-[#CFC7AB] bg-[#FFFDF5] p-6 shadow-[0_24px_60px_-18px_rgba(17,22,58,0.42)] space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#535775]">
              Source Citation Preview · Page {citation.page}
            </p>
            <h3
              id="citation-modal-title"
              className="font-display text-lg font-bold text-[#1525A8] mt-1"
            >
              {citation.document}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close source citation preview"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#D4CCB0] bg-[#EFEAD5] text-[#11163A] hover:bg-[#E5DEC3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <blockquote className="rounded-xl border border-[#DCD5B9] bg-[#F6F2DF] p-4 font-mono text-xs leading-relaxed text-[#11163A]">
          “{citation.excerpt}”
        </blockquote>

        <p className="text-sm text-[#535775] leading-relaxed">{citation.note}</p>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="btn-ios-primary px-5 min-h-[40px] text-xs"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

export function ClinicalStoryChapter({
  reducedMotion = false,
  onScrollToTarget = null,
  onModalStateChange = null,
}) {
  const sectionRef = useRef(null)
  const stageRef = useRef(null)
  const progressBarRef = useRef(null)
  const paperGroupRef = useRef(null)
  const rxSheetRef = useRef(null)
  const labSheetRef = useRef(null)
  const ocrBoxRefs = useRef([])
  const scanBeamRef = useRef(null)
  const conflictGroupRef = useRef(null)
  const conflictCardARef = useRef(null)
  const conflictCardBRef = useRef(null)
  const conflictConnectorRef = useRef(null)
  const briefCardRef = useRef(null)
  const scrollTriggerRef = useRef(null)

  const [activeStep, setActiveStep] = useState(0)
  const [missingDoseResolved, setMissingDoseResolved] = useState(false)
  const [openCitation, setOpenCitation] = useState(null)

  useEffect(() => {
    if (onModalStateChange) onModalStateChange(Boolean(openCitation))
  }, [openCitation, onModalStateChange])

  useLayoutEffect(() => {
    if (reducedMotion) return undefined
    const section = sectionRef.current
    const stage = stageRef.current
    if (!section || !stage) return undefined

    const ctx = gsap.context(() => {
      const boxes = ocrBoxRefs.current.filter(Boolean)
      const tl = gsap.timeline({
        defaults: { ease: 'none' },
        scrollTrigger: {
          trigger: section,
          pin: stage,
          start: 'top top',
          end: '+=180%',
          scrub: true,
          anticipatePin: 1,
          invalidateOnRefresh: true,
          onUpdate: (self) => {
            const idx = getStoryStepIndex(self.progress)
            setActiveStep((prev) => (prev === idx ? prev : idx))
            if (progressBarRef.current) {
              progressBarRef.current.style.transform = `scaleX(${self.progress.toFixed(4)}) translateZ(0)`
            }
          },
        },
      })

      scrollTriggerRef.current = tl.scrollTrigger

      // Initial states set cleanly (GPU-only properties)
      gsap.set(paperGroupRef.current, {
        transformPerspective: 1200,
        rotationX: 8,
        rotationY: -10,
        y: 12,
        scale: 0.96,
        opacity: 1,
      })
      gsap.set(labSheetRef.current, { x: 24, y: 20, rotationZ: 3 })
      gsap.set(rxSheetRef.current, { x: -4, y: 0, rotationZ: -1.5 })
      gsap.set(boxes, { opacity: 0 })
      gsap.set(scanBeamRef.current, { opacity: 0, y: 0 })
      gsap.set(conflictGroupRef.current, { opacity: 0, y: 0, pointerEvents: 'none' })
      gsap.set(conflictCardARef.current, { x: -28, opacity: 0 })
      gsap.set(conflictCardBRef.current, { x: 28, opacity: 0 })
      gsap.set(conflictConnectorRef.current, { scaleX: 0 })
      gsap.set(briefCardRef.current, { opacity: 0, y: 22, scale: 0.98, pointerEvents: 'none' })

      // Segment 1 (0 -> 0.25): Floating Rx slip + lab PDF separate & settle into front focus
      tl.to(
        paperGroupRef.current,
        { rotationX: 1, rotationY: -2, y: 0, scale: 1, duration: 0.22 },
        0
      )
      tl.to(labSheetRef.current, { x: 14, y: 12, rotationZ: 1, duration: 0.22 }, 0)
      tl.to(rxSheetRef.current, { x: 0, y: -4, rotationZ: 0, duration: 0.22 }, 0)

      // Segment 2 (0.25 -> 0.50): OCR bounding boxes snap cleanly to full opacity by 0.31 & hold sharp
      tl.to(boxes, { opacity: 1, duration: 0.06 }, 0.25)
      tl.to(scanBeamRef.current, { opacity: 1, duration: 0.02 }, 0.26)
      tl.to(scanBeamRef.current, { y: 142, duration: 0.14 }, 0.28)
      tl.to(scanBeamRef.current, { opacity: 0, duration: 0.03 }, 0.42)

      // Segment 3 (0.50 -> 0.75): Paper clears cleanly; contradiction proof cards hold crisp at 100%
      tl.to(
        paperGroupRef.current,
        { x: -16, scale: 0.92, opacity: 0, rotationY: 4, duration: 0.06 },
        0.5
      )
      tl.to(boxes, { opacity: 0, duration: 0.05 }, 0.5)
      tl.set(conflictGroupRef.current, { pointerEvents: 'auto' }, 0.52)
      tl.to(conflictGroupRef.current, { opacity: 1, duration: 0.04 }, 0.52)
      tl.to(conflictCardARef.current, { x: 0, opacity: 1, duration: 0.06 }, 0.53)
      tl.to(conflictCardBRef.current, { x: 0, opacity: 1, duration: 0.06 }, 0.55)
      tl.to(conflictConnectorRef.current, { scaleX: 1, duration: 0.06 }, 0.56)

      // Segment 4 (0.75 -> 1.00): Conflicts clear; Butter-Cream Cited Brief holds crisp at 100%
      tl.to(conflictGroupRef.current, { opacity: 0, y: -12, duration: 0.04 }, 0.75)
      tl.set(conflictGroupRef.current, { pointerEvents: 'none' }, 0.79)
      tl.set(briefCardRef.current, { pointerEvents: 'auto' }, 0.78)
      tl.to(
        briefCardRef.current,
        { opacity: 1, y: 0, scale: 1, duration: 0.08 },
        0.79
      )
      // Anchor total timeline duration to 1.0 so scrub progress maps 1:1 with step indices
      tl.to({}, { duration: 0.01 }, 0.99)
    }, sectionRef)

    return () => {
      scrollTriggerRef.current = null
      ctx.revert()
    }
  }, [reducedMotion])

  const jumpToStep = (stepIndex) => {
    setActiveStep(stepIndex)
    const st = scrollTriggerRef.current
    if (!st) return
    const targetProgress = Math.min(0.98, STORY_STEPS[stepIndex].start + 0.08)
    const y = st.start + (st.end - st.start) * targetProgress
    if (onScrollToTarget) {
      onScrollToTarget(y, { offset: 0, duration: 0.7 })
    } else {
      window.scrollTo({ top: y, behavior: 'smooth' })
    }
  }

  // Static accessible fallback under prefers-reduced-motion: reduce
  if (reducedMotion) {
    return (
      <section
        id="story-chapter"
        data-testid="clinical-story-chapter"
        data-reduced-motion="true"
        aria-labelledby="story-chapter-heading"
        className="mx-auto max-w-6xl px-4 sm:px-6 py-16 border-b border-[#DCD5B9]"
      >
        <div className="mb-10 max-w-2xl space-y-2">
          <p className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-[#535775]">
            How Medistory Reads Records
          </p>
          <h2
            id="story-chapter-heading"
            className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#1525A8]"
          >
            From messy clinic paper to a 5-minute cited brief
          </h2>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <article className="daylight-card p-6 space-y-4">
            <div className="space-y-1">
              <p className="font-mono text-xs font-bold text-[#1525A8]">
                01–02 · Paper Intake &amp; 253k Formulary Snap
              </p>
              <h3 className="font-display text-lg font-bold text-[#11163A]">
                OCR locks onto clinical lines; missing doses stay null
              </h3>
            </div>
            <PaperStackArt
              staticMode
              showOcrStatic
              missingDoseResolved={missingDoseResolved}
              onToggleMissingDose={() => setMissingDoseResolved((v) => !v)}
            />
          </article>

          <div className="space-y-6">
            <article className="daylight-card p-6 space-y-3">
              <p className="font-mono text-xs font-bold text-[#1525A8]">
                03 · Conflict &amp; Gap Detection
              </p>
              <div className="rounded-xl border border-[#B91C1C]/35 bg-[#B91C1C]/5 p-4 space-y-1">
                <p className="text-xs font-bold text-[#B91C1C]">
                  Allergy Contradiction
                </p>
                <p className="text-xs text-[#11163A] leading-relaxed">
                  Penicillin allergy (Apollo Care, 04 Mar 2024) conflicts with Amoxicillin 500 mg (City Clinic, 18 Jan 2025).
                </p>
              </div>
              <div className="rounded-xl border border-[#B45309]/35 bg-[#D97706]/10 p-4 space-y-1">
                <p className="text-xs font-bold text-[#B45309]">
                  14-Month HbA1c Follow-Up Gap
                </p>
                <p className="text-xs text-[#11163A] leading-relaxed">
                  Last HbA1c was 9.1% (12 Nov 2023). No repeat panel found in uploaded records.
                </p>
              </div>
            </article>

            <article className="daylight-card p-6 space-y-4">
              <p className="font-mono text-xs font-bold text-[#1525A8]">
                04 · 5-Minute Cited Clinical Brief
              </p>
              <div className="grid grid-cols-3 gap-3 border-y border-[#DCD5B9] py-3 font-mono tabular-nums">
                <div>
                  <p className="text-lg font-bold text-[#1525A8]">4</p>
                  <p className="text-[11px] text-[#535775]">Reports</p>
                </div>
                <div>
                  <p className="text-lg font-bold text-[#B91C1C]">2</p>
                  <p className="text-[11px] text-[#535775]">Conflicts</p>
                </div>
                <div>
                  <p className="text-lg font-bold text-[#11163A]">14 mo</p>
                  <p className="text-[11px] text-[#535775]">HbA1c gap</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {Object.values(STORY_CITATIONS).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setOpenCitation(c)}
                    className="btn-ios-soft px-3 py-1.5 min-h-[34px] text-xs"
                  >
                    {c.chip}
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </button>
                ))}
              </div>
            </article>
          </div>
        </div>

        <CitationModal citation={openCitation} onClose={() => setOpenCitation(null)} />
      </section>
    )
  }

  const currentStep = STORY_STEPS[activeStep] || STORY_STEPS[0]

  return (
    <section
      ref={sectionRef}
      id="story-chapter"
      data-testid="clinical-story-chapter"
      data-active-step={currentStep.index}
      aria-labelledby="story-chapter-heading"
      className="relative border-b border-[#DCD5B9] bg-[#EFEAD5]/50"
    >
      {/* Pinned 100vh Stage (~280vh total scroll chapter with +=180% scrub) */}
      <div
        ref={stageRef}
        className="relative min-h-[100svh] w-full flex flex-col justify-center overflow-hidden"
      >
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 pt-20 pb-8 sm:py-20">
          {/* Header + Single-Row Step Switcher */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-6 lg:mb-8">
            <div className="min-w-0 max-w-lg space-y-1.5">
              <p className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-[#535775]">
                Scroll Walkthrough · Step {currentStep.index} of 04
              </p>
              <h2
                id="story-chapter-heading"
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#1525A8] text-balance"
              >
                {currentStep.title}
              </h2>
              <p className="text-sm text-[#535775] leading-relaxed">
                {currentStep.caption}
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Clinical transformation steps"
              className="flex flex-wrap lg:flex-nowrap shrink-0 items-center gap-1.5"
            >
              {STORY_STEPS.map((step, idx) => {
                const isActive = idx === activeStep
                return (
                  <button
                    key={step.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    data-cursor="Jump"
                    onClick={() => jumpToStep(idx)}
                    className={`rounded-xl px-2.5 sm:px-3 py-2 min-h-[38px] text-xs font-semibold whitespace-nowrap shrink-0 border ${
                      isActive
                        ? 'border-[#1525A8] bg-[#1525A8] text-[#F6F2DF]'
                        : 'border-[#D4CCB0] bg-[#FFFDF5] text-[#11163A] hover:border-[#1525A8]/60'
                    }`}
                  >
                    <span className="font-mono tabular-nums mr-1 opacity-80">
                      {step.index}
                    </span>
                    {step.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Linear Scrub Progress Hairline (scaleX only) */}
          <div
            aria-hidden="true"
            className="h-[2px] w-full rounded-full bg-[#1525A8]/15 mb-7 overflow-hidden"
          >
            <div
              ref={progressBarRef}
              className="h-full w-full bg-[#1525A8] origin-left will-change-transform"
              style={{ transform: 'scaleX(0.05) translateZ(0)' }}
            />
          </div>

          {/* Interactive Choreographed Transformation Stage */}
          <div className="grid lg:grid-cols-12 gap-6 items-center">
            {/* Left/Primary Visual Stack: Paper Intake -> OCR Snap -> Resolved Brief */}
            <div className="lg:col-span-7 relative min-h-[380px] sm:min-h-[420px] flex items-center justify-center">
              {/* Layer 1 & 2: Floating Rx Slip + Lab PDF + OCR Bounding Boxes */}
              <div className="w-full">
                <PaperStackArt
                  paperGroupRef={paperGroupRef}
                  rxSheetRef={rxSheetRef}
                  labSheetRef={labSheetRef}
                  ocrBoxRefs={ocrBoxRefs}
                  scanBeamRef={scanBeamRef}
                  missingDoseResolved={missingDoseResolved}
                  onToggleMissingDose={() => setMissingDoseResolved((v) => !v)}
                />
              </div>

              {/* Layer 3: Cross-Document Contradiction Proof Cards */}
              <div
                ref={conflictGroupRef}
                aria-hidden={activeStep !== 2}
                className="absolute inset-0 flex flex-col justify-center gap-4 px-1 sm:px-4"
              >
                <article
                  ref={conflictCardARef}
                  className="rounded-2xl border border-[#B91C1C]/40 bg-[#FFFDF5] p-5 shadow-[0_18px_40px_-18px_rgba(185,28,28,0.28)] space-y-2 will-change-transform"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#B91C1C]">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      Allergy Contradiction Detected
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-[#535775]">
                      2 Clinics · High Priority
                    </span>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-xl border border-[#DCD5B9] bg-[#F6F2DF] p-3">
                      <p className="font-mono text-[10px] text-[#535775]">
                        Apollo Care · 04 Mar 2024
                      </p>
                      <p className="font-semibold text-[#11163A] mt-0.5">
                        Allergy: Penicillin (moderate rash)
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#B91C1C]/35 bg-[#B91C1C]/5 p-3">
                      <p className="font-mono text-[10px] text-[#535775]">
                        City Clinic · 18 Jan 2025
                      </p>
                      <p className="font-semibold text-[#B91C1C] mt-0.5">
                        Rx: Amoxicillin 500 mg TID
                      </p>
                    </div>
                  </div>
                </article>

                {/* Alignment connector hairline */}
                <div
                  ref={conflictConnectorRef}
                  aria-hidden="true"
                  className="mx-auto h-[2px] w-3/4 bg-[#1525A8]/35 origin-left will-change-transform"
                />

                <article
                  ref={conflictCardBRef}
                  className="rounded-2xl border border-[#B45309]/40 bg-[#FFFDF5] p-5 shadow-[0_18px_40px_-18px_rgba(180,83,9,0.22)] space-y-2 will-change-transform"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#B45309]">
                      <Clock className="h-4 w-4 shrink-0" />
                      14-Month HbA1c Follow-Up Gap
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-[#535775]">
                      Overdue Lab
                    </span>
                  </div>
                  <p className="text-xs text-[#11163A] leading-relaxed">
                    Last recorded HbA1c was{' '}
                    <strong className="font-mono tabular-nums text-[#B91C1C]">
                      9.1%
                    </strong>{' '}
                    on 12 Nov 2023. No repeat HbA1c lab report appears across the uploaded records through Jan 2025.
                  </p>
                </article>
              </div>

              {/* Layer 4: Final Butter-Cream Cited Brief Card */}
              <article
                ref={briefCardRef}
                data-testid="story-final-brief"
                aria-hidden={activeStep !== 3}
                className="absolute inset-x-0 rounded-2xl border border-[#CFC7AB] bg-[#FFFDF5] p-5 sm:p-6 shadow-[0_24px_56px_-22px_rgba(21,37,168,0.28)] space-y-4 will-change-transform"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCD5B9] pb-3">
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-[#535775]">
                      5-Minute Clinical Brief · Ready for Review
                    </p>
                    <h3 className="font-display text-lg sm:text-xl font-bold text-[#1525A8] mt-0.5">
                      Raghavendra Rao — Evidence Summary
                    </h3>
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-[#11163A]">
                    58 / M · O+
                  </span>
                </div>

                {/* Tabular-nums KPI row */}
                <div className="grid grid-cols-4 gap-3 border-b border-[#DCD5B9] pb-3.5 font-mono tabular-nums">
                  <div>
                    <p className="text-xl sm:text-2xl font-bold text-[#1525A8]">4</p>
                    <p className="text-[11px] text-[#535775]">Reports</p>
                  </div>
                  <div>
                    <p className="text-xl sm:text-2xl font-bold text-[#B91C1C]">2</p>
                    <p className="text-[11px] text-[#535775]">Conflicts</p>
                  </div>
                  <div>
                    <p className="text-xl sm:text-2xl font-bold text-[#B45309]">14m</p>
                    <p className="text-[11px] text-[#535775]">HbA1c gap</p>
                  </div>
                  <div>
                    <p className="text-xl sm:text-2xl font-bold text-[#11163A]">5m</p>
                    <p className="text-[11px] text-[#535775]">Read time</p>
                  </div>
                </div>

                <ul className="space-y-2 text-xs sm:text-sm text-[#11163A] leading-relaxed">
                  <li className="flex items-start justify-between gap-3">
                    <span>
                      Active Rx: <strong>Glimepiride 1 mg</strong> (1-0-0) ·{' '}
                      <strong>Metformin 500 mg</strong>{' '}
                      <span className="text-[#B45309]">
                        ({missingDoseResolved ? '1-0-1 confirmed' : 'dose null'})
                      </span>
                    </span>
                    <button
                      type="button"
                      data-cursor="Cite"
                      onClick={() => setOpenCitation(STORY_CITATIONS.rx)}
                      className="btn-ios-soft shrink-0 px-2.5 py-1 min-h-[28px] text-[11px]"
                    >
                      Rx p.1
                    </button>
                  </li>
                  <li className="flex items-start justify-between gap-3">
                    <span>
                      Last HbA1c <strong className="font-mono tabular-nums">9.1%</strong> — repeat panel overdue by 14 months.
                    </span>
                    <button
                      type="button"
                      data-cursor="Cite"
                      onClick={() => setOpenCitation(STORY_CITATIONS.lab)}
                      className="btn-ios-soft shrink-0 px-2.5 py-1 min-h-[28px] text-[11px]"
                    >
                      Lab p.2
                    </button>
                  </li>
                  <li className="flex items-start justify-between gap-3">
                    <span>
                      <strong className="text-[#B91C1C]">Conflict:</strong> Penicillin allergy vs. Amoxicillin 500 mg.
                    </span>
                    <button
                      type="button"
                      data-cursor="Cite"
                      onClick={() => setOpenCitation(STORY_CITATIONS.allergy)}
                      className="btn-ios-soft shrink-0 px-2.5 py-1 min-h-[28px] text-[11px]"
                    >
                      Discharge p.4
                    </button>
                  </li>
                </ul>

                <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-[#535775]">
                    Click any citation chip to inspect the exact source excerpt.
                  </span>
                  <Link
                    to="/signin"
                    data-cursor="Sign in"
                    className="btn-ios-primary px-4 py-2 min-h-[38px] text-xs"
                  >
                    Continue to Sign In
                    <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                  </Link>
                </div>
              </article>
            </div>

            {/* Right Editorial Side-Rail (Clean, static, zero scroll distortion on body text) */}
            <div className="lg:col-span-5 space-y-3">
              {STORY_STEPS.map((step, idx) => {
                const isActive = idx === activeStep
                const Icon =
                  idx === 0
                    ? FileText
                    : idx === 1
                      ? ScanLine
                      : idx === 2
                        ? AlertTriangle
                        : Clock
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => jumpToStep(idx)}
                    data-cursor="View"
                    className={`w-full text-left rounded-2xl border p-4 flex items-start gap-3.5 ${
                      isActive
                        ? 'border-[#1525A8] bg-[#FFFDF5] shadow-[0_10px_28px_-14px_rgba(21,37,168,0.22)]'
                        : 'border-[#DCD5B9] bg-[#F6F2DF]/60 hover:bg-[#FFFDF5]/80'
                    }`}
                  >
                    <span
                      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                        isActive
                          ? 'border-[#1525A8] bg-[#1525A8] text-[#F6F2DF]'
                          : 'border-[#D4CCB0] bg-[#EFEAD5] text-[#535775]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="font-mono text-[10px] font-bold tracking-[0.14em] text-[#535775]">
                        STEP {step.index}
                      </p>
                      <p
                        className={`font-display text-sm font-bold mt-0.5 ${
                          isActive ? 'text-[#1525A8]' : 'text-[#11163A]'
                        }`}
                      >
                        {step.label}
                      </p>
                      <p className="text-xs text-[#535775] leading-relaxed mt-0.5">
                        {step.caption}
                      </p>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </div>

      <CitationModal citation={openCitation} onClose={() => setOpenCitation(null)} />
    </section>
  )
}

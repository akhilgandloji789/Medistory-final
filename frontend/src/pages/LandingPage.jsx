import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import Lenis from 'lenis'
import { MedistoryLogo } from '../components/ui/MedistoryLogo'
import { HeroVideoBackdrop } from '../components/ui/HeroVideoBackdrop'

const NAV_LINKS = [
  { href: '#how-it-works', label: 'How it works' },
  { href: '#proof', label: 'The brief' },
  { href: '#preview', label: 'Workspace' },
]

export function LandingPage() {
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce) return undefined
    const lenis = new Lenis({ lerp: 0.1, smoothWheel: true, syncTouch: false })
    let frame = 0
    const raf = (time) => {
      lenis.raf(time)
      frame = requestAnimationFrame(raf)
    }
    frame = requestAnimationFrame(raf)
    return () => {
      cancelAnimationFrame(frame)
      lenis.destroy()
    }
  }, [])

  return (
    <div className="min-h-dvh bg-parchment text-ink">
      <section className="relative min-h-dvh overflow-hidden text-parchment">
        <HeroVideoBackdrop />
        <div aria-hidden="true" className="absolute inset-0" style={{ backgroundColor: 'rgba(21, 37, 168, 0.88)' }} />
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            backgroundImage:
              'repeating-linear-gradient(to bottom, rgba(246,242,223,0.11) 0px, rgba(246,242,223,0.11) 1px, transparent 1px, transparent 4px)',
          }}
        />

        <header className="relative z-20 mx-auto flex max-w-[1280px] items-center justify-between gap-4 px-5 py-5 sm:px-8">
          <Link to="/" className="shrink-0">
            <MedistoryLogo variant="dark" />
          </Link>
          <nav aria-label="Landing" className="hidden items-center gap-1 rounded-[4px] bg-[#101E8E]/55 px-2 py-1 md:flex">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-[3px] px-3 py-2 text-sm font-medium text-parchment/90 hover:text-parchment"
              >
                {item.label}
              </a>
            ))}
          </nav>
          <Link to="/login" className="btn-cream shrink-0">
            Open workspace
          </Link>
        </header>

        <div className="relative z-10 mx-auto flex min-h-[calc(100dvh-5.5rem)] max-w-[1280px] items-center px-5 pb-16 pt-4 sm:px-8">
          <div className="min-w-0 max-w-2xl">
            <h1 className="font-display text-[2.8rem] leading-[0.95] tracking-[-0.03em] sm:text-6xl lg:text-[4.4rem]">
              Five minutes,
              <br />
              ten years of history
            </h1>
            <p className="mt-6 max-w-lg text-base leading-relaxed text-parchment/90 sm:text-lg">
              Medistory turns the papers a patient already carries into a cited brief a doctor can verify.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to="/login" className="btn-cream min-w-[10.5rem]">
                Open workspace
              </Link>
              <a
                href="#how-it-works"
                className="inline-flex min-h-[44px] min-w-[10.5rem] items-center justify-center rounded-[4px] border border-parchment/70 px-5 text-sm font-semibold text-parchment hover:bg-parchment/10"
              >
                How it works
              </a>
            </div>
          </div>
        </div>
      </section>

      <section id="proof" className="bg-parchment">
        <div className="mx-auto grid max-w-[1280px] grid-cols-2 gap-10 px-5 py-16 sm:px-8 md:grid-cols-4">
          {[
            { value: '5 min', label: 'Cited clinical brief' },
            { value: '10 yr', label: 'History a doctor can scan' },
            { value: '253,973', label: 'Indian formulary SKUs' },
            { value: '6', label: 'Clinical suite tabs' },
          ].map((metric) => (
            <div key={metric.label}>
              <p className="text-sm text-muted-slate">{metric.label}</p>
              <p className="mt-3 font-display text-5xl leading-none text-cobalt tabular-clinical sm:text-6xl">
                {metric.value}
              </p>
            </div>
          ))}
        </div>
        <hr className="mx-auto max-w-[1280px] border-0 border-t border-dashed border-[rgba(13,22,94,0.28)]" />
      </section>

      <section id="how-it-works" className="bg-parchment">
        <div className="mx-auto max-w-3xl px-5 py-16 text-center sm:px-8">
          <h2 className="font-display text-4xl leading-tight text-ink sm:text-5xl">
            One intelligent record for conditions, medicines, labs, and every documented gap.
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-muted-slate">
            Upload PDFs, extract cited facts, review conflicts, and open a five-minute brief. Gaps stay questions for the clinician.
          </p>
        </div>
      </section>

      <section id="preview" className="bg-parchment pb-20">
        <div className="mx-auto max-w-[1100px] px-5 sm:px-8">
          <div className="overflow-hidden rounded-[6px] hairline">
            <div className="cobalt-scanlines px-5 py-4 text-parchment">
              <p className="font-display text-2xl">Doctor workspace</p>
              <p className="mt-1 text-sm text-parchment/80">Brief, timeline, radar, and a 20-second spoken summary.</p>
            </div>
            <div className="grid gap-0 bg-parchment-elevated md:grid-cols-[16rem_minmax(0,1fr)]">
              <div className="bg-parchment px-5 py-8 text-ink">
                <p className="font-display text-2xl">Patient workspace</p>
                <p className="mt-2 text-sm text-muted-slate">
                  After a report is uploaded and processed, the clinical brief can open a personalized anatomy view from that record.
                </p>
              </div>
              <div className="space-y-4 p-6">
                <p className="font-display text-3xl text-ink">Five-minute brief</p>
                <p className="text-sm leading-relaxed text-ink">
                  Conditions, medicines, allergies, labs, and source pages sit beside the record. A 20-second brief can be played, paused, and stopped.
                </p>
                <Link to="/login" className="btn-ios-primary">
                  Open workspace
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

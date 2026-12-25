import { useEffect, useRef } from 'react'

/**
 * Sleek 2px Royal Ultramarine scroll-progress hairline across the top of the landing viewport.
 * Updates strictly via GPU-only transform: scaleX() with zero React re-renders during scroll.
 */
export function ScrollProgressHairline() {
  const barRef = useRef(null)

  useEffect(() => {
    let rafId = 0

    const update = () => {
      rafId = 0
      const el = barRef.current
      if (!el) return
      const doc = document.documentElement
      const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight)
      const progress = Math.min(1, Math.max(0, window.scrollY / maxScroll))
      el.style.transform = `scaleX(${progress.toFixed(4)}) translateZ(0)`
    }

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(update)
    }

    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [])

  return (
    <div
      aria-hidden="true"
      className="fixed top-0 left-0 right-0 h-[2px] z-50 pointer-events-none bg-[#1525A8]/10"
    >
      <div
        ref={barRef}
        data-testid="landing-scroll-progress"
        className="h-full w-full bg-[#1525A8] origin-left will-change-transform"
        style={{ transform: 'scaleX(0) translateZ(0)' }}
      />
    </div>
  )
}

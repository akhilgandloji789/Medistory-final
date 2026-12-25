import { useEffect, useRef, useState } from 'react'
import Lenis from 'lenis'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(ScrollTrigger)

/**
 * Shared media-query hook for prefers-reduced-motion: reduce.
 */
export function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (e) => setReduced(e.matches)
    setReduced(mq.matches)
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])

  return reduced
}

/**
 * Landing-page-ONLY Lenis smooth scroll synced cleanly to GSAP ticker + ScrollTrigger.
 * - syncTouch: false (native touch scrolling on mobile/tablets)
 * - Pauses cleanly when `paused` is true (e.g. open modal/drawer)
 * - Completely disabled under prefers-reduced-motion: reduce
 * - Destroys cleanly on unmount so clinical workspace keeps pure native scrolling
 */
export function useLandingLenis({ paused = false, reducedMotion = false } = {}) {
  const lenisRef = useRef(null)

  useEffect(() => {
    if (reducedMotion || typeof window === 'undefined') {
      lenisRef.current = null
      return undefined
    }

    const lenis = new Lenis({
      smoothWheel: true,
      syncTouch: false,
      lerp: 0.09,
      wheelMultiplier: 0.95,
      autoRaf: false,
    })
    lenisRef.current = lenis

    const handleScroll = () => ScrollTrigger.update()
    lenis.on('scroll', handleScroll)

    const rafCallback = (time) => {
      lenis.raf(time * 1000)
    }
    gsap.ticker.add(rafCallback)
    gsap.ticker.lagSmoothing(0)

    ScrollTrigger.refresh()

    return () => {
      gsap.ticker.remove(rafCallback)
      lenis.off('scroll', handleScroll)
      lenis.destroy()
      lenisRef.current = null
    }
  }, [reducedMotion])

  useEffect(() => {
    const lenis = lenisRef.current
    if (!lenis) return
    if (paused) lenis.stop()
    else lenis.start()
  }, [paused])

  const scrollTo = (target, options = {}) => {
    if (lenisRef.current) {
      lenisRef.current.scrollTo(target, { offset: -64, duration: 0.85, ...options })
      return
    }
    const el = typeof target === 'string' ? document.querySelector(target) : target
    if (el) {
      el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' })
    }
  }

  return { lenisRef, scrollTo }
}

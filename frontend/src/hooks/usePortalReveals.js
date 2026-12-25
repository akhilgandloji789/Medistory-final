import { useEffect } from 'react'

const REVEAL_SELECTOR = [
  '.daylight-card',
  '.daylight-lavender-card',
  '.daylight-navy-card',
].join(',')

/**
 * Site-wide once-only IntersectionObserver reveals for cards/sections inside
 * Doctor, Patient, and Admin clinical portals.
 * - GPU-only translate3d + opacity (cubic-bezier(0.23, 1, 0.32, 1), 260–360ms)
 * - Never hides content inside modals/dialogs or under prefers-reduced-motion
 * - Never hijacks native scroll; observes newly mounted route/tab panels cleanly
 */
export function usePortalReveals(containerRef, routeKey) {
  useEffect(() => {
    if (typeof window === 'undefined' || !containerRef.current) return undefined
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    if (reduced || typeof IntersectionObserver === 'undefined') return undefined

    const container = containerRef.current
    const seen = new WeakSet()

    const revealElement = (el, delayMs = 0) => {
      if (el.dataset.portalRevealed === 'true') return
      el.dataset.portalRevealed = 'true'
      el.style.transition = `transform 360ms cubic-bezier(0.23, 1, 0.32, 1) ${delayMs}ms, opacity 320ms cubic-bezier(0.23, 1, 0.32, 1) ${delayMs}ms`
      window.requestAnimationFrame(() => {
        el.style.opacity = '1'
        el.style.transform = 'translate3d(0, 0, 0)'
      })
      window.setTimeout(() => {
        el.style.willChange = 'auto'
      }, 420 + delayMs)
    }

    const observer = new IntersectionObserver(
      (entries) => {
        let batch = 0
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const el = entry.target
            revealElement(el, Math.min(batch * 45, 160))
            observer.unobserve(el)
            batch += 1
          }
        }
      },
      { threshold: 0.06, rootMargin: '0px 0px -18px 0px' }
    )

    const registerElements = () => {
      const targets = container.querySelectorAll(REVEAL_SELECTOR)
      let inViewIdx = 0
      targets.forEach((el) => {
        if (seen.has(el)) return
        // Skip nested cards inside dialogs or already-visible fixed overlays
        if (el.closest('[role="dialog"]') || el.dataset.noReveal === 'true') return
        seen.add(el)

        const rect = el.getBoundingClientRect()
        const alreadyInView = rect.top < window.innerHeight * 1.02 && rect.bottom > 0

        if (alreadyInView) {
          el.dataset.portalRevealed = 'true'
          el.style.willChange = 'transform, opacity'
          el.style.opacity = '0'
          el.style.transform = 'translate3d(0, 12px, 0)'
          const delay = Math.min(inViewIdx * 40, 140)
          inViewIdx += 1
          window.requestAnimationFrame(() => {
            el.style.transition = `transform 320ms cubic-bezier(0.23, 1, 0.32, 1) ${delay}ms, opacity 280ms cubic-bezier(0.23, 1, 0.32, 1) ${delay}ms`
            el.style.opacity = '1'
            el.style.transform = 'translate3d(0, 0, 0)'
          })
          window.setTimeout(() => {
            el.style.willChange = 'auto'
          }, 380 + delay)
          return
        }

        el.dataset.portalRevealed = 'false'
        el.style.willChange = 'transform, opacity'
        el.style.opacity = '0'
        el.style.transform = 'translate3d(0, 16px, 0)'
        observer.observe(el)
      })
    }

    registerElements()

    const mutationObserver = new MutationObserver(() => {
      registerElements()
    })
    mutationObserver.observe(container, { childList: true, subtree: true })

    return () => {
      observer.disconnect()
      mutationObserver.disconnect()
    }
  }, [containerRef, routeKey])
}

import { useEffect, useRef, useState } from 'react'
import { usePrefersReducedMotion } from '../../hooks/useLandingLenis'

/**
 * Once-only IntersectionObserver section reveal.
 * GPU-only transform (translateY 16px -> 0) and opacity using Emil Kowalski's ease-out curve.
 * Immediately visible under prefers-reduced-motion: reduce.
 */
export function RevealOnScroll({
  children,
  className = '',
  delayMs = 0,
  threshold = 0.12,
}) {
  const reducedMotion = usePrefersReducedMotion()
  const ref = useRef(null)
  const [visible, setVisible] = useState(reducedMotion)

  useEffect(() => {
    if (reducedMotion) {
      setVisible(true)
      return undefined
    }
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return undefined
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true)
            observer.disconnect()
            break
          }
        }
      },
      { threshold, rootMargin: '0px 0px -36px 0px' }
    )

    observer.observe(el)
    return () => observer.disconnect()
  }, [reducedMotion, threshold])

  return (
    <div
      ref={ref}
      className={className}
      data-revealed={visible ? 'true' : 'false'}
      style={
        reducedMotion
          ? undefined
          : {
              opacity: visible ? 1 : 0,
              transform: visible ? 'translate3d(0, 0, 0)' : 'translate3d(0, 16px, 0)',
              transition: `transform 400ms cubic-bezier(0.23, 1, 0.32, 1) ${delayMs}ms, opacity 360ms cubic-bezier(0.23, 1, 0.32, 1) ${delayMs}ms`,
              willChange: visible ? 'auto' : 'transform, opacity',
            }
      }
    >
      {children}
    </div>
  )
}

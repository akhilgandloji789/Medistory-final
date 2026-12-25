import { useEffect, useRef, useState } from 'react'

function resolveHoverLabel(target) {
  if (!target || !(target instanceof Element)) return ''
  const explicit = target.closest('[data-cursor]')
  if (explicit) return explicit.getAttribute('data-cursor') || ''

  const fileLabel = target.closest('label')
  if (fileLabel && fileLabel.querySelector('input[type="file"]')) {
    return 'Upload'
  }
  if (target.closest('input[type="file"]')) return 'Upload'

  const interactive = target.closest('button, a, [role="button"], select, summary')
  if (!interactive) return ''

  const text = (interactive.getAttribute('aria-label') || interactive.textContent || '')
    .trim()
    .toLowerCase()

  if (text.includes('upload') || text.includes('select pdf') || text.includes('drop')) return 'Upload'
  if (text.includes('resume')) return 'Resume'
  if (text.includes('pause')) return 'Pause'
  if (text.includes('stop')) return 'Stop'
  if (text.includes('play')) return 'Play'
  if (text.includes('view') || text.includes('open') || text.includes('preview')) return 'View'
  if (text.includes('sign in') || text.includes('log in') || text.includes('sign up')) return 'Sign in'
  return ''
}

function isInteractiveElement(target) {
  if (!target || !(target instanceof Element)) return false
  return Boolean(
    target.closest(
      'a, button, [role="button"], input, textarea, select, label, summary, [data-cursor]'
    )
  )
}

export function CustomCursor() {
  const [enabled, setEnabled] = useState(false)
  const dotRef = useRef(null)
  const ringRef = useRef(null)
  const labelRef = useRef(null)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined

    const coarseQuery = window.matchMedia('(pointer: coarse)')
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')

    const evaluate = () => {
      const shouldEnable = !coarseQuery.matches && !motionQuery.matches
      setEnabled(shouldEnable)
    }

    evaluate()

    coarseQuery.addEventListener?.('change', evaluate)
    motionQuery.addEventListener?.('change', evaluate)
    return () => {
      coarseQuery.removeEventListener?.('change', evaluate)
      motionQuery.removeEventListener?.('change', evaluate)
    }
  }, [])

  useEffect(() => {
    if (!enabled) {
      document.body.classList.remove('has-custom-cursor')
      return undefined
    }

    document.body.classList.add('has-custom-cursor')

    const state = {
      targetX: -120,
      targetY: -120,
      ringX: -120,
      ringY: -120,
      visible: false,
      hovering: false,
      pressed: false,
      label: '',
      lastScrollY: window.scrollY,
      scrollVelocity: 0,
      ringScale: 1,
    }

    let rafId = 0

    const applyLabel = (nextLabel) => {
      if (state.label === nextLabel) return
      state.label = nextLabel
      const el = labelRef.current
      if (!el) return
      el.textContent = nextLabel
      el.style.opacity = nextLabel ? '1' : '0'
    }

    const onPointerMove = (e) => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return
      state.targetX = e.clientX
      state.targetY = e.clientY
      if (!state.visible) {
        state.visible = true
        state.ringX = e.clientX
        state.ringY = e.clientY
      }
      state.hovering = isInteractiveElement(e.target)
      applyLabel(resolveHoverLabel(e.target))
    }

    const onPointerDown = () => {
      state.pressed = true
    }

    const onPointerUp = () => {
      state.pressed = false
      window.setTimeout(() => {
        if (!state.visible) return
        const el = document.elementFromPoint(state.targetX, state.targetY)
        if (el) applyLabel(resolveHoverLabel(el))
      }, 40)
    }

    const onPointerLeave = () => {
      state.visible = false
      applyLabel('')
    }

    const onScroll = () => {
      const currentY = window.scrollY
      const delta = currentY - state.lastScrollY
      state.lastScrollY = currentY
      state.scrollVelocity = Math.max(-24, Math.min(24, state.scrollVelocity + delta * 0.25))
    }

    const renderFrame = () => {
      const lerp = 0.16
      state.ringX += (state.targetX - state.ringX) * lerp
      state.ringY += (state.targetY - state.ringY) * lerp
      state.scrollVelocity *= 0.86

      const absVel = Math.min(18, Math.abs(state.scrollVelocity))
      const stretchY = 1 + absVel * 0.025
      const stretchX = 1 / Math.sqrt(stretchY)
      const baseScale = state.pressed
        ? 0.82
        : state.label
          ? 1.55
          : state.hovering
            ? 1.28
            : 1
      const targetScale = baseScale + absVel * 0.015
      state.ringScale += (targetScale - state.ringScale) * 0.18

      const opacity = state.visible ? '1' : '0'

      if (dotRef.current) {
        dotRef.current.style.opacity = opacity
        dotRef.current.style.transform = `translate3d(${state.targetX}px, ${state.targetY}px, 0) translate(-50%, -50%) scale(${state.pressed ? 0.7 : 1})`
      }

      if (ringRef.current) {
        ringRef.current.style.opacity = opacity
        ringRef.current.style.transform = `translate3d(${state.ringX}px, ${state.ringY}px, 0) translate(-50%, -50%) scale(${(state.ringScale * stretchX).toFixed(3)}, ${(state.ringScale * stretchY).toFixed(3)})`
        ringRef.current.style.borderColor = state.label || state.hovering
          ? 'rgba(21, 37, 168, 0.85)'
          : 'rgba(21, 37, 168, 0.45)'
        ringRef.current.style.backgroundColor = state.label || state.hovering
          ? 'rgba(21, 37, 168, 0.06)'
          : 'transparent'
      }

      if (labelRef.current) {
        labelRef.current.style.transform = `translate3d(${state.ringX}px, ${state.ringY + 28}px, 0) translate(-50%, 0)`
        labelRef.current.style.opacity = state.visible && state.label ? '1' : '0'
      }

      rafId = window.requestAnimationFrame(renderFrame)
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('pointerdown', onPointerDown, { passive: true })
    window.addEventListener('pointerup', onPointerUp, { passive: true })
    window.addEventListener('scroll', onScroll, { passive: true })
    document.documentElement.addEventListener('pointerleave', onPointerLeave, { passive: true })
    rafId = window.requestAnimationFrame(renderFrame)

    return () => {
      document.body.classList.remove('has-custom-cursor')
      window.cancelAnimationFrame(rafId)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('scroll', onScroll)
      document.documentElement.removeEventListener('pointerleave', onPointerLeave)
    }
  }, [enabled])

  if (!enabled) return null

  return (
    <div
      aria-hidden="true"
      data-testid="custom-cursor"
      className="no-print pointer-events-none fixed inset-0 z-[9999] overflow-hidden"
    >
      {/* Trailing ring */}
      <div
        ref={ringRef}
        className="fixed left-0 top-0 h-9 w-9 rounded-full border-[1.5px] will-change-transform transition-[border-color,background-color,opacity] duration-150"
        style={{
          opacity: 0,
          borderColor: 'rgba(21, 37, 168, 0.5)',
          transform: 'translate3d(-120px, -120px, 0) translate(-50%, -50%)',
        }}
      />
      {/* Contextual label pill neatly floating below trailing ring */}
      <span
        ref={labelRef}
        className="fixed left-0 top-0 rounded-md bg-[#1525A8] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-[#F6F2DF] shadow-[0_4px_12px_rgba(21,37,168,0.28)] whitespace-nowrap select-none will-change-transform transition-opacity duration-150"
        style={{
          opacity: 0,
          transform: 'translate3d(-120px, -120px, 0) translate(-50%, 0)',
        }}
      />
      {/* Crisp center dot */}
      <div
        ref={dotRef}
        className="fixed left-0 top-0 h-2 w-2 rounded-full bg-[#1525A8] will-change-transform transition-opacity duration-100"
        style={{
          opacity: 0,
          transform: 'translate3d(-120px, -120px, 0) translate(-50%, -50%)',
        }}
      />
    </div>
  )
}

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

/**
 * Reusable silky-smooth sliding segmented control / tab bar.
 * Measures the active option button and moves a single GPU-accelerated indicator
 * via translate3d + width/height with zero layout jump. Respects prefers-reduced-motion.
 */
export function SlidingToggle({
  options = [],
  value,
  onChange,
  variant = 'cream',
  size = 'md',
  fullWidth = false,
  role = 'tablist',
  ariaLabel = 'Options',
  className = '',
  indicatorClassName = '',
}) {
  const containerRef = useRef(null)
  const itemRefs = useRef(new Map())
  const [indicator, setIndicator] = useState({ x: 0, y: 0, w: 0, h: 0, ready: false })
  const hasMeasuredRef = useRef(false)

  const measure = useCallback(() => {
    const container = containerRef.current
    const activeEl = itemRefs.current.get(value)
    if (!container || !activeEl) {
      setIndicator((prev) => (prev.ready ? { ...prev, ready: false } : prev))
      return
    }
    const cRect = container.getBoundingClientRect()
    const aRect = activeEl.getBoundingClientRect()
    const x = aRect.left - cRect.left + container.scrollLeft
    const y = aRect.top - cRect.top + container.scrollTop
    const w = aRect.width
    const h = aRect.height
    setIndicator({ x, y, w, h, ready: w > 0 && h > 0 })
    hasMeasuredRef.current = true
  }, [value])

  useLayoutEffect(() => {
    measure()
  }, [measure, options.length])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return undefined
    let ro
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measure())
      ro.observe(container)
      itemRefs.current.forEach((el) => {
        if (el) ro.observe(el)
      })
    }
    window.addEventListener('resize', measure, { passive: true })
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => measure()).catch(() => {})
    }
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [measure, options])

  const containerTheme = {
    cream:
      'rounded-xl bg-[#EAE4C8]/85 p-1 border border-[#D4CCA8] shadow-[inset_0_1px_2px_rgba(17,22,58,0.06)]',
    paper:
      'rounded-xl bg-[#FFFDF5] p-1 border border-[#DCD5B9] shadow-[0_2px_10px_rgba(21,37,168,0.05)]',
    navy:
      'rounded-xl bg-[#0E1978]/90 p-1 border border-white/15',
    underline:
      'border-b border-[#DCD5B9] gap-1 pb-0 rounded-none bg-transparent p-0',
  }[variant] || 'rounded-xl bg-[#EAE4C8]/85 p-1 border border-[#D4CCA8]'

  const pillTheme = {
    cream:
      'rounded-[10px] bg-[#1525A8] shadow-[0_4px_14px_rgba(21,37,168,0.28)]',
    paper:
      'rounded-[10px] bg-[#1525A8] shadow-[0_4px_14px_rgba(21,37,168,0.24)]',
    navy:
      'rounded-[10px] bg-[#F6F2DF] shadow-[0_4px_12px_rgba(17,22,58,0.2)]',
    underline:
      'rounded-full bg-[#1525A8]',
  }[variant] || 'rounded-[10px] bg-[#1525A8]'

  const sizeClass = {
    xs: 'px-2.5 py-1.5 text-[11px] min-h-[32px]',
    sm: 'px-3 py-1.5 text-xs min-h-[36px]',
    md: 'px-3.5 py-2 text-xs sm:text-[13px] min-h-[40px]',
  }[size] || 'px-3.5 py-2 text-xs sm:text-[13px] min-h-[40px]'

  const isUnderline = variant === 'underline'
  const activeText =
    variant === 'navy'
      ? 'text-[#1525A8]'
      : isUnderline
        ? 'text-[#1525A8]'
        : 'text-[#F6F2DF]'
  const inactiveText =
    variant === 'navy'
      ? 'text-[#F6F2DF]/80 hover:text-white'
      : 'text-[#11163A]/75 hover:text-[#1525A8]'

  return (
    <div
      ref={containerRef}
      role={role}
      aria-label={ariaLabel}
      className={`relative inline-flex items-center overflow-x-auto no-scrollbar max-w-full ${
        fullWidth ? 'flex w-full' : ''
      } ${containerTheme} ${className}`}
    >
      {/* GPU-accelerated sliding indicator */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-0 left-0 will-change-transform ${pillTheme} ${
          hasMeasuredRef.current
            ? 'transition-[transform,opacity] duration-[320ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none'
            : ''
        } ${indicatorClassName}`}
        style={
          isUnderline
            ? {
                opacity: indicator.ready ? 1 : 0,
                width: `${indicator.w}px`,
                height: '2.5px',
                transform: `translate3d(${indicator.x}px, ${indicator.y + indicator.h - 2.5}px, 0)`,
              }
            : {
                opacity: indicator.ready ? 1 : 0,
                width: `${indicator.w}px`,
                height: `${indicator.h}px`,
                transform: `translate3d(${indicator.x}px, ${indicator.y}px, 0)`,
              }
        }
      />

      {options.map((opt) => {
        const isActive = opt.id === value
        const Icon = opt.icon
        const badgeValue = opt.badge
        const hasBadge = badgeValue !== undefined && badgeValue !== null && badgeValue !== ''
        return (
          <button
            key={opt.id}
            ref={(el) => {
              if (el) itemRefs.current.set(opt.id, el)
              else itemRefs.current.delete(opt.id)
            }}
            type="button"
            role={role === 'tablist' ? 'tab' : undefined}
            aria-selected={role === 'tablist' ? isActive : undefined}
            aria-pressed={role !== 'tablist' ? isActive : undefined}
            disabled={opt.disabled}
            data-cursor={opt.cursorLabel || opt.label}
            onClick={() => onChange?.(opt.id)}
            className={`relative z-10 inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] font-semibold select-none transition-colors duration-200 motion-reduce:transition-none disabled:opacity-45 ${
              fullWidth ? 'flex-1 min-w-0' : 'shrink-0'
            } ${sizeClass} ${isActive ? activeText : inactiveText}`}
          >
            {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
            <span className="truncate">{opt.label}</span>
            {hasBadge && (
              <span
                className={`tabular-nums rounded-md px-1.5 py-0.5 text-[10px] font-bold leading-none transition-colors duration-200 ${
                  opt.badgeAlert
                    ? isActive
                      ? 'bg-[#FFFDF5]/25 text-[#FFFDF5]'
                      : 'bg-[#A82020]/15 text-[#A82020]'
                    : isActive
                      ? variant === 'navy' || isUnderline
                        ? 'bg-[#1525A8]/15 text-[#1525A8]'
                        : 'bg-[#F6F2DF]/20 text-[#F6F2DF]'
                      : 'bg-[#11163A]/10 text-[#11163A]/75'
                }`}
              >
                {badgeValue}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

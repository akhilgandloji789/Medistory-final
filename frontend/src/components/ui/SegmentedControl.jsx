import { motion, useReducedMotion } from 'framer-motion'

export function SegmentedControl({
  options,
  value,
  onChange,
  layoutId,
  ariaLabel,
  className = '',
}) {
  const reduce = useReducedMotion()

  return (
    <div role="radiogroup" aria-label={ariaLabel} className={`segmented ${className}`}>
      {options.map((option) => {
        const id = typeof option === 'string' ? option : option.id
        const label = typeof option === 'string' ? option : option.label
        const active = id === value
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(id)}
            className={`relative min-h-[40px] min-w-[44px] rounded-[3px] px-3.5 text-xs font-semibold transition-colors duration-200 ${
              active ? 'text-parchment' : 'text-ink hover:text-cobalt'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                className="absolute inset-0 rounded-[3px] bg-cobalt"
                transition={reduce ? { duration: 0 } : { type: 'spring', duration: 0.35, bounce: 0 }}
              />
            )}
            <span className="relative z-10">{label}</span>
          </button>
        )
      })}
    </div>
  )
}

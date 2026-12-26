import { useEffect, useRef, useState } from 'react'
import { getDigitTranslatePercent, splitOdometerChars } from '../../lib/numberOdometer'

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

/**
 * Quiet editorial numeric odometer for existing real counts.
 * - Tabular figures (`tabular-nums`) for zero horizontal jitter.
 * - ZERO animation on first paint; rolls digits via GPU `transform` only on subsequent value changes.
 * - Respects `prefers-reduced-motion` and never uses `transition: all`.
 */
export function NumberOdometer({ value, className = '' }) {
  const numericValue =
    value === null || value === undefined || value === '' ? 0 : value
  const strValue = String(numericValue)
  const chars = splitOdometerChars(numericValue)

  const prevValueRef = useRef(strValue)
  const [animateChanges, setAnimateChanges] = useState(false)

  useEffect(() => {
    if (prevValueRef.current !== strValue) {
      prevValueRef.current = strValue
      setAnimateChanges(true)
    }
  }, [strValue])

  return (
    <span
      data-odometer=""
      data-odometer-value={strValue}
      data-odometer-animated={animateChanges ? 'true' : 'false'}
      className={`inline-flex items-baseline tabular-nums leading-none ${className}`}
    >
      <span className="sr-only">{strValue}</span>
      <span aria-hidden="true" className="inline-flex items-baseline">
        {chars.map((slot) =>
          slot.isDigit ? (
            <span
              key={slot.key.replace(/-\w$/, '')}
              className="relative inline-block h-[1.08em] w-[0.62em] overflow-hidden align-baseline"
            >
              <span
                className={`flex flex-col items-center will-change-transform ${
                  animateChanges
                    ? 'transition-[transform] duration-[380ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none'
                    : 'transition-none'
                }`}
                style={{
                  transform: `translate3d(0, ${getDigitTranslatePercent(slot.digit)}%, 0)`,
                }}
              >
                {DIGITS.map((d) => (
                  <span
                    key={d}
                    className="flex h-[1.08em] items-center justify-center leading-none"
                  >
                    {d}
                  </span>
                ))}
              </span>
            </span>
          ) : (
            <span key={slot.key} className="inline-block leading-none">
              {slot.char}
            </span>
          )
        )}
      </span>
    </span>
  )
}

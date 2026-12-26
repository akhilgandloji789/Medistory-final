export function MedistoryLogo({
  variant = 'light',
  showWordmark = true,
  size = 'md',
  className = '',
}) {
  const isDark = variant === 'dark'
  const strokeColor = isDark ? '#F6F2DF' : '#1525A8'
  const wordColor = isDark ? '#F6F2DF' : '#1525A8'
  const accentColor = isDark ? '#F3E5A8' : '#11163A'
  const dims =
    size === 'sm'
      ? { icon: 'h-8 w-8', text: 'text-xl' }
      : size === 'lg'
        ? { icon: 'h-12 w-12', text: 'text-3xl' }
        : { icon: 'h-10 w-10', text: 'text-2xl' }

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        viewBox="0 0 68 72"
        className={`${dims.icon} shrink-0`}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        {/* Document body */}
        <path
          d="M21 8H42L56 22V55C56 59.9706 51.9706 64 47 64H21C16.0294 64 12 59.9706 12 55V17C12 12.0294 16.0294 8 21 8Z"
          fill={isDark ? '#0E1978' : '#FFFDF5'}
          stroke={strokeColor}
          strokeWidth="4.2"
          strokeLinejoin="round"
          className={!isDark ? 'medistory-logo-doc' : undefined}
        />
        {/* Folded corner */}
        <path
          d="M42 8V18C42 20.2091 43.7909 22 46 22H56L42 8Z"
          fill={isDark ? '#F6F2DF' : '#EFEAD5'}
          stroke={strokeColor}
          strokeWidth="3.2"
          strokeLinejoin="round"
          className={!isDark ? 'medistory-logo-fold' : undefined}
        />
        {/* Medical cross */}
        <path
          d="M26 17V31M19 24H33"
          stroke={isDark ? '#F6F2DF' : '#B91C1C'}
          strokeWidth="5.2"
          strokeLinecap="round"
        />
        {/* Subtle ECG pulse ribbon */}
        <path
          d="M15 41H25L29 33L34 47L39 38L43 41H53"
          stroke={strokeColor}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={!isDark ? 'medistory-logo-stroke' : undefined}
        />
        {/* Timeline connector + 3 clinical nodes */}
        <line
          x1="23"
          y1="54"
          x2="45"
          y2="54"
          stroke={strokeColor}
          strokeWidth="2.2"
          className={!isDark ? 'medistory-logo-stroke' : undefined}
        />
        <circle cx="23" cy="54" r="3" fill="#1F6B4B" />
        <circle cx="34" cy="54" r="3" fill={strokeColor} className={!isDark ? 'medistory-logo-node' : undefined} />
        <circle cx="45" cy="54" r="3" fill="#B91C1C" />
      </svg>

      {showWordmark && (
        <span
          className={`font-display font-bold lowercase tracking-[-0.03em] leading-none ${dims.text} ${!isDark ? 'medistory-logo-word' : ''}`}
          style={isDark ? { color: wordColor } : undefined}
        >
          medistor<span className={!isDark ? 'medistory-logo-accent' : undefined} style={isDark ? { color: accentColor } : undefined}>y</span>
        </span>
      )}
    </span>
  )
}

export function GoogleGLogo({ className = 'h-4 w-4' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.21-2.27H12v4.51h6.44a5.51 5.51 0 0 1-2.39 3.62v3.01h3.87c2.26-2.08 3.57-5.15 3.57-8.87Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3.01c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.28v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.27A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.27v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.37l4-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.63l4 3.1c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  )
}

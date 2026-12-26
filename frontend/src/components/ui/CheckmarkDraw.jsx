export function CheckmarkDraw({
  size = 16,
  tone = 'success',
  className = '',
  strokeWidth = 2,
  title = '',
}) {
  const colorClass =
    tone === 'accent'
      ? 'text-[#1525A8] checkmark-tone-accent'
      : tone === 'light'
        ? 'text-[#F6F2DF]'
        : 'text-[#1F6B4B] checkmark-tone-success'

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden={title ? undefined : 'true'}
      role={title ? 'img' : undefined}
      className={`checkmark-draw shrink-0 ${colorClass} ${className}`}
    >
      {title && <title>{title}</title>}
      <circle
        cx="12"
        cy="12"
        r="9.5"
        pathLength="100"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        className="checkmark-draw-circle"
      />
      <path
        d="M7.6 12.4L10.6 15.4L16.6 9.1"
        pathLength="100"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="checkmark-draw-tick"
      />
    </svg>
  )
}

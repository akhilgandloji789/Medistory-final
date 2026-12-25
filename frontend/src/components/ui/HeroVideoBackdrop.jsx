import { useEffect, useRef } from 'react'

export function HeroVideoBackdrop({ className = '' }) {
  const videoRef = useRef(null)

  useEffect(() => {
    const video = videoRef.current
    if (!video) return undefined
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => {
      if (media.matches) {
        video.pause()
        video.removeAttribute('autoplay')
      } else {
        video.play().catch(() => {})
      }
    }
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  return (
    <video
      ref={videoRef}
      autoPlay
      loop
      muted
      playsInline
      preload="auto"
      aria-hidden="true"
      className={`absolute inset-0 h-full w-full object-cover object-center pointer-events-none select-none ${className}`}
    >
      <source src="/hero-bg.mp4" type="video/mp4" />
    </video>
  )
}

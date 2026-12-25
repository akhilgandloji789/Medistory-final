import { useEffect, useState } from 'react'

function keyOutNearWhite(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0)
      const frame = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const pixels = frame.data
      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i]
        const g = pixels[i + 1]
        const b = pixels[i + 2]
        if (r > 246 && g > 246 && b > 246) {
          pixels[i + 3] = 0
        } else if (r > 232 && g > 232 && b > 232) {
          pixels[i + 3] = Math.min(pixels[i + 3], 90)
        }
      }
      ctx.putImageData(frame, 0, 0)
      resolve(canvas.toDataURL('image/png'))
    }
    img.onerror = reject
    img.src = src
  })
}

const NERVE_PATHS = [
  'M482 248 C478 290 476 340 482 392',
  'M482 300 C430 318 360 360 292 430 C250 478 228 540 214 610',
  'M482 300 C534 318 604 360 672 430 C714 478 736 540 750 610',
  'M482 392 C470 430 468 470 486 508',
  'M482 392 C510 424 528 456 522 498',
  'M482 508 C470 560 458 620 452 700 C446 790 448 880 456 980',
  'M482 508 C498 560 512 620 520 700 C528 790 526 880 518 980',
  'M456 980 C448 1080 446 1180 452 1288',
  'M518 980 C526 1080 528 1180 522 1288',
]

export function LivingAnatomy({
  className = '',
  showEcg = true,
  sex = '',
  alt = "Gray's Anatomy anterior muscle plate",
}) {
  const personalizedAlt = sex ? `${alt} personalized for ${sex}` : alt
  const [src, setSrc] = useState('/images/human-body-original.png')

  useEffect(() => {
    let active = true
    keyOutNearWhite('/images/human-body-original.png')
      .then((next) => {
        if (active) setSrc(next)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  return (
    <div className={`living-anatomy relative flex h-full w-full items-center justify-center ${className}`}>
      <div className="relative h-full max-w-full" style={{ aspectRatio: '964 / 1632' }}>
      <img
        src={src}
        alt={personalizedAlt}
        width="964"
        height="1632"
        className="relative z-10 h-full w-full object-contain object-center select-none pointer-events-none"
      />

      <svg
        className="living-anatomy-overlay pointer-events-none absolute inset-0 z-20 h-full w-full"
        viewBox="0 0 964 1632"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="nerve-stroke" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FB7185" />
            <stop offset="100%" stopColor="#EF4444" />
          </linearGradient>
          <linearGradient id="scan-beam" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FDE68A" stopOpacity="0" />
            <stop offset="50%" stopColor="#FEF3C7" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#FDE68A" stopOpacity="0" />
          </linearGradient>
        </defs>

        <g className="anatomy-skeleton-glow" fill="none" stroke="#FDE68A" strokeWidth="7" opacity="0.55">
          <path d="M392 318 C430 338 534 338 572 318" />
          <path d="M482 338 L482 470" />
          <path d="M430 360 C400 390 398 430 424 458" />
          <path d="M534 360 C564 390 566 430 540 458" />
          <path d="M424 392 C396 418 396 452 426 476" />
          <path d="M540 392 C568 418 568 452 538 476" />
          <circle cx="392" cy="318" r="10" />
          <circle cx="572" cy="318" r="10" />
          <circle cx="430" cy="980" r="12" />
          <circle cx="534" cy="980" r="12" />
        </g>

        <g className="anatomy-nerves" fill="none" stroke="url(#nerve-stroke)" strokeWidth="3.2" strokeLinecap="round">
          {NERVE_PATHS.map((d) => (
            <path key={d} d={d} className="anatomy-nerve-path" />
          ))}
        </g>

        <g className="anatomy-heart" transform="translate(518 438)">
          <circle className="anatomy-heart-ripple anatomy-heart-ripple-a" r="18" fill="none" stroke="#EF4444" strokeWidth="2" />
          <circle className="anatomy-heart-ripple anatomy-heart-ripple-b" r="18" fill="none" stroke="#FB7185" strokeWidth="1.5" />
          <circle className="anatomy-heart-core" r="11" fill="#EF4444" />
        </g>

        <rect className="anatomy-scan-beam" x="180" y="0" width="604" height="90" fill="url(#scan-beam)" />
      </svg>

      {showEcg && (
        <svg className="anatomy-ecg pointer-events-none absolute bottom-3 right-3 z-30 h-10 w-28" viewBox="0 0 140 40" aria-hidden="true">
          <path
            className="anatomy-ecg-line"
            d="M0 22 H18 L24 22 L30 8 L36 34 L42 22 H58 L64 22 L70 12 L76 30 L82 22 H140"
            fill="none"
            stroke="#EF4444"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
      </div>
    </div>
  )
}

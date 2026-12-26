import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  THEME_STORAGE_KEY,
  computeInkWipeRadius,
  normalizeTheme,
} from '../lib/themeWipe'

const ThemeContext = createContext(null)

function readInitialTheme() {
  if (typeof window === 'undefined') return 'light'
  try {
    const attr = document.documentElement.dataset.theme
    if (attr === 'night' || attr === 'light') return attr
    return normalizeTheme(window.localStorage.getItem(THEME_STORAGE_KEY))
  } catch {
    return 'light'
  }
}

function applyThemeToDom(nextTheme) {
  if (typeof document === 'undefined') return
  const normalized = normalizeTheme(nextTheme)
  document.documentElement.dataset.theme = normalized
  document.documentElement.style.colorScheme = normalized === 'night' ? 'dark' : 'light'
}

function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function getOriginPoint(event) {
  const target = event?.currentTarget
  if (target && typeof target.getBoundingClientRect === 'function') {
    const rect = target.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) {
      return {
        x: Math.round(rect.left + rect.width / 2),
        y: Math.round(rect.top + rect.height / 2),
      }
    }
  }
  if (Number.isFinite(event?.clientX) && Number.isFinite(event?.clientY)) {
    return { x: Math.round(event.clientX), y: Math.round(event.clientY) }
  }
  return {
    x: Math.round(window.innerWidth - 40),
    y: Math.round(32),
  }
}

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(readInitialTheme)
  const animatingRef = useRef(false)
  const fallbackOverlayRef = useRef(null)

  useEffect(() => {
    applyThemeToDom(theme)
  }, [theme])

  useEffect(() => {
    return () => {
      if (fallbackOverlayRef.current) {
        fallbackOverlayRef.current.remove()
        fallbackOverlayRef.current = null
      }
    }
  }, [])

  const persistTheme = useCallback((nextTheme) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme)
    } catch {
      // Ignore storage errors (private mode / restricted iframe)
    }
  }, [])

  const runFallbackInkWipe = useCallback((nextTheme, origin, endRadius) => {
    if (typeof document === 'undefined') {
      applyThemeToDom(nextTheme)
      setTheme(nextTheme)
      return
    }
    if (fallbackOverlayRef.current) {
      fallbackOverlayRef.current.remove()
      fallbackOverlayRef.current = null
    }
    const overlay = document.createElement('div')
    overlay.setAttribute('aria-hidden', 'true')
    overlay.style.position = 'fixed'
    overlay.style.inset = '0'
    overlay.style.zIndex = '9999'
    overlay.style.pointerEvents = 'none'
    overlay.style.backgroundColor = nextTheme === 'night' ? '#0D165E' : '#F6F2DF'
    overlay.style.clipPath = `circle(0px at ${origin.x}px ${origin.y}px)`
    document.body.appendChild(overlay)
    fallbackOverlayRef.current = overlay

    const expand = overlay.animate(
      [
        { clipPath: `circle(0px at ${origin.x}px ${origin.y}px)` },
        { clipPath: `circle(${endRadius}px at ${origin.x}px ${origin.y}px)` },
      ],
      {
        duration: 420,
        easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
        fill: 'forwards',
      }
    )

    expand.onfinish = () => {
      applyThemeToDom(nextTheme)
      setTheme(nextTheme)
      const fade = overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 180,
        easing: 'ease-out',
        fill: 'forwards',
      })
      fade.onfinish = () => {
        overlay.remove()
        if (fallbackOverlayRef.current === overlay) {
          fallbackOverlayRef.current = null
        }
        animatingRef.current = false
      }
    }
  }, [])

  const toggleTheme = useCallback(
    (event) => {
      const nextTheme = theme === 'night' ? 'light' : 'night'
      persistTheme(nextTheme)

      if (prefersReducedMotion() || typeof document === 'undefined') {
        applyThemeToDom(nextTheme)
        setTheme(nextTheme)
        return
      }

      if (animatingRef.current) return
      const origin = getOriginPoint(event)
      const endRadius = computeInkWipeRadius(
        origin.x,
        origin.y,
        window.innerWidth,
        window.innerHeight
      )

      if (typeof document.startViewTransition === 'function') {
        animatingRef.current = true
        try {
          document.documentElement.dataset.themeTransition = 'ink-wipe'
          const transition = document.startViewTransition(() => {
            flushSync(() => {
              applyThemeToDom(nextTheme)
              setTheme(nextTheme)
            })
          })

          transition.ready
            .then(() => {
              document.documentElement.animate(
                {
                  clipPath: [
                    `circle(0px at ${origin.x}px ${origin.y}px)`,
                    `circle(${endRadius}px at ${origin.x}px ${origin.y}px)`,
                  ],
                },
                {
                  duration: 500,
                  easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
                  pseudoElement: '::view-transition-new(root)',
                }
              )
            })
            .catch(() => {
              // Ignore aborted snapshot
            })

          transition.finished.finally(() => {
            delete document.documentElement.dataset.themeTransition
            animatingRef.current = false
          })
          return
        } catch {
          delete document.documentElement.dataset.themeTransition
          animatingRef.current = false
        }
      }

      animatingRef.current = true
      runFallbackInkWipe(nextTheme, origin, endRadius)
    },
    [persistTheme, runFallbackInkWipe, theme]
  )

  return (
    <ThemeContext.Provider
      value={{
        theme,
        isNight: theme === 'night',
        setTheme: (val) => {
          const normalized = normalizeTheme(val)
          persistTheme(normalized)
          applyThemeToDom(normalized)
          setTheme(normalized)
        },
        toggleTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider')
  }
  return ctx
}

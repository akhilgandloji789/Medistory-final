import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { AlertCircle, Info, X } from 'lucide-react'
import { CheckmarkDraw } from '../components/ui/CheckmarkDraw'

const ToastContext = createContext(null)
const MAX_VISIBLE_TOASTS = 4

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const [expanded, setExpanded] = useState(false)

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const notify = useCallback(
    (type, message) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      setToasts((prev) => [...prev, { id, type, message }].slice(-8))
      window.setTimeout(() => dismiss(id), 4500)
    },
    [dismiss]
  )

  const toast = useMemo(
    () => ({
      success: (msg) => notify('success', msg),
      error: (msg) => notify('error', msg),
      info: (msg) => notify('info', msg),
    }),
    [notify]
  )

  const visibleToasts = toasts.slice(-MAX_VISIBLE_TOASTS)

  return (
    <ToastContext.Provider value={toast}>
      {children}
      {visibleToasts.length > 0 && (
        <div
          aria-live="polite"
          aria-label="Notifications"
          onMouseEnter={() => setExpanded(true)}
          onMouseLeave={() => setExpanded(false)}
          onFocus={() => setExpanded(true)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) {
              setExpanded(false)
            }
          }}
          className="no-print fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] max-w-sm h-[84px] pointer-events-none"
        >
          {visibleToasts.map((item, idx) => {
            const depth = visibleToasts.length - 1 - idx
            const isError = item.type === 'error'
            const isSuccess = item.type === 'success'
            const Icon = isError ? AlertCircle : Info

            const translateY = expanded ? depth * -76 : depth * -10
            const scale = expanded ? 1 : Math.max(0.86, 1 - depth * 0.045)
            const opacity = expanded ? 1 : Math.max(0.42, 1 - depth * 0.18)

            return (
              <div
                key={item.id}
                role="status"
                style={{
                  transform: `translate3d(0, ${translateY}px, 0) scale(${scale})`,
                  opacity,
                  zIndex: visibleToasts.length - depth,
                  transformOrigin: 'bottom center',
                }}
                className={`toast-deck-enter pointer-events-auto absolute bottom-0 left-0 right-0 flex items-start gap-3 rounded-2xl border px-4 py-3 shadow-[0_14px_30px_-14px_rgba(13,22,94,0.28)] bg-[#FFFDF5] text-sm text-[#11163A] transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
                  isError
                    ? 'border-alert-red/45'
                    : isSuccess
                      ? 'border-success-green/45'
                      : 'border-[#DCD5B9]'
                }`}
              >
                {isSuccess ? (
                  <CheckmarkDraw size={18} tone="success" className="mt-0.5" />
                ) : (
                  <Icon
                    className={`h-5 w-5 shrink-0 mt-0.5 ${
                      isError ? 'text-alert-red' : 'text-secondary-navy'
                    }`}
                  />
                )}
                <p className="flex-1 leading-snug text-[13px]">{item.message}</p>
                <button
                  type="button"
                  onClick={() => dismiss(item.id)}
                  aria-label="Dismiss notification"
                  className="text-muted-slate hover:text-ink rounded-lg p-0.5 shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )
          })}
        </div>
      )}
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used within ToastProvider')
  return ctx
}

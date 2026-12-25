import { createContext, useCallback, useContext, useState } from 'react'
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react'

const ToastContext = createContext(null)

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const notify = useCallback(
    (type, message) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      setToasts((prev) => [...prev, { id, type, message }])
      setTimeout(() => dismiss(id), 4500)
    },
    [dismiss]
  )

  const toast = {
    success: (msg) => notify('success', msg),
    error: (msg) => notify('error', msg),
    info: (msg) => notify('info', msg),
  }

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div
        aria-live="polite"
        className="no-print fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full px-4 sm:px-0"
      >
        {toasts.map((item) => {
          const isError = item.type === 'error'
          const isSuccess = item.type === 'success'
          const Icon = isError ? AlertCircle : isSuccess ? CheckCircle2 : Info
          return (
            <div
              key={item.id}
              role="status"
              className={`flex items-start gap-3 rounded-[6px] border px-4 py-3 bg-parchment-elevated text-sm ${
                isError
                  ? 'border-alert-red/40 text-ink'
                  : isSuccess
                  ? 'border-success-green/40 text-ink'
                  : 'border-warm-border text-ink'
              }`}
            >
              <Icon
                className={`h-5 w-5 shrink-0 mt-0.5 ${
                  isError ? 'text-alert-red' : isSuccess ? 'text-success-green' : 'text-secondary-navy'
                }`}
              />
              <p className="flex-1 leading-snug">{item.message}</p>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label="Dismiss notification"
                className="text-muted-slate hover:text-ink rounded-[4px] p-0.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used within ToastProvider')
  return ctx
}

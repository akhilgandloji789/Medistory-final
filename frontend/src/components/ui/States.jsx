import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react'

export function LoadingSkeleton({ rows = 3 }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading content">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="h-16 w-full rounded-[22px] bg-white/60 animate-pulse"
        />
      ))}
    </div>
  )
}

export function EmptyState({ icon: Icon = Inbox, title, description, actionLabel, onAction }) {
  return (
    <div
      role="status"
      className="daylight-card flex flex-col items-center justify-center text-center px-6 py-12"
    >
      <div className="flex h-12 w-12 p-3 items-center justify-center rounded-full bg-soft-lavender/90 text-primary-navy mb-4">
        <Icon className="h-6 w-6" />
      </div>
      <h3 className="font-display text-base font-semibold text-primary-navy">{title}</h3>
      {description && <p className="mt-1.5 max-w-md text-sm text-muted-slate">{description}</p>}
      {actionLabel && onAction && (
        <button type="button" onClick={onAction} className="btn-ios-primary mt-5">
          {actionLabel}
        </button>
      )}
    </div>
  )
}

export function ErrorState({ title = 'Unable to load data', message, onRetry }) {
  return (
    <div
      role="alert"
      className="daylight-card flex flex-col items-center justify-center text-center px-6 py-10"
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-alert-red/10 text-alert-red mb-4">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <h3 className="font-display text-base font-semibold text-primary-navy">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-muted-slate">
        {message || 'Something went wrong while fetching records.'}
      </p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn-ios-secondary mt-5">
          <RefreshCw className="h-4 w-4" />
          Retry
        </button>
      )}
    </div>
  )
}

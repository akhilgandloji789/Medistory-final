import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileQuestion } from 'lucide-react'
import { apiRequest } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import { EmptyState, ErrorState, LoadingSkeleton } from '../ui/States'

export function MissingHistoryTab({ patientId }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const toast = useToast()

  const loadMissing = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest(`/patients/${patientId}/missing`)
      setItems(res.items || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadMissing()
  }, [patientId])

  const updateStatus = async (id, status) => {
    try {
      await apiRequest(`/missing/${id}`, { method: 'PATCH', body: { status } })
      toast.success(`Item marked ${status}.`)
      await loadMissing()
    } catch (err) {
      toast.error(err.message)
    }
  }

  if (loading) return <LoadingSkeleton rows={4} />
  if (error) return <ErrorState message={error} onRetry={loadMissing} />
  if (items.length === 0) {
    return (
      <EmptyState
        icon={CheckCircle2}
        title="No gaps flagged"
        description="All expected dates, referenced reports, and follow-ups were accounted for in uploaded records."
      />
    )
  }

  return (
    <div className="daylight-card overflow-hidden">
      <div className="divide-y divide-warm-border">
        {items.map((item) => (
          <div key={item.id} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-warm-canvas/50">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-xs font-semibold capitalize ${
                    item.status !== 'open'
                      ? 'bg-sage/25 text-success-green'
                      : item.priority === 'high'
                      ? 'bg-alert-red/15 text-alert-red'
                      : 'bg-soft-yellow/70 text-primary-navy'
                  }`}
                >
                  {item.status !== 'open' ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : item.priority === 'high' ? (
                    <AlertTriangle className="h-3.5 w-3.5" />
                  ) : (
                    <FileQuestion className="h-3.5 w-3.5" />
                  )}
                  {item.priority} · {item.status}
                </span>
                <span className="text-xs font-mono text-muted-slate">{item.type.replaceAll('_', ' ')}</span>
              </div>
              <p className="text-sm font-semibold text-primary-navy">{item.description}</p>
              <p className="text-xs text-muted-slate">{item.reason}</p>
            </div>

            {item.status === 'open' && (
              <div className="grid grid-cols-2 gap-2.5 w-full sm:w-auto sm:flex sm:shrink-0">
                <button
                  type="button"
                  onClick={() => updateStatus(item.id, 'reviewed')}
                  className="btn-ios-secondary w-full sm:w-auto px-3 sm:px-4 py-2 min-h-[40px] sm:min-h-[36px] text-xs"
                >
                  Mark Reviewed
                </button>
                <button
                  type="button"
                  onClick={() => updateStatus(item.id, 'resolved')}
                  className="btn-ios-primary w-full sm:w-auto px-3 sm:px-4 py-2 min-h-[40px] sm:min-h-[36px] text-xs"
                >
                  Resolve
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

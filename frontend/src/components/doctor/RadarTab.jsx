import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertCircle, AlertTriangle, CheckCircle2, ExternalLink, RotateCcw } from 'lucide-react'
import { apiRequest } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import { EmptyState, ErrorState, LoadingSkeleton } from '../ui/States'

export function ContradictionSeverityPill({ signal, severity, status }) {
  if (signal === 'green' || status === 'resolved' || status === 'reviewed') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-sage/25 px-3.5 py-1 text-xs font-semibold text-success-green capitalize">
        <CheckCircle2 className="h-3.5 w-3.5" />
        {status === 'resolved' ? 'Verified · Resolved' : 'Verified · Reviewed'}
      </span>
    )
  }
  if (signal === 'red') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-alert-red/15 px-3.5 py-1 text-xs font-semibold text-alert-red capitalize">
        <AlertCircle className="h-3.5 w-3.5" />
        High · Open
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-soft-yellow/70 px-3.5 py-1 text-xs font-semibold text-primary-navy capitalize">
      <AlertTriangle className="h-3.5 w-3.5" />
      {severity} · {status}
    </span>
  )
}

export function ContradictionCard({
  item,
  note = '',
  onNoteChange,
  onAction,
  busy = false,
  onOpenDocument,
  patientBadge = null,
}) {
  return (
    <article className="daylight-card p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            {patientBadge && (
              <Link
                to={`/doctor/patients/${patientBadge.id}?tab=radar`}
                className="rounded-full bg-primary-navy px-3 py-0.5 text-[11px] font-semibold text-parchment hover:opacity-90"
              >
                {patientBadge.full_name} ({patientBadge.patient_code})
              </Link>
            )}
            <span className="rounded-full bg-pale-lavender px-2.5 py-0.5 text-[11px] font-mono font-semibold tracking-normal text-secondary-navy">
              {item.type.replaceAll('_', ' ')}
            </span>
          </div>
          <p className="text-sm sm:text-base font-semibold text-primary-navy">{item.explanation}</p>
        </div>
        <ContradictionSeverityPill signal={item.ui_signal} severity={item.severity} status={item.status} />
      </div>

      {[item.fact_a, item.fact_b].some(Boolean) && (
        <div className="grid gap-3 md:grid-cols-2">
          {[item.fact_a, item.fact_b].filter(Boolean).map((fact, idx) => (
            <div
              key={`${item.id}-f-${idx}`}
              className="rounded-card border border-warm-border bg-warm-canvas p-4 space-y-1.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-secondary-navy">
                  Source {idx === 0 ? 'A' : 'B'}: {fact.document?.filename || 'Document'}
                </span>
                {onOpenDocument && (
                  <button
                    type="button"
                    onClick={() => onOpenDocument(fact.document_id, fact.source_page, fact.bbox, fact.source_text)}
                    className="btn-ios-soft px-3 py-1 min-h-[30px]"
                  >
                    p.{fact.source_page}
                    <ExternalLink className="h-3 w-3" />
                  </button>
                )}
              </div>
              <p className="text-ink font-semibold">
                {fact.name} {fact.dosage || fact.value ? `· ${fact.dosage || `${fact.value} ${fact.unit || ''}`}` : ''}
              </p>
              <p className="text-muted-slate">Date: {fact.event_date || 'Date unknown'}</p>
            </div>
          ))}
        </div>
      )}

      {item.resolution_note && (
        <p className="text-xs text-primary-navy bg-pale-lavender/65 rounded-ios px-4 py-2.5">
          Clinician verification note: {item.resolution_note}
        </p>
      )}

      {item.status === 'open' ? (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-3 border-t border-warm-border">
          <input
            type="text"
            aria-label="Clinician verification note"
            placeholder="Optional clinician verification note..."
            value={note}
            onChange={(e) => onNoteChange(e.target.value)}
            className="w-full sm:flex-1 sm:min-w-[200px] rounded-full border border-warm-border bg-warm-canvas px-4 py-2.5 min-h-[42px] sm:min-h-[38px] text-base sm:text-xs"
          />
          <div className="grid grid-cols-2 gap-2.5 w-full sm:w-auto sm:flex sm:shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={() => onAction(item.id, 'reviewed')}
              className="btn-ios-secondary w-full sm:w-auto px-3 sm:px-4 py-2 min-h-[42px] sm:min-h-[38px] text-xs disabled:opacity-60"
            >
              Mark Reviewed
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onAction(item.id, 'resolved')}
              className="btn-ios-primary w-full sm:w-auto px-3 sm:px-4 py-2 min-h-[42px] sm:min-h-[38px] text-xs disabled:opacity-60"
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              {busy ? (
                <span>Verifying...</span>
              ) : (
                <>
                  <span className="sm:hidden">Verify</span>
                  <span className="hidden sm:inline">Verify Contradiction</span>
                </>
              )}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 pt-3 border-t border-warm-border text-xs">
          <span className="text-success-green font-semibold flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Verified by clinician
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => onAction(item.id, 'open')}
            className="btn-ios-soft px-3.5 py-1.5 min-h-[36px] text-xs disabled:opacity-60"
          >
            <RotateCcw className="h-3 w-3" />
            Reopen
          </button>
        </div>
      )}
    </article>
  )
}

export function RadarTab({ patientId, onOpenDocument, onUpdated }) {
  const [items, setItems] = useState([])
  const [notes, setNotes] = useState({})
  const [filter, setFilter] = useState('all')
  const [busyId, setBusyId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const toast = useToast()

  const loadDiscrepancies = async (silent = false) => {
    if (!silent) setLoading(true)
    setError('')
    try {
      const res = await apiRequest(`/patients/${patientId}/discrepancies`)
      setItems(res.items || [])
    } catch (err) {
      setError(err.message)
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    loadDiscrepancies()
  }, [patientId])

  const handleResolve = async (id, status) => {
    setBusyId(id)
    try {
      await apiRequest(`/discrepancies/${id}`, {
        method: 'PATCH',
        body: { status, resolution_note: status === 'open' ? null : (notes[id] || null) },
      })
      toast.success(
        status === 'resolved'
          ? 'Contradiction verified and dashboard updated.'
          : status === 'reviewed'
            ? 'Contradiction marked reviewed and dashboard updated.'
            : 'Contradiction reopened.'
      )
      await loadDiscrepancies(true)
      await onUpdated?.()
    } catch (err) {
      toast.error(err.message)
    } finally {
      setBusyId('')
    }
  }

  if (loading) return <LoadingSkeleton rows={4} />
  if (error) return <ErrorState message={error} onRetry={loadDiscrepancies} />
  if (items.length === 0) {
    return (
      <EmptyState
        icon={CheckCircle2}
        title="No record conflicts detected"
        description="Deterministic contradiction checks found no conflicting medications, allergies, labs, or visits."
      />
    )
  }

  const openItems = items.filter((i) => i.status === 'open')
  const verifiedItems = items.filter((i) => i.status !== 'open')
  const visible =
    filter === 'open' ? openItems : filter === 'verified' ? verifiedItems : items

  return (
    <div className="space-y-4">
      <div className="daylight-card p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="grid grid-cols-3 gap-2 w-full sm:w-auto sm:inline-flex">
          {[
            { id: 'all', label: `All (${items.length})` },
            { id: 'open', label: `Open (${openItems.length})` },
            { id: 'verified', label: `Verified (${verifiedItems.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-full px-3 py-2 min-h-[38px] text-xs font-semibold text-center whitespace-nowrap transition-all ${
                filter === tab.id
                  ? 'bg-primary-navy text-parchment '
                  : 'bg-pale-lavender/80 text-primary-navy hover:bg-soft-lavender/70'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-slate px-2">
          {verifiedItems.length} of {items.length} contradiction{items.length === 1 ? '' : 's'} verified
        </p>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title={filter === 'open' ? 'All contradictions verified' : 'No verified contradictions yet'}
          description={
            filter === 'open'
              ? 'Every contradiction for this patient has been verified by a clinician.'
              : 'Use Verify Contradiction on open alerts to mark them verified.'
          }
        />
      ) : (
        visible.map((item) => (
          <ContradictionCard
            key={item.id}
            item={item}
            note={notes[item.id] || ''}
            onNoteChange={(val) => setNotes({ ...notes, [item.id]: val })}
            onAction={handleResolve}
            busy={busyId === item.id}
            onOpenDocument={onOpenDocument}
          />
        ))
      )}
    </div>
  )
}

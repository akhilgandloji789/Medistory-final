import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, MessageSquare, Sparkles } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { PATIENT_NAV } from '../../lib/nav'
import { apiRequest } from '../../lib/api'
import { ErrorState, LoadingSkeleton } from '../../components/ui/States'
import { DaylightWaveBackdrop } from '../../components/ui/DaylightAccents'
import { TimelineTab } from '../../components/doctor/TimelineTab'
import { DocumentViewerModal } from '../../components/doctor/DocumentViewerModal'
import { AnatomyExplorer } from '../../components/doctor/AnatomyExplorer'
import { useOpenPatientScope } from '../../hooks/useOpenPatientScope'

export function MyHistoryPage() {
  const navigate = useNavigate()
  const [patient, setPatient] = useState(null)
  const [documents, setDocuments] = useState([])
  const [insights, setInsights] = useState({ discrepancies: [], missing_items: [] })
  const [facts, setFacts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [viewer, setViewer] = useState(null)
  useOpenPatientScope(patient?.id || null)

  const loadRecord = async () => {
    setLoading(true)
    setError('')
    try {
      const [res, ins] = await Promise.all([apiRequest('/me/record'), apiRequest('/me/insights')])
      setPatient(res.patient)
      setDocuments(res.documents || [])
      setInsights({
        discrepancies: ins.discrepancies || [],
        missing_items: ins.missing_items || [],
      })
      if (Array.isArray(res.facts) && res.facts.length > 0) {
        setFacts(res.facts)
      } else if (res.patient?.id) {
        const tl = await apiRequest(`/patients/${res.patient.id}/timeline?limit=200`).catch(() => ({}))
        setFacts(
          [
            ...(tl.dated || []),
            ...(tl.date_unknown || []),
            ...(tl.items || []),
          ]
            .filter((item) => item.entry_type === 'fact' || (item.entry_type !== 'visit' && item.category))
            .map((item) => item.fact || item)
        )
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadRecord()
  }, [])

  const openAlerts = [
    ...insights.discrepancies.filter((d) => d.status === 'open').map((d) => ({ ...d, kind: 'Interaction / Conflict' })),
    ...insights.missing_items.filter((m) => m.status === 'open').map((m) => ({ ...m, kind: 'Missing Follow-up' })),
  ]
  const verifiedDiscrepancies = insights.discrepancies.filter((d) => d.status !== 'open')

  return (
    <AppShell
      title="My Health Timeline"
      subtitle="Chronological history with exact document dates, click-to-verify sources, and clinical attention highlights"
      navItems={PATIENT_NAV}
    >
      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadRecord} />
      ) : patient && (
        <div className="space-y-6">
          <section className="daylight-lavender-card relative overflow-hidden p-5 flex flex-wrap items-center justify-between gap-4">
            <DaylightWaveBackdrop variant="lavender" />
            <div className="relative z-10 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-secondary-navy shadow-card">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-primary-navy">
                  {openAlerts.length > 0
                    ? `${openAlerts.length} clinical item${openAlerts.length === 1 ? '' : 's'} flagged for clinician review`
                    : 'Unified 5-minute clinical timeline'}
                </p>
                <p className="text-xs text-secondary-navy/90">
                  Every statement below links directly to its original PDF page and date. For clinician review, not a diagnosis.
                </p>
              </div>
            </div>
            <Link to="/patient/chat" className="relative z-10 btn-ios-primary px-4 py-2 min-h-[38px] text-xs">
              <MessageSquare className="h-4 w-4" />
              Ask Medistory AI
            </Link>
          </section>

          {openAlerts.length > 0 && (
            <section className="daylight-card p-5 space-y-3">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-alert-red flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" />
                Highlights Needing Attention (Not a Diagnosis)
              </h2>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {openAlerts.slice(0, 6).map((item) => (
                  <div
                    key={item.id}
                    className="rounded-[18px] bg-alert-red/10 p-3.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-primary-navy">
                        {item.type?.replace(/_/g, ' ') || item.kind}
                      </span>
                      <span className="rounded-full bg-alert-red/15 px-2 py-0.5 text-[10px] font-bold uppercase text-alert-red">
                        {item.severity || item.priority || 'review'}
                      </span>
                    </div>
                    <p className="text-ink leading-relaxed">{item.explanation || item.description}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {verifiedDiscrepancies.length > 0 && (
            <section className="daylight-card p-5 space-y-3">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-success-green flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4" />
                Clinician-Verified Contradictions ({verifiedDiscrepancies.length})
              </h2>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {verifiedDiscrepancies.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-[18px] bg-sage/20 p-3.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-primary-navy">
                        {item.type?.replace(/_/g, ' ') || 'Record Conflict'}
                      </span>
                      <span className="rounded-full bg-sage/30 px-2.5 py-0.5 text-[10px] font-bold uppercase text-success-green">
                        {item.status === 'resolved' ? 'Verified · Resolved' : 'Reviewed'}
                      </span>
                    </div>
                    <p className="text-ink leading-relaxed">{item.explanation}</p>
                    {item.resolution_note && (
                      <p className="text-[11px] text-secondary-navy font-medium pt-0.5">
                        Doctor note: {item.resolution_note}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          <AnatomyExplorer
            patient={patient}
            documents={documents}
            facts={facts}
            discrepancies={insights.discrepancies}
            onRequestUpload={() => navigate('/patient/documents')}
            onRequestCamera={() => navigate('/patient/documents')}
            onOpenDocument={(documentId, page, bbox, quoteText) =>
              setViewer({ documentId, page, bbox, quoteText })
            }
          />

          <TimelineTab
            patientId={patient.id}
            canEditFacts={false}
            onOpenDocument={(documentId, page, bbox, quoteText) =>
              setViewer({ documentId, page, bbox, quoteText })
            }
          />
        </div>
      )}

      {viewer && (
        <DocumentViewerModal
          documentId={viewer.documentId}
          initialPage={viewer.page}
          bbox={viewer.bbox}
          quoteText={viewer.quoteText}
          onClose={() => setViewer(null)}
        />
      )}
    </AppShell>
  )
}

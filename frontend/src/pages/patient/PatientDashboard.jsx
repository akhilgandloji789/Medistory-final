import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, CheckCircle2, QrCode } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { PATIENT_NAV } from '../../lib/nav'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { apiRequest } from '../../lib/api'
import { ErrorState, LoadingSkeleton } from '../../components/ui/States'
import { BalanceRing, DaylightWaveBackdrop } from '../../components/ui/DaylightAccents'
import { AnatomyExplorer } from '../../components/doctor/AnatomyExplorer'
import { DocumentViewerModal } from '../../components/doctor/DocumentViewerModal'
import { CameraCaptureModal } from '../../components/ui/CameraCaptureModal'
import { NumberOdometer } from '../../components/ui/NumberOdometer'
import { useOpenPatientScope } from '../../hooks/useOpenPatientScope'

export function PatientDashboard() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const [accessRows, setAccessRows] = useState([])
  const [record, setRecord] = useState(null)
  const [insights, setInsights] = useState({ discrepancies: [], missing_items: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [viewer, setViewer] = useState(null)
  const [cameraOpen, setCameraOpen] = useState(false)
  useOpenPatientScope(record?.patient?.id || null)

  const loadSummary = async (silent = false) => {
    if (!silent) setLoading(true)
    setError('')
    try {
      const [accRes, recRes, insRes] = await Promise.all([
        apiRequest('/me/access'),
        apiRequest('/me/record'),
        apiRequest('/me/insights').catch(() => ({ discrepancies: [], missing_items: [] })),
      ])
      setAccessRows(accRes.items || [])
      setRecord(recRes)
      setInsights({
        discrepancies: insRes.discrepancies || [],
        missing_items: insRes.missing_items || [],
      })
    } catch (err) {
      setError(err.message)
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    loadSummary()
  }, [])

  const handleCameraCapture = async (file) => {
    setCameraOpen(false)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const uploaded = await apiRequest('/me/documents', {
        method: 'POST',
        body: formData,
        isFormData: true,
      })
      const docId = uploaded?.document?.id
      if (docId) {
        const procRes = await apiRequest(`/me/documents/${docId}/process`, { method: 'POST' })
        toast.success(`Processed ${file.name} (${procRes.facts_count || 0} facts) & updated your anatomy view.`)
      } else {
        toast.success(`Uploaded ${file.name}.`)
      }
      await loadSummary(true)
    } catch (err) {
      toast.error(err.message || 'Could not upload captured report.')
    }
  }

  const pendingCount = accessRows.filter((r) => r.status === 'pending').length
  const activeCount = accessRows.filter((r) => r.status === 'active').length
  const factsCount = record?.facts?.length ?? 0
  const docsCount = record?.documents?.length ?? 0
  const verifiedFacts = (record?.facts || []).filter((f) => f.verification_status === 'verified').length
  const openDisc = insights.discrepancies.filter((d) => d.status === 'open').length
  const verifiedDisc = insights.discrepancies.filter((d) => d.status !== 'open').length
  const totalCheckItems = factsCount + openDisc + verifiedDisc
  const verifiedPct = totalCheckItems > 0 ? ((verifiedFacts + verifiedDisc) / totalCheckItems) * 100 : 100
  const patientSubject = record?.patient || profile

  return (
    <AppShell
      title={`Good day, ${profile?.full_name || 'Patient'}`}
      subtitle="Your health summary & access overview"
      navItems={PATIENT_NAV}
    >
      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadSummary} />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="lg:col-span-5 daylight-card relative overflow-hidden p-6 flex items-center justify-between gap-4">
              <DaylightWaveBackdrop variant="lavender" />
              <div className="relative z-10 space-y-1.5">
                <h2 className="font-display text-xl font-bold text-primary-navy">My Health Story</h2>
                <p className="text-xs text-muted-slate">
                  <NumberOdometer value={factsCount} /> facts · <NumberOdometer value={docsCount} /> PDFs
                </p>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="inline-flex items-center gap-1 rounded-full bg-sage/25 px-2.5 py-0.5 text-[11px] font-semibold text-success-green">
                    <CheckCircle2 className="h-3 w-3" />
                    <NumberOdometer value={verifiedDisc} /> verified conflict{verifiedDisc === 1 ? '' : 's'}
                  </span>
                  {openDisc > 0 && (
                    <Link
                      to="/patient/history"
                      className="rounded-full bg-alert-red/10 px-2.5 py-0.5 text-[11px] font-semibold text-alert-red hover:bg-alert-red/20"
                    >
                      <NumberOdometer value={openDisc} /> open alert{openDisc === 1 ? '' : 's'}
                    </Link>
                  )}
                </div>
              </div>
              <div className="relative z-10">
                <BalanceRing percent={verifiedPct} label="Verified" caption={`${docsCount} PDFs`} />
              </div>
            </div>

            <div className="lg:col-span-7 daylight-lavender-card relative overflow-hidden p-6 flex flex-col justify-between">
              <DaylightWaveBackdrop variant="lavender" />
              <div className="relative z-10 max-w-md space-y-1.5">
                <h2 className="font-display text-2xl font-bold text-primary-navy leading-snug">
                  You control who sees your medical story
                </h2>
                <p className="text-xs text-secondary-navy/85">
                  <NumberOdometer value={activeCount} /> active doctor{activeCount === 1 ? '' : 's'} · <NumberOdometer value={pendingCount} /> pending
                </p>
              </div>
              <div className="relative z-10 mt-4 grid grid-cols-2 gap-2.5 w-full sm:w-auto sm:flex sm:flex-wrap sm:gap-3">
                <Link to="/patient/access" className="btn-ios-primary w-full sm:w-auto px-3 sm:px-5">
                  <span className="sm:hidden">Doctor Access</span>
                  <span className="hidden sm:inline">Manage Doctor Access</span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </Link>
                <Link to="/patient/medistory-id" className="btn-ios-secondary w-full sm:w-auto px-3 sm:px-5">
                  <QrCode className="h-4 w-4 shrink-0" />
                  <span>MedistoryID</span>
                </Link>
              </div>
            </div>
          </div>

          <AnatomyExplorer
            patient={patientSubject}
            documents={record?.documents || []}
            facts={record?.facts || []}
            discrepancies={insights.discrepancies || []}
            onRequestUpload={() => navigate('/patient/documents')}
            onRequestCamera={() => setCameraOpen(true)}
            onOpenDocument={(documentId, page, bbox, quoteText) =>
              setViewer({ documentId, page: page || 1, bbox, quoteText })
            }
          />
        </div>
      )}

      {cameraOpen && (
        <CameraCaptureModal
          open={cameraOpen}
          title="Capture Medical Report or Prescription"
          subtitle="Take a clear photo to process and map findings onto your anatomy view."
          onCapture={handleCameraCapture}
          onFallbackUpload={() => {
            setCameraOpen(false)
            navigate('/patient/documents')
          }}
          onClose={() => setCameraOpen(false)}
        />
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

import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ExternalLink,
  FileText,
  Upload,
  CheckCircle2,
  AlertCircle,
  Clock,
  RefreshCw,
} from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { DOCTOR_NAV } from '../../lib/nav'
import { apiRequest } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/ui/States'
import { DaylightWaveBackdrop } from '../../components/ui/DaylightAccents'
import { TimelineTab } from '../../components/doctor/TimelineTab'
import { CompareTab } from '../../components/doctor/CompareTab'
import { RadarTab } from '../../components/doctor/RadarTab'
import { BriefTab } from '../../components/doctor/BriefTab'
import { MissingHistoryTab } from '../../components/doctor/MissingHistoryTab'
import { ChatTab } from '../../components/doctor/ChatTab'
import { DocumentViewerModal } from '../../components/doctor/DocumentViewerModal'
import { VoiceCommandBar } from '../../components/voice/VoiceCommandBar'
import { ReportCaptureBar } from '../../components/upload/ReportCaptureBar'
import { useClinicalFocus } from '../../context/ClinicalFocusContext'
import { AnatomyExplorer } from '../../components/doctor/AnatomyExplorer'
import { AnatomyUnlockPrompt } from '../../components/doctor/AnatomyUnlockPrompt'
import { buildOrganHotspots, hasProcessedReport } from '../../lib/organHotspots'

const VALID_TABS = new Set(['overview', 'timeline', 'compare', 'radar', 'brief', 'missing', 'documents', 'chat'])

export function PatientDetailPage() {
  const { patientId } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const initialTabParam = searchParams.get('tab')
  const [overview, setOverview] = useState(null)
  const [documents, setDocuments] = useState([])
  const [activeTab, setActiveTab] = useState(VALID_TABS.has(initialTabParam) ? initialTabParam : 'overview')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [uploadQueue, setUploadQueue] = useState([])
  const [uploading, setUploading] = useState(false)
  const [viewer, setViewer] = useState(null)
  const toast = useToast()
  const focus = useClinicalFocus()

  useEffect(() => {
    const t = searchParams.get('tab')
    if (VALID_TABS.has(t)) {
      setActiveTab(t)
    }
  }, [searchParams])

  const selectTab = (tabId) => {
    setActiveTab(tabId)
    const next = new URLSearchParams(searchParams)
    if (tabId === 'overview') next.delete('tab')
    else next.set('tab', tabId)
    setSearchParams(next, { replace: true })
  }

  const loadPatient = async () => {
    setLoading(true)
    setError('')
    try {
      const [ov, docs] = await Promise.all([
        apiRequest(`/patients/${patientId}/overview`),
        apiRequest(`/patients/${patientId}/documents`),
      ])
      setOverview(ov)
      setDocuments(docs.items || [])
      try {
        const snap = await apiRequest(`/api/voice/snapshot/${patientId}`)
        focus.pinSnapshot(patientId, snap)
        if (snap.organ_hotspots) focus.setOrganHotspots(snap.organ_hotspots)
      } catch {
        focus.invalidateSnapshot(patientId)
      }
      const processed = hasProcessedReport({ documents: docs.items || [] })
      if (processed) {
        const pinned = focus.getPinnedSnapshot(patientId)
        if (pinned?.organ_hotspots) {
          focus.setOrganHotspots(pinned.organ_hotspots)
        } else {
          try {
            const organs = await apiRequest(`/api/voice/organs/${patientId}`)
            focus.setOrganHotspots(organs.organ_hotspots || [])
          } catch {
            focus.setOrganHotspots(buildOrganHotspots(ov.medications || []))
          }
        }
      } else {
        focus.setOrganHotspots([])
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const refreshOverviewSilently = async () => {
    try {
      const ov = await apiRequest(`/patients/${patientId}/overview`)
      setOverview(ov)
    } catch {
      // Ignore silent refresh error
    }
  }

  useEffect(() => {
    loadPatient()
  }, [patientId])

  const updateQueueRow = (id, patch) => {
    setUploadQueue((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)))
  }

  const handleFileQueue = async (incoming) => {
    const files = Array.isArray(incoming) ? incoming : Array.from(incoming?.target?.files || [])
    if (incoming?.target) incoming.target.value = ''
    if (!files.length) return

    const initial = files.map((file, idx) => ({
      id: `${Date.now()}-${idx}`,
      file,
      name: file.name,
      status: 'queued',
      message: 'Waiting in queue',
    }))
    setUploadQueue(initial)
    setUploading(true)

    for (const item of initial) {
      updateQueueRow(item.id, { status: 'uploading', message: 'Uploading to private storage...' })
      try {
        const formData = new FormData()
        formData.append('file', item.file)
        const uploaded = await apiRequest(`/patients/${patientId}/documents`, {
          method: 'POST',
          body: formData,
          isFormData: true,
        })
        const docId = uploaded.document.id
        updateQueueRow(item.id, { status: 'extracting', message: 'Extracting & analysing...' })

        const procRes = await apiRequest(`/documents/${docId}/process`, { method: 'POST' })
        if (procRes.document?.processing_status === 'failed') {
          updateQueueRow(item.id, {
            status: 'failed',
            message: procRes.document.error_message || 'Processing failed',
          })
          toast.error(`${item.name}: ${procRes.document.error_message}`)
        } else {
          updateQueueRow(item.id, {
            status: 'done',
            message: `Done (${procRes.facts_count} facts extracted)`,
          })
          toast.success(`Processed ${item.name} (${procRes.facts_count} facts)`)
        }
      } catch (err) {
        updateQueueRow(item.id, { status: 'failed', message: err.message })
        toast.error(`${item.name}: ${err.message}`)
      }
    }
    setUploading(false)
    focus.invalidateSnapshot(patientId)
    await loadPatient()
  }

  const retryProcess = async (docId, confirmIdentity = false) => {
    try {
      toast.info('Re-processing document...')
      const res = await apiRequest(
        `/documents/${docId}/process?confirm_identity=${confirmIdentity ? 'true' : 'false'}`,
        { method: 'POST' }
      )
      if (res.document?.processing_status === 'failed') {
        toast.error(res.document.error_message || 'Processing failed')
      } else {
        toast.success(`Extracted ${res.facts_count} facts.`)
      }
      focus.invalidateSnapshot(patientId)
      await loadPatient()
    } catch (err) {
      toast.error(err.message)
    }
  }

  const openSignedPdf = (docId, page = 1, bbox = null, quoteText = '') => {
    setViewer({ documentId: docId, page: page || 1, bbox, quoteText })
  }

  const patient = overview?.patient

  return (
    <AppShell
      title={patient ? patient.full_name : 'Patient Record'}
      subtitle={patient ? `Code ${patient.patient_code}, synthetic record` : 'Loading patient chart'}
      navItems={DOCTOR_NAV}
    >
      <div className="no-print mb-4">
        <Link
          to="/doctor/patients"
          className="btn-ios-secondary px-4 py-1.5 min-h-[34px] text-xs"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Patient Directory
        </Link>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadPatient} />
      ) : (
        <div className="space-y-6">
          <section className="no-print daylight-card relative overflow-hidden p-6 space-y-4">
            <DaylightWaveBackdrop variant="lavender" />
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-pale-lavender px-3 py-1 font-mono text-xs font-semibold text-secondary-navy">
                    {patient.patient_code}
                  </span>
                  <span className="rounded-full bg-sage/25 px-3 py-1 text-xs font-semibold text-success-green">
                    Synthetic Patient
                  </span>
                </div>
                <h2 className="mt-2 font-display text-xl font-semibold text-primary-navy">{patient.full_name}</h2>
                <p className="text-sm text-muted-slate">
                  DOB {patient.date_of_birth || 'Unknown'}, sex {patient.sex || 'N/A'}, blood {patient.blood_group || 'N/A'}
                </p>
              </div>
            </div>

            <div className="relative z-10 grid grid-cols-2 gap-2 pt-2 sm:flex sm:flex-wrap">
              {[
                { id: 'overview', label: 'Overview', mobileLabel: 'Overview' },
                { id: 'timeline', label: 'Timeline', mobileLabel: 'Timeline' },
                { id: 'compare', label: 'Compare', mobileLabel: 'Compare' },
                {
                  id: 'radar',
                  label: `Radar (${overview?.counts?.open_discrepancies ?? 0})`,
                  mobileLabel: `Radar (${overview?.counts?.open_discrepancies ?? 0})`,
                },
                { id: 'brief', label: 'Brief', mobileLabel: 'Brief' },
                {
                  id: 'missing',
                  label: `Missing History (${overview?.counts?.open_missing ?? 0})`,
                  mobileLabel: `Missing (${overview?.counts?.open_missing ?? 0})`,
                },
                {
                  id: 'documents',
                  label: `Documents & Upload (${documents.length})`,
                  mobileLabel: `Docs (${documents.length})`,
                },
                { id: 'chat', label: 'AI Chat', mobileLabel: 'AI Chat' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => selectTab(tab.id)}
                  className={`inline-flex items-center justify-center rounded-[4px] px-3 sm:px-4 py-2 min-h-[40px] sm:min-h-[36px] text-xs sm:text-sm font-semibold whitespace-nowrap ${
                    activeTab === tab.id
                      ? 'bg-cobalt text-parchment'
                      : 'bg-parchment text-ink hairline hover:bg-parchment-recessed'
                  }`}
                >
                  <span className="sm:hidden">{tab.mobileLabel}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                </button>
              ))}
            </div>
          </section>

          <VoiceCommandBar
            patientId={patientId}
            onAction={(payload) => {
              if (payload.action === 'open_reports') selectTab('documents')
              if (payload.action === 'ask_timeline') selectTab('timeline')
              if (payload.action === 'guide_upload') selectTab('documents')
            }}
          />

          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="daylight-card p-5">
                  <p className="text-xs tracking-normal text-muted-slate">Documents</p>
                  <p className="mt-1 font-display text-2xl font-semibold text-primary-navy">
                    {overview?.counts?.documents ?? 0}
                  </p>
                </div>
                <div className="daylight-card p-5">
                  <p className="text-xs tracking-normal text-muted-slate">Extracted Facts</p>
                  <p className="mt-1 font-display text-2xl font-semibold text-primary-navy">
                    {overview?.counts?.facts ?? 0}
                  </p>
                </div>
                <div className="daylight-card p-5">
                  <p className="text-xs tracking-normal text-muted-slate">Open Conflicts</p>
                  <p className="mt-1 font-display text-2xl font-semibold text-alert-red">
                    {overview?.counts?.open_discrepancies ?? 0}
                  </p>
                </div>
                <div className="daylight-card p-5">
                  <p className="text-xs tracking-normal text-muted-slate">Not Found Items</p>
                  <p className="mt-1 font-display text-2xl font-semibold text-primary-navy">
                    {overview?.counts?.open_missing ?? 0}
                  </p>
                </div>
              </div>

              {hasProcessedReport({ documents }) ? (
                <AnatomyExplorer
                  facts={[...(overview?.medications || []), ...(overview?.allergies || [])]}
                  hotspots={focus.organHotspots}
                  sex={patient?.sex || ''}
                />
              ) : (
                <AnatomyUnlockPrompt onUpload={() => selectTab('documents')} />
              )}

              <div className="grid gap-4 md:grid-cols-2">
                <section className="daylight-card p-6 space-y-3">
                  <h3 className="font-display text-sm font-semibold text-primary-navy">
                    Documented Medications & Allergies
                  </h3>
                  <div className="space-y-2 text-xs">
                    {(overview?.allergies || []).map((a) => (
                      <div key={a.id} className="rounded-ios bg-alert-red/10 px-4 py-2.5 text-alert-red font-semibold">
                        Allergy: {a.name} ({a.event_date || 'date unknown'})
                      </div>
                    ))}
                    {(overview?.medications || []).map((m) => (
                      <div key={m.id} className="rounded-ios bg-warm-canvas border border-warm-border px-4 py-2.5 text-ink">
                        <span className="font-semibold text-primary-navy">{m.name}</span> {m.dosage || ''} {m.frequency || ''} ·{' '}
                        <span className="text-muted-slate">{m.event_date || 'date unknown'}</span>
                      </div>
                    ))}
                    {!(overview?.allergies?.length || overview?.medications?.length) && (
                      <p className="text-muted-slate">No medications or allergies extracted yet.</p>
                    )}
                  </div>
                </section>

                <section className="daylight-card p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-semibold text-primary-navy">Open Conflict Alerts</h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('radar')}
                      className="btn-ios-soft px-3 py-1 min-h-[28px]"
                    >
                      Open Radar
                    </button>
                  </div>
                  {(overview?.open_discrepancies || []).length === 0 ? (
                    <p className="text-xs text-muted-slate">No open record conflicts.</p>
                  ) : (
                    <ul className="space-y-2 text-xs">
                      {overview.open_discrepancies.slice(0, 4).map((d) => (
                        <li
                          key={d.id}
                          className="rounded-ios border border-alert-red/30 bg-alert-red/5 px-4 py-2.5 text-ink"
                        >
                          {d.explanation}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          )}

          {activeTab === 'timeline' && (
            <TimelineTab patientId={patientId} canEditFacts onOpenDocument={openSignedPdf} />
          )}

          {activeTab === 'compare' && (
            <CompareTab patientId={patientId} onOpenDocument={openSignedPdf} />
          )}

          {activeTab === 'radar' && (
            <RadarTab
              patientId={patientId}
              onOpenDocument={openSignedPdf}
              onUpdated={refreshOverviewSilently}
            />
          )}

          {activeTab === 'brief' && (
            <BriefTab patientId={patientId} onOpenDocument={openSignedPdf} />
          )}

          {activeTab === 'missing' && <MissingHistoryTab patientId={patientId} />}

          {activeTab === 'chat' && (
            <ChatTab patientId={patientId} onOpenDocument={openSignedPdf} />
          )}

          {activeTab === 'documents' && (
            <div className="space-y-6">
              <section className="daylight-card p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="font-display text-base font-semibold text-primary-navy">
                      Upload & Extract Medical PDFs
                    </h3>
                    <p className="text-xs text-muted-slate mt-0.5">
                      PDF or photo (max 15 MB). Upload a file; the report date is detected and placed on the timeline.
                    </p>
                  </div>
                  <ReportCaptureBar disabled={uploading} uploading={uploading} onFiles={handleFileQueue} />
                </div>

                {uploadQueue.length > 0 && (
                  <ul className="mt-4 space-y-2">
                    {uploadQueue.map((q) => (
                      <li
                        key={q.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-ios border border-warm-border bg-warm-canvas px-4 py-2.5 text-sm"
                      >
                        <span className="font-medium text-ink truncate">{q.name}</span>
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium capitalize">
                          {q.status === 'done' ? (
                            <CheckCircle2 className="h-4 w-4 text-success-green" />
                          ) : q.status === 'failed' ? (
                            <AlertCircle className="h-4 w-4 text-alert-red" />
                          ) : (
                            <Clock className="h-4 w-4 text-secondary-navy" />
                          )}
                          {q.status} {q.message ? `· ${q.message}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {documents.length === 0 ? (
                <EmptyState
                  icon={FileText}
                  title="No documents uploaded yet"
                  description="Upload a patient PDF above to extract structured clinical facts."
                />
              ) : (
                <div className="daylight-card overflow-hidden">
                  <div className="divide-y divide-warm-border">
                    {documents.map((doc) => (
                      <div key={doc.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 hover:bg-warm-canvas/60">
                        <div className="min-w-0">
                          <p className="font-semibold text-primary-navy truncate">{doc.filename}</p>
                          <p className="text-xs text-muted-slate mt-0.5">
                            {doc.hospital_name || '—'} · {doc.document_date || 'Date unknown'} · {doc.page_count} pages
                          </p>
                          {doc.error_message && (
                            <p className="text-xs text-alert-red mt-1">{doc.error_message}</p>
                          )}
                        </div>
                        <div className="w-full sm:w-auto flex flex-col sm:flex-row sm:items-center gap-2">
                          <span
                            className={`inline-flex w-fit rounded-full px-3 py-1 text-xs font-semibold capitalize ${
                              doc.processing_status === 'done'
                                ? 'bg-sage/25 text-success-green'
                                : doc.processing_status === 'failed'
                                ? 'bg-alert-red/10 text-alert-red'
                                : 'bg-pale-lavender text-secondary-navy'
                            }`}
                          >
                            {doc.processing_status}
                          </span>
                          <div
                            className={`w-full sm:w-auto ${
                              doc.processing_status === 'uploaded' || doc.processing_status === 'failed'
                                ? 'grid grid-cols-2 gap-2 sm:flex sm:items-center'
                                : 'flex sm:items-center'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => openSignedPdf(doc.id, 1)}
                              className="btn-ios-secondary w-full sm:w-auto px-3.5 py-2 min-h-[40px] sm:min-h-[34px] text-xs"
                            >
                              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                              View
                            </button>
                            {(doc.processing_status === 'uploaded' || doc.processing_status === 'failed') && (
                              <button
                                type="button"
                                onClick={() =>
                                  retryProcess(
                                    doc.id,
                                    Boolean(doc.error_message && doc.error_message.includes('identity'))
                                  )
                                }
                                className="btn-ios-primary w-full sm:w-auto px-3.5 py-2 min-h-[40px] sm:min-h-[34px] text-xs"
                              >
                                <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                                {doc.processing_status === 'failed' ? 'Retry' : 'Process'}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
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

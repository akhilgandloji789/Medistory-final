import { useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Camera,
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
import { CameraCaptureModal } from '../../components/ui/CameraCaptureModal'
import { SlidingToggle } from '../../components/ui/SlidingToggle'
import { TimelineTab } from '../../components/doctor/TimelineTab'
import { CompareTab } from '../../components/doctor/CompareTab'
import { RadarTab } from '../../components/doctor/RadarTab'
import { BriefTab } from '../../components/doctor/BriefTab'
import { MissingHistoryTab } from '../../components/doctor/MissingHistoryTab'
import { ChatTab } from '../../components/doctor/ChatTab'
import { DocumentViewerModal } from '../../components/doctor/DocumentViewerModal'
import { AnatomyExplorer } from '../../components/doctor/AnatomyExplorer'
import { NumberOdometer } from '../../components/ui/NumberOdometer'
import { useOpenPatientScope } from '../../hooks/useOpenPatientScope'

const VALID_TABS = new Set(['overview', 'anatomy', 'timeline', 'compare', 'radar', 'brief', 'missing', 'documents', 'chat'])

export function PatientDetailPage() {
  const { patientId } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const initialTabParam = searchParams.get('tab')
  const [overview, setOverview] = useState(null)
  const [documents, setDocuments] = useState([])
  const [patientFacts, setPatientFacts] = useState([])
  const [activeTab, setActiveTab] = useState(VALID_TABS.has(initialTabParam) ? initialTabParam : 'overview')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [uploadQueue, setUploadQueue] = useState([])
  const [uploading, setUploading] = useState(false)
  const [viewer, setViewer] = useState(null)
  const [cameraOpen, setCameraOpen] = useState(false)
  useOpenPatientScope(patientId || null)
  const fileInputRef = useRef(null)
  const toast = useToast()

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
      const [ov, docs, timeline] = await Promise.all([
        apiRequest(`/patients/${patientId}/overview`),
        apiRequest(`/patients/${patientId}/documents`),
        apiRequest(`/patients/${patientId}/timeline?limit=200`).catch(() => ({ items: [] })),
      ])
      setOverview(ov)
      setDocuments(docs.items || [])
      setPatientFacts(
        [
          ...(timeline.dated || []),
          ...(timeline.date_unknown || []),
          ...(timeline.items || []),
        ]
          .filter((item) => item.entry_type === 'fact' || (item.entry_type !== 'visit' && item.category))
          .map((item) => item.fact || item)
      )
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

  const processFileList = async (files) => {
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
    await loadPatient()
  }

  const handleFileQueue = async (e) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    await processFileList(files)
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
      subtitle={patient ? `Code: ${patient.patient_code} · Synthetic Record` : 'Loading patient chart'}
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
                <h2 className="mt-2 font-display text-xl font-bold text-primary-navy">{patient.full_name}</h2>
                <p className="text-sm text-muted-slate">
                  DOB: {patient.date_of_birth || 'Unknown'} · Sex: {patient.sex || 'N/A'} · Blood: {patient.blood_group || 'N/A'}
                </p>
              </div>
            </div>

            <div className="relative z-10 pt-2">
              <SlidingToggle
                variant="cream"
                size="sm"
                ariaLabel="Patient chart sections"
                value={activeTab}
                onChange={selectTab}
                className="w-full sm:w-auto"
                options={[
                  { id: 'overview', label: 'Overview', cursorLabel: 'View' },
                  { id: 'anatomy', label: 'Anatomy', cursorLabel: 'Explore' },
                  { id: 'timeline', label: 'Timeline', cursorLabel: 'View' },
                  { id: 'compare', label: 'Compare', cursorLabel: 'Compare' },
                  {
                    id: 'radar',
                    label: 'Radar',
                    badge: overview?.counts?.open_discrepancies ?? 0,
                    badgeAlert: (overview?.counts?.open_discrepancies ?? 0) > 0,
                    cursorLabel: 'Inspect',
                  },
                  { id: 'brief', label: '20s Brief', cursorLabel: 'Play' },
                  {
                    id: 'missing',
                    label: 'Missing',
                    badge: overview?.counts?.open_missing ?? 0,
                    cursorLabel: 'View',
                  },
                  {
                    id: 'documents',
                    label: 'Docs',
                    badge: documents.length,
                    cursorLabel: 'Upload',
                  },
                  { id: 'chat', label: 'AI Chat', cursorLabel: 'Ask' },
                ]}
              />
            </div>
          </section>

          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="daylight-card p-5">
                  <p className="text-xs uppercase tracking-wider text-muted-slate">Documents</p>
                  <p className="mt-1 font-display text-2xl font-bold text-primary-navy">
                    <NumberOdometer value={overview?.counts?.documents ?? 0} />
                  </p>
                </div>
                <div className="daylight-card p-5">
                  <p className="text-xs uppercase tracking-wider text-muted-slate">Extracted Facts</p>
                  <p className="mt-1 font-display text-2xl font-bold text-primary-navy">
                    <NumberOdometer value={overview?.counts?.facts ?? 0} />
                  </p>
                </div>
                <div className="daylight-card p-5">
                  <p className="text-xs uppercase tracking-wider text-muted-slate">Open Conflicts</p>
                  <p className="mt-1 font-display text-2xl font-bold text-alert-red">
                    <NumberOdometer value={overview?.counts?.open_discrepancies ?? 0} />
                  </p>
                </div>
                <div className="daylight-card p-5">
                  <p className="text-xs uppercase tracking-wider text-muted-slate">Not Found Items</p>
                  <p className="mt-1 font-display text-2xl font-bold text-primary-navy">
                    <NumberOdometer value={overview?.counts?.open_missing ?? 0} />
                  </p>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <section className="daylight-card p-6 space-y-3">
                  <h3 className="font-display text-sm font-bold text-primary-navy">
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
                    <h3 className="font-display text-sm font-bold text-primary-navy">Open Conflict Alerts</h3>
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

          {activeTab === 'anatomy' && (
            <AnatomyExplorer
              patient={patient}
              documents={documents}
              processedCount={overview?.counts?.processed_documents}
              facts={patientFacts}
              discrepancies={overview?.open_discrepancies || []}
              onOpenDocument={openSignedPdf}
              onRequestUpload={() => selectTab('documents')}
              onRequestCamera={() => setCameraOpen(true)}
            />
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
            <BriefTab
              patientId={patientId}
              patient={patient}
              documents={documents}
              processedCount={overview?.counts?.processed_documents}
              facts={patientFacts}
              discrepancies={overview?.open_discrepancies || []}
              onOpenDocument={openSignedPdf}
              onRequestUpload={() => selectTab('documents')}
              onRequestCamera={() => setCameraOpen(true)}
            />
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
                    <h3 className="font-display text-base font-bold text-[#1525A8]">
                      Upload or Capture Medical Records
                    </h3>
                    <p className="text-xs text-[#535775] mt-0.5">
                      PDFs or prescription photos (max 15 MB). Capture live with your camera or upload files from disk.
                    </p>
                  </div>
                  <div className="w-full sm:w-auto grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5">
                    <label
                      data-cursor="Upload"
                      className={`btn-ios-primary w-full sm:w-auto min-h-[42px] px-4 cursor-pointer ${
                        uploading ? 'opacity-55 pointer-events-none' : ''
                      }`}
                    >
                      <Upload className="h-4 w-4 shrink-0" />
                      {uploading ? 'Processing...' : 'Upload PDF / File'}
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="application/pdf,.pdf,image/*"
                        multiple
                        disabled={uploading}
                        onChange={handleFileQueue}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => setCameraOpen(true)}
                      data-cursor="Camera"
                      className="btn-ios-soft w-full sm:w-auto min-h-[42px] px-4 disabled:opacity-55"
                    >
                      <Camera className="h-4 w-4 shrink-0" />
                      Camera Capture
                    </button>
                  </div>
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

      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => processFileList([file])}
        onFallbackUpload={() => fileInputRef.current?.click()}
        title="Capture Prescription or Report"
        subtitle={`Take a clear photo to attach to ${patient?.full_name || 'this patient record'}.`}
      />
    </AppShell>
  )
}

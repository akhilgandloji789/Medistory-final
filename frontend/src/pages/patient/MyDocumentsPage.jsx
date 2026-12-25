import { useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Clock, Download, Eye, FileText, RefreshCw, Sparkles, Upload } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { PATIENT_NAV } from '../../lib/nav'
import { apiRequest } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/ui/States'
import { DaylightWaveBackdrop } from '../../components/ui/DaylightAccents'
import { DocumentViewerModal } from '../../components/doctor/DocumentViewerModal'
import { ReportCaptureBar } from '../../components/upload/ReportCaptureBar'
import { VoiceCommandBar } from '../../components/voice/VoiceCommandBar'
import { useClinicalFocus } from '../../context/ClinicalFocusContext'

export function MyDocumentsPage() {
  const [patientId, setPatientId] = useState('')
  const [docs, setDocs] = useState([])
  const [dossier, setDossier] = useState(null)
  const [showDossier, setShowDossier] = useState(false)
  const [refreshingDossier, setRefreshingDossier] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadQueue, setUploadQueue] = useState([])
  const [viewerDocId, setViewerDocId] = useState(null)
  const fileInputRef = useRef(null)
  const toast = useToast()
  const focus = useClinicalFocus()

  const loadDocs = async () => {
    setLoading(true)
    setError('')
    try {
      const [res, dosRes] = await Promise.all([
        apiRequest('/me/record'),
        apiRequest('/me/dossier').catch(() => null),
      ])
      setDocs(res.documents || [])
      setPatientId(res.patient?.id || '')
      if (res.patient?.id) {
        apiRequest(`/api/voice/snapshot/${res.patient.id}`)
          .then((snap) => focus.pinSnapshot(res.patient.id, snap))
          .catch(() => focus.invalidateSnapshot(res.patient.id))
      }
      if (dosRes) setDossier(dosRes)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleRegenerateDossier = async () => {
    setRefreshingDossier(true)
    try {
      const dosRes = await apiRequest('/me/dossier/regenerate', { method: 'POST' })
      setDossier(dosRes)
      toast.success('Detailed patient summary updated in Supabase Storage.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setRefreshingDossier(false)
    }
  }

  const handleDownloadDossier = () => {
    if (dossier?.signed_url) {
      window.open(dossier.signed_url, '_blank', 'noopener,noreferrer')
      return
    }
    if (!dossier?.detailed_text) return
    const blob = new Blob([dossier.detailed_text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'detailed_summary.txt'
    a.click()
    URL.revokeObjectURL(url)
  }

  useEffect(() => {
    loadDocs()
  }, [])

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
      updateQueueRow(item.id, { status: 'uploading', message: 'Uploading to Supabase Storage...' })
      try {
        const formData = new FormData()
        formData.append('file', item.file)
        const uploaded = await apiRequest('/me/documents', {
          method: 'POST',
          body: formData,
          isFormData: true,
        })
        const docId = uploaded.document.id
        updateQueueRow(item.id, { status: 'extracting', message: 'Extracting clinical facts...' })

        const procRes = await apiRequest(`/me/documents/${docId}/process`, { method: 'POST' })
        if (procRes.document?.processing_status === 'failed') {
          updateQueueRow(item.id, {
            status: 'failed',
            message: procRes.document.error_message || 'Processing failed',
          })
          toast.error(`${item.name}: ${procRes.document.error_message}`)
        } else {
          updateQueueRow(item.id, {
            status: 'done',
            message: `Done (${procRes.facts_count} facts · summary updated)`,
          })
          toast.success(`Processed ${item.name} (${procRes.facts_count} facts) & updated your summary`)
        }
      } catch (err) {
        updateQueueRow(item.id, { status: 'failed', message: err.message })
        toast.error(`${item.name}: ${err.message}`)
      }
    }
    setUploading(false)
    if (patientId) focus.invalidateSnapshot(patientId)
    await loadDocs()
  }

  const retryProcess = async (docId, confirmIdentity = false) => {
    try {
      toast.info('Re-processing document...')
      const res = await apiRequest(
        `/me/documents/${docId}/process?confirm_identity=${confirmIdentity ? 'true' : 'false'}`,
        { method: 'POST' }
      )
      if (res.document?.processing_status === 'failed') {
        toast.error(res.document.error_message || 'Processing failed')
      } else {
        toast.success(`Extracted ${res.facts_count} facts.`)
      }
      if (patientId) focus.invalidateSnapshot(patientId)
      await loadDocs()
    } catch (err) {
      toast.error(err.message)
    }
  }

  return (
    <AppShell
      title="My Medical Documents"
      subtitle="Upload medical PDFs directly to Supabase Storage & view your records"
      navItems={PATIENT_NAV}
    >
      <div className="space-y-6">
        {patientId && <VoiceCommandBar patientId={patientId} />}
        <section className="daylight-lavender-card relative overflow-hidden p-6">
          <DaylightWaveBackdrop variant="lavender" />
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
            <div className="max-w-xl">
              <h2 className="font-display text-xl font-semibold text-primary-navy">
                Medical PDFs
              </h2>
              <p className="mt-1 text-xs text-secondary-navy/90">
                Upload PDFs (up to 15 MB, 40 pages) stored privately in Supabase.
              </p>
            </div>
            <div className="w-full sm:w-auto flex flex-wrap items-center gap-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf,image/*"
                multiple
                onChange={handleFileQueue}
                disabled={uploading}
                className="sr-only"
              />
              <ReportCaptureBar uploading={uploading} disabled={uploading} onFiles={handleFileQueue} />
            </div>
          </div>

          {uploadQueue.length > 0 && (
            <div className="relative z-10 mt-5 space-y-2">
              {uploadQueue.map((q) => (
                <div
                  key={q.id}
                  className="flex items-center justify-between rounded-ios border border-[#C9C6F2] bg-parchment-elevated px-4 py-2.5 text-xs "
                >
                  <span className="font-medium text-primary-navy truncate pr-3">{q.name}</span>
                  <span className="inline-flex items-center gap-1.5 shrink-0 font-semibold">
                    {q.status === 'done' && <CheckCircle2 className="h-4 w-4 text-success-green" />}
                    {q.status === 'failed' && <AlertCircle className="h-4 w-4 text-alert-red" />}
                    {(q.status === 'uploading' || q.status === 'extracting' || q.status === 'queued') && (
                      <Clock className="h-4 w-4 text-lavender-accent animate-spin" />
                    )}
                    <span>{q.message}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {dossier?.detailed_text && (
          <section className="daylight-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-lavender-accent" />
                  <h3 className="font-display text-sm font-semibold text-primary-navy">
                    Stored AI Clinical Summary (detailed_summary.txt)
                  </h3>
                </div>
                <p className="text-xs text-muted-slate mt-0.5">
                  Saved in your Supabase Storage ({dossier.documents_count || 0} processed PDFs ·{' '}
                  {dossier.facts_count || 0} clinical facts) for instant doctor & chatbot access.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex sm:flex-wrap sm:items-center">
                <button
                  type="button"
                  onClick={() => setShowDossier((v) => !v)}
                  className="btn-ios-soft col-span-2 sm:col-span-1 w-full sm:w-auto px-3.5 py-2 min-h-[40px] sm:min-h-[36px] text-xs"
                >
                  <Eye className="h-3.5 w-3.5" />
                  {showDossier ? 'Hide Summary' : 'View Summary'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadDossier}
                  className="btn-ios-secondary w-full sm:w-auto px-3.5 py-2 min-h-[40px] sm:min-h-[36px] text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download .txt
                </button>
                <button
                  type="button"
                  disabled={refreshingDossier}
                  onClick={handleRegenerateDossier}
                  className="btn-ios-secondary w-full sm:w-auto px-3.5 py-2 min-h-[40px] sm:min-h-[36px] text-xs"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshingDossier ? 'animate-spin' : ''}`} />
                  {refreshingDossier ? 'Updating...' : 'Refresh'}
                </button>
              </div>
            </div>
            {showDossier && (
              <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-ios border border-soft-lavender/70 bg-warm-canvas p-4 font-mono text-[11px] leading-relaxed text-primary-navy">
                {dossier.detailed_text}
              </pre>
            )}
          </section>
        )}

        {loading ? (
          <LoadingSkeleton rows={4} />
        ) : error ? (
          <ErrorState message={error} onRetry={loadDocs} />
        ) : docs.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No documents uploaded yet"
            description="Upload your first medical PDF to store it securely in Supabase and build your timeline."
            actionLabel="Upload Medical PDF"
            onAction={() => fileInputRef.current?.click()}
          />
        ) : (
          <div className="daylight-card overflow-hidden">
            <div className="divide-y divide-soft-lavender/45">
              {docs.map((d) => (
                <div
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 hover:bg-pale-lavender/50 transition-colors"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-primary-navy">{d.filename}</p>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                          d.processing_status === 'done'
                            ? 'bg-success-green/15 text-success-green'
                            : d.processing_status === 'failed'
                              ? 'bg-alert-red/15 text-alert-red'
                              : 'bg-soft-lavender text-primary-navy'
                        }`}
                      >
                        {d.processing_status}
                      </span>
                    </div>
                    <p className="text-xs text-muted-slate mt-0.5">
                      {d.hospital_name || 'Personal upload'} · {d.document_date || 'Date pending'} · {d.page_count} pages
                    </p>
                    {d.error_message && (
                      <p className="text-xs text-alert-red mt-1">{d.error_message}</p>
                    )}
                  </div>
                  <div
                    className={`w-full sm:w-auto ${
                      d.processing_status !== 'done'
                        ? 'grid grid-cols-2 gap-2 sm:flex sm:items-center'
                        : 'flex sm:items-center'
                    }`}
                  >
                    {d.processing_status !== 'done' && (
                      <button
                        type="button"
                        onClick={() => retryProcess(d.id, d.error_message?.toLowerCase().includes('confirm_identity'))}
                        className="btn-ios-soft w-full sm:w-auto px-3 sm:px-3.5 py-2 min-h-[40px] sm:min-h-[34px]"
                      >
                        <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                        {d.error_message?.toLowerCase().includes('confirm_identity') ? (
                          <>
                            <span className="sm:hidden">Confirm &amp; Extract</span>
                            <span className="hidden sm:inline">Confirm Identity &amp; Extract</span>
                          </>
                        ) : (
                          'Extract Facts'
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setViewerDocId(d.id)}
                      className="btn-ios-primary w-full sm:w-auto px-4 py-2 min-h-[40px] sm:min-h-[36px] text-xs"
                    >
                      <Eye className="h-3.5 w-3.5 shrink-0" />
                      View PDF
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {viewerDocId && (
        <DocumentViewerModal
          documentId={viewerDocId}
          initialPage={1}
          onClose={() => setViewerDocId(null)}
        />
      )}
    </AppShell>
  )
}

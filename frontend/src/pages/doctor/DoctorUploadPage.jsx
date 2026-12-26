import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  Camera,
  Clock,
  Eye,
  FileText,
  RefreshCw,
  Upload,
  UserPlus,
  X,
} from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { DOCTOR_NAV } from '../../lib/nav'
import { apiRequest } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/ui/States'
import { DaylightWaveBackdrop } from '../../components/ui/DaylightAccents'
import { CameraCaptureModal } from '../../components/ui/CameraCaptureModal'
import { DocumentViewerModal } from '../../components/doctor/DocumentViewerModal'
import { DoctorClinicalSuite } from '../../components/doctor/DoctorClinicalSuite'
import { CheckmarkDraw } from '../../components/ui/CheckmarkDraw'
import { NumberOdometer } from '../../components/ui/NumberOdometer'
import { useOpenPatientScope } from '../../hooks/useOpenPatientScope'

const PAGE_META = {
  upload: {
    title: 'Upload Patient Files',
    subtitle: 'Upload scattered PDFs for any patient or walk-in case and get their full timeline, alerts & chatbot',
  },
  timeline: {
    title: 'Patient Health History',
    subtitle: 'Exact dates, alerts & click-to-verify sources',
  },
  chat: {
    title: 'Ask Medistory AI (Doctor)',
    subtitle: 'Evidence-grounded clinical assistant over patient reports, interactions, and timeline history',
  },
  radar: {
    title: 'Alerts & Contradiction Radar',
    subtitle: 'Drug interactions, repeated tests, disagreeing hospital records, and missing follow-ups',
  },
}

export function DoctorUploadPage({ initialTab = 'timeline', pageKey = 'upload' }) {
  const [patients, setPatients] = useState([])
  const [selectedPatientId, setSelectedPatientId] = useState('')
  const [overview, setOverview] = useState(null)
  const [docs, setDocs] = useState([])
  const [loadingPatients, setLoadingPatients] = useState(true)
  const [loadingDocs, setLoadingDocs] = useState(false)
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadQueue, setUploadQueue] = useState([])
  const [viewer, setViewer] = useState(null)
  const [refreshToken, setRefreshToken] = useState(0)
  const [activeTab, setActiveTab] = useState(initialTab)
  const [cameraOpen, setCameraOpen] = useState(false)

  const [showNewPatient, setShowNewPatient] = useState(false)
  const [creatingPatient, setCreatingPatient] = useState(false)
  const [newPatientForm, setNewPatientForm] = useState({
    full_name: '',
    date_of_birth: '',
    sex: '',
    blood_group: '',
  })
  useOpenPatientScope(selectedPatientId || null)

  const fileInputRef = useRef(null)
  const toast = useToast()

  useEffect(() => {
    setActiveTab(initialTab)
  }, [initialTab, pageKey])

  const loadPatients = async (preferredId = null) => {
    setLoadingPatients(true)
    setError('')
    try {
      const res = await apiRequest('/patients')
      const list = res.items || []
      setPatients(list)
      if (preferredId && list.some((p) => p.id === preferredId)) {
        setSelectedPatientId(preferredId)
      } else if (!selectedPatientId && list.length > 0) {
        setSelectedPatientId(list[0].id)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoadingPatients(false)
    }
  }

  const loadPatientDocs = async (pid) => {
    if (!pid) {
      setDocs([])
      setOverview(null)
      return
    }
    setLoadingDocs(true)
    try {
      const [docRes, ovRes] = await Promise.all([
        apiRequest(`/patients/${pid}/documents`),
        apiRequest(`/patients/${pid}/overview`),
      ])
      setDocs(docRes.items || [])
      setOverview(ovRes)
    } catch (err) {
      toast.error(err.message)
    } finally {
      setLoadingDocs(false)
    }
  }

  useEffect(() => {
    loadPatients()
  }, [])

  useEffect(() => {
    if (selectedPatientId) {
      loadPatientDocs(selectedPatientId)
    }
  }, [selectedPatientId])

  const handleCreateWalkin = async (e) => {
    e.preventDefault()
    if (!newPatientForm.full_name.trim()) return
    setCreatingPatient(true)
    try {
      const res = await apiRequest('/patients', {
        method: 'POST',
        body: newPatientForm,
      })
      const created = res.patient
      toast.success(`Registered ${created.full_name} (${created.patient_code}). Upload PDFs below!`)
      setNewPatientForm({ full_name: '', date_of_birth: '', sex: '', blood_group: '' })
      setShowNewPatient(false)
      await loadPatients(created.id)
      await loadPatientDocs(created.id)
    } catch (err) {
      toast.error(err.message)
    } finally {
      setCreatingPatient(false)
    }
  }

  const updateQueueRow = (id, patch) => {
    setUploadQueue((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)))
  }

  const processFileList = async (files) => {
    if (!files.length || !selectedPatientId) return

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
      updateQueueRow(item.id, { status: 'uploading', message: 'Uploading record...' })
      try {
        const formData = new FormData()
        formData.append('file', item.file)
        const uploaded = await apiRequest(`/patients/${selectedPatientId}/documents`, {
          method: 'POST',
          body: formData,
          isFormData: true,
        })
        const docId = uploaded.document.id
        updateQueueRow(item.id, { status: 'extracting', message: 'Extracting clinical facts...' })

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
            message: `Done (${procRes.facts_count} facts · summary updated)`,
          })
          toast.success(`Processed ${item.name} (${procRes.facts_count} facts) & updated stored dossier`)
        }
      } catch (err) {
        updateQueueRow(item.id, { status: 'failed', message: err.message })
        toast.error(`${item.name}: ${err.message}`)
      }
    }
    setUploading(false)
    await loadPatientDocs(selectedPatientId)
    setRefreshToken((t) => t + 1)
  }

  const handleFileQueue = async (e) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    await processFileList(files)
  }

  const retryProcess = async (docId, confirmIdentity = false) => {
    try {
      toast.info('Extracting clinical facts...')
      const res = await apiRequest(
        `/documents/${docId}/process?confirm_identity=${confirmIdentity ? 'true' : 'false'}`,
        { method: 'POST' }
      )
      if (res.document?.processing_status === 'failed') {
        toast.error(res.document.error_message || 'Processing failed')
      } else {
        toast.success(`Extracted ${res.facts_count} facts.`)
      }
      await loadPatientDocs(selectedPatientId)
      setRefreshToken((t) => t + 1)
    } catch (err) {
      toast.error(err.message)
    }
  }

  const selectedPatient = patients.find((p) => p.id === selectedPatientId)
  const meta = PAGE_META[pageKey] || PAGE_META.upload

  return (
    <AppShell title={meta.title} subtitle={meta.subtitle} navItems={DOCTOR_NAV}>
      <div className="space-y-6">
        {/* Top Lavender Hero Card: Select Patient OR Add Walk-in Patient + Upload PDFs */}
        <section className="daylight-lavender-card relative overflow-hidden p-6 space-y-5">
          <DaylightWaveBackdrop variant="lavender" />

          <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
            <div className="max-w-xl space-y-1">
              <h2 className="font-display text-xl font-bold text-primary-navy">
                Patient Record &amp; Medical PDF Upload
              </h2>
              <p className="text-xs text-secondary-navy/90">
                Upload PDFs for any patient or new walk-in case. Medistory extracts their timeline, clinical alerts,
                brief, comparison diff, and AI chatbot right below.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowNewPatient((v) => !v)}
              className="btn-ios-secondary px-4 py-2 min-h-[38px] text-xs"
            >
              {showNewPatient ? <X className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
              {showNewPatient ? 'Close Form' : 'New Walk-in Patient'}
            </button>
          </div>

          {showNewPatient && (
            <form
              onSubmit={handleCreateWalkin}
              className="relative z-10 rounded-[22px] bg-white/85 backdrop-blur-md p-5 shadow-card space-y-3"
            >
              <p className="text-xs font-bold uppercase tracking-wider text-secondary-navy">
                Register Patient Record for File Upload
              </p>
              <div className="grid gap-3 sm:grid-cols-4">
                <input
                  type="text"
                  required
                  placeholder="Patient full name *"
                  value={newPatientForm.full_name}
                  onChange={(e) => setNewPatientForm({ ...newPatientForm, full_name: e.target.value })}
                  className="input-ios py-2 min-h-[38px] sm:col-span-2"
                />
                <input
                  type="date"
                  aria-label="Date of birth"
                  value={newPatientForm.date_of_birth}
                  onChange={(e) => setNewPatientForm({ ...newPatientForm, date_of_birth: e.target.value })}
                  className="input-ios py-2 min-h-[38px]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Sex"
                    value={newPatientForm.sex}
                    onChange={(e) => setNewPatientForm({ ...newPatientForm, sex: e.target.value })}
                    className="input-ios py-2 min-h-[38px]"
                  />
                  <input
                    type="text"
                    placeholder="Blood"
                    value={newPatientForm.blood_group}
                    onChange={(e) => setNewPatientForm({ ...newPatientForm, blood_group: e.target.value })}
                    className="input-ios py-2 min-h-[38px]"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={creatingPatient}
                  className="btn-ios-primary px-5 py-2 min-h-[38px] text-xs"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {creatingPatient ? 'Creating...' : 'Create & Select Patient'}
                </button>
              </div>
            </form>
          )}

          <div className="relative z-10 flex flex-wrap items-end justify-between gap-4">
            <div className="flex-1 min-w-[240px] max-w-md">
              <label htmlFor="doc-upload-patient-select" className="block text-xs font-semibold text-primary-navy mb-1.5">
                Active Patient Record
              </label>
              {loadingPatients ? (
                <div className="h-10 rounded-ios bg-white/70 animate-pulse" />
              ) : (
                <select
                  id="doc-upload-patient-select"
                  value={selectedPatientId}
                  onChange={(e) => setSelectedPatientId(e.target.value)}
                  className="input-ios bg-white/90 py-2 min-h-[42px]"
                >
                  {patients.length === 0 && <option value="">No patients yet — create a walk-in patient above</option>}
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name} ({p.patient_code})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="w-full sm:w-auto grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap sm:items-center">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf,image/*"
                multiple
                onChange={handleFileQueue}
                disabled={uploading || !selectedPatientId}
                className="sr-only"
                id="doctor-pdf-upload"
              />
              <label
                htmlFor="doctor-pdf-upload"
                data-cursor="Upload"
                className={`btn-ios-primary w-full sm:w-auto min-h-[42px] px-4 cursor-pointer ${
                  uploading || !selectedPatientId ? 'opacity-55 pointer-events-none' : ''
                }`}
              >
                <Upload className="h-4 w-4 shrink-0" />
                {uploading ? (
                  <span>Extracting...</span>
                ) : (
                  <>
                    <span className="sm:hidden">Upload PDF</span>
                    <span className="hidden sm:inline">Upload PDF / File</span>
                  </>
                )}
              </label>

              <button
                type="button"
                disabled={uploading || !selectedPatientId}
                onClick={() => setCameraOpen(true)}
                data-cursor="Camera"
                className="btn-ios-soft w-full sm:w-auto min-h-[42px] px-4 disabled:opacity-55"
              >
                <Camera className="h-4 w-4 shrink-0" />
                <span>Camera Capture</span>
              </button>

              {selectedPatient && (
                <Link
                  to={`/doctor/patients/${selectedPatient.id}`}
                  data-cursor="View"
                  className="btn-ios-secondary col-span-2 sm:col-span-1 w-full sm:w-auto min-h-[42px] px-4 text-xs sm:text-sm"
                >
                  <span className="sm:hidden">Full Chart</span>
                  <span className="hidden sm:inline">Full Chart View</span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </Link>
              )}
            </div>
          </div>

          {uploadQueue.length > 0 && (
            <div className="relative z-10 space-y-2">
              {uploadQueue.map((q) => (
                <div
                  key={q.id}
                  className="flex items-center justify-between rounded-ios bg-white/90 px-4 py-2.5 text-xs shadow-card"
                >
                  <span className="font-medium text-primary-navy truncate pr-3">{q.name}</span>
                  <span className="inline-flex items-center gap-1.5 shrink-0 font-semibold">
                    {q.status === 'done' && <CheckmarkDraw size={16} tone="success" />}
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

        {error ? (
          <ErrorState message={error} onRetry={() => loadPatients()} />
        ) : !selectedPatientId ? (
          <EmptyState
            icon={UserPlus}
            title="Select or register a patient above"
            description="Choose an existing consented patient or create a new walk-in record to upload their scattered PDF reports."
          />
        ) : (
          <>
            {/* Quick Summary Counts */}
            {overview && (
              <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="daylight-card p-5">
                  <p className="text-xs uppercase tracking-wider text-muted-slate">Uploaded PDFs</p>
                  <p className="mt-1 font-display text-2xl font-bold text-primary-navy">
                    <NumberOdometer value={overview.counts?.documents ?? 0} />
                  </p>
                </div>
                <div className="daylight-card p-5">
                  <p className="text-xs uppercase tracking-wider text-muted-slate">Extracted Clinical Facts</p>
                  <p className="mt-1 font-display text-2xl font-bold text-primary-navy">
                    <NumberOdometer value={overview.counts?.facts ?? 0} />
                  </p>
                </div>
                <div className="daylight-card p-5">
                  <p className="text-xs uppercase tracking-wider text-muted-slate">Discrepancy Alerts</p>
                  <p className="mt-1 font-display text-2xl font-bold text-alert-red">
                    <NumberOdometer value={overview.counts?.open_discrepancies ?? 0} />
                  </p>
                </div>
                <div className="daylight-card p-5">
                  <p className="text-xs uppercase tracking-wider text-muted-slate">Missing History</p>
                  <p className="mt-1 font-display text-2xl font-bold text-primary-navy">
                    <NumberOdometer value={overview.counts?.open_missing ?? 0} />
                  </p>
                </div>
              </section>
            )}

            {/* Complete Patient Feature Suite for Doctor (History, Chatbot, Alerts, Brief, Compare, Missing) */}
            <DoctorClinicalSuite
              patientId={selectedPatientId}
              overview={overview}
              documents={docs}
              refreshToken={refreshToken}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              onRequestUpload={() => fileInputRef.current?.click()}
              onRequestCamera={() => setCameraOpen(true)}
              onRefreshOverview={async () => {
                try {
                  const ovRes = await apiRequest(`/patients/${selectedPatientId}/overview`)
                  setOverview(ovRes)
                } catch {
                  // Ignore silent overview refresh error
                }
              }}
              onOpenDocument={(docId, page, bbox, quoteText) =>
                setViewer({ documentId: docId, page: page || 1, bbox, quoteText })
              }
            />

            {/* Uploaded Documents List (matching Patient's MyDocumentsPage) */}
            <section className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h3 className="font-display text-base font-bold text-primary-navy">
                  Uploaded Patient Reports (<NumberOdometer value={docs.length} />)
                </h3>
              </div>

              {loadingDocs ? (
                <LoadingSkeleton rows={3} />
              ) : docs.length === 0 ? (
                <EmptyState
                  icon={FileText}
                  title={`No reports uploaded yet for ${selectedPatient?.full_name || 'this patient'}`}
                  description="Click Upload Medical PDF above to add discharge summaries, lab reports, or prescriptions."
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
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                                d.processing_status === 'done'
                                  ? 'bg-success-green/15 text-success-green'
                                  : d.processing_status === 'failed'
                                    ? 'bg-alert-red/15 text-alert-red'
                                    : 'bg-soft-lavender text-primary-navy'
                              }`}
                            >
                              {d.processing_status === 'done' && <CheckmarkDraw size={12} tone="success" />}
                              {d.processing_status}
                            </span>
                          </div>
                          <p className="text-xs text-muted-slate mt-0.5">
                            {d.hospital_name || 'Clinician upload'} · {d.document_date || 'Date pending'} ·{' '}
                            {d.page_count} pages
                          </p>
                          {d.error_message && <p className="text-xs text-alert-red mt-1">{d.error_message}</p>}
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
                              onClick={() =>
                                retryProcess(d.id, d.error_message?.toLowerCase().includes('confirm_identity'))
                              }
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
                            onClick={() => setViewer({ documentId: d.id, page: 1, bbox: null, quoteText: '' })}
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
            </section>
          </>
        )}
      </div>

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
        subtitle={`Take a clear photo to attach to ${selectedPatient?.full_name || 'the active patient record'}.`}
      />
    </AppShell>
  )
}

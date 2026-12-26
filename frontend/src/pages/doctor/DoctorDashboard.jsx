import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowRight, CheckCircle2, FileText, FolderKanban, QrCode, Upload, Users } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { DOCTOR_NAV } from '../../lib/nav'
import { useAuth } from '../../context/AuthContext'
import { apiRequest } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/ui/States'
import { SlidingToggle } from '../../components/ui/SlidingToggle'
import { BalanceRing, DaylightWaveBackdrop } from '../../components/ui/DaylightAccents'
import { QRScannerModal } from '../../components/doctor/QRScannerModal'
import { ContradictionCard } from '../../components/doctor/RadarTab'
import { DocumentViewerModal } from '../../components/doctor/DocumentViewerModal'
import { AnatomyExplorer } from '../../components/doctor/AnatomyExplorer'
import { CameraCaptureModal } from '../../components/ui/CameraCaptureModal'
import { NumberOdometer } from '../../components/ui/NumberOdometer'
import { useOpenPatientScope } from '../../hooks/useOpenPatientScope'

export function DoctorDashboard() {
  const { profile } = useAuth()
  const [patients, setPatients] = useState([])
  const [overviews, setOverviews] = useState({})
  const [contradictions, setContradictions] = useState([])
  const [notes, setNotes] = useState({})
  const [filter, setFilter] = useState('all')
  const [busyId, setBusyId] = useState('')
  const [viewer, setViewer] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [scannerOpen, setScannerOpen] = useState(false)
  const [selectedPatientId, setSelectedPatientId] = useState('')
  const [cameraOpen, setCameraOpen] = useState(false)
  useOpenPatientScope(selectedPatientId || patients[0]?.id || null)
  const navigate = useNavigate()
  const toast = useToast()

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true)
    setError('')
    try {
      const res = await apiRequest('/patients')
      const list = res.items || []
      setPatients(list)
      setSelectedPatientId((prev) =>
        prev && list.some((p) => p.id === prev) ? prev : list[0]?.id || ''
      )

      const targetPatients = list.slice(0, 12)
      const [ovEntries, discLists] = await Promise.all([
        Promise.all(
          targetPatients.map(async (p) => {
            try {
              const ov = await apiRequest(`/patients/${p.id}/overview`)
              return [p.id, ov]
            } catch {
              return [p.id, null]
            }
          })
        ),
        Promise.all(
          targetPatients.map(async (p) => {
            try {
              const dRes = await apiRequest(`/patients/${p.id}/discrepancies`)
              return (dRes.items || []).map((item) => ({
                ...item,
                _patient: {
                  id: p.id,
                  full_name: p.full_name,
                  patient_code: p.patient_code,
                },
              }))
            } catch {
              return []
            }
          })
        ),
      ])

      setOverviews(Object.fromEntries(ovEntries))
      const flattened = discLists.flat().sort((a, b) => {
        if (a.status === 'open' && b.status !== 'open') return -1
        if (a.status !== 'open' && b.status === 'open') return 1
        return 0
      })
      setContradictions(flattened)
    } catch (err) {
      setError(err.message)
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const handleVerifyContradiction = async (id, status) => {
    setBusyId(id)
    try {
      await apiRequest(`/discrepancies/${id}`, {
        method: 'PATCH',
        body: { status, resolution_note: status === 'open' ? null : (notes[id] || null) },
      })
      toast.success(
        status === 'resolved'
          ? 'Contradiction verified & dashboard updated.'
          : status === 'reviewed'
            ? 'Contradiction marked reviewed & dashboard updated.'
            : 'Contradiction reopened.'
      )
      await loadData(true)
    } catch (err) {
      toast.error(err.message)
    } finally {
      setBusyId('')
    }
  }

  const totalDocs = Object.values(overviews).reduce((acc, ov) => acc + (ov?.counts?.documents || 0), 0)
  const totalFacts = Object.values(overviews).reduce((acc, ov) => acc + (ov?.counts?.facts || 0), 0)
  const totalVerify = Object.values(overviews).reduce((acc, ov) => acc + (ov?.counts?.unverified_facts || 0), 0)
  const totalDiscrepancies = Object.values(overviews).reduce((acc, ov) => acc + (ov?.counts?.open_discrepancies || 0), 0)
  const totalResolvedDiscrepancies = Object.values(overviews).reduce(
    (acc, ov) => acc + (ov?.counts?.resolved_discrepancies || 0),
    0
  )
  const verifiedFactsCount = Math.max(0, totalFacts - totalVerify)
  const totalReviewable = totalFacts + totalDiscrepancies + totalResolvedDiscrepancies
  const totalCompleted = verifiedFactsCount + totalResolvedDiscrepancies
  const verifiedPct = totalReviewable > 0 ? (totalCompleted / totalReviewable) * 100 : 100

  const openContradictions = contradictions.filter((c) => c.status === 'open')
  const verifiedContradictions = contradictions.filter((c) => c.status !== 'open')
  const visibleContradictions =
    filter === 'open'
      ? openContradictions
      : filter === 'verified'
        ? verifiedContradictions
        : contradictions

  const selectedPatient = patients.find((p) => p.id === selectedPatientId) || patients[0] || null
  const selectedOverview = selectedPatient ? overviews[selectedPatient.id] || null : null
  const selectedPatientFacts = selectedOverview
    ? [
        ...(selectedOverview.allergies || []),
        ...(selectedOverview.medications || []),
        ...(selectedOverview.diagnoses || []),
        ...(selectedOverview.labs || []),
        ...(selectedOverview.procedures || []),
      ]
    : []
  const selectedPatientDiscrepancies = selectedOverview
    ? [
        ...(selectedOverview.open_discrepancies || []),
        ...(selectedOverview.resolved_discrepancies || []),
      ]
    : []

  const handleCameraCapture = async (file) => {
    setCameraOpen(false)
    if (!selectedPatient?.id) {
      navigate('/doctor/upload')
      return
    }
    try {
      const formData = new FormData()
      formData.append('file', file)
      const uploaded = await apiRequest(`/patients/${selectedPatient.id}/documents`, {
        method: 'POST',
        body: formData,
        isFormData: true,
      })
      const docId = uploaded?.document?.id
      if (docId) {
        const procRes = await apiRequest(`/patients/${selectedPatient.id}/documents/${docId}/process`, {
          method: 'POST',
        }).catch(() => ({ facts_count: 0 }))
        toast.success(`Captured & processed ${file.name} (${procRes.facts_count || 0} facts).`)
      } else {
        toast.success(`Uploaded ${file.name} for ${selectedPatient.full_name}.`)
      }
      await loadData(true)
    } catch (err) {
      toast.error(err.message || 'Could not upload captured report.')
    }
  }

  return (
    <AppShell
      title={`Good day, ${profile?.full_name || 'Clinician'}`}
      subtitle={profile?.specialty ? `${profile.specialty} · Consented clinical workspace` : 'Clinician Workspace'}
      navItems={DOCTOR_NAV}
    >
      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : (
        <div className="space-y-6">
          <section className="grid gap-5 lg:grid-cols-12">
            <div className="lg:col-span-5 daylight-card relative overflow-hidden p-6 flex items-center justify-between gap-4">
              <DaylightWaveBackdrop variant="lavender" />
              <div className="relative z-10 space-y-1">
                <h2 className="font-display text-xl font-bold text-primary-navy">
                  Record Clarity
                </h2>
                <p className="text-xs text-muted-slate">
                  <NumberOdometer value={verifiedFactsCount} /> of <NumberOdometer value={totalFacts} /> facts verified
                </p>
                <p className="text-xs text-muted-slate">
                  <NumberOdometer value={totalResolvedDiscrepancies} /> of <NumberOdometer value={totalDiscrepancies + totalResolvedDiscrepancies} /> contradictions verified
                </p>
              </div>
              <div className="relative z-10">
                <BalanceRing
                  percent={verifiedPct}
                  label="Verified"
                  caption={`${totalVerify + totalDiscrepancies} pending`}
                />
              </div>
            </div>

            <div className="lg:col-span-7 daylight-lavender-card relative overflow-hidden p-6 flex flex-col justify-between">
              <DaylightWaveBackdrop variant="lavender" />
              <div className="relative z-10 max-w-md space-y-1.5">
                <h2 className="font-display text-2xl font-bold text-primary-navy leading-snug">
                  Timelines, conflicts &amp; verified citations
                </h2>
                <p className="text-xs text-secondary-navy/85">
                  Upload patient PDFs, scan MedistoryID QR, or verify patient contradictions below to update dashboard status.
                </p>
              </div>
              <div className="relative z-10 mt-4 grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap sm:gap-3">
                <Link to="/doctor/upload" className="btn-ios-primary col-span-2 sm:col-span-1 w-full sm:w-auto">
                  <Upload className="h-4 w-4 shrink-0" />
                  <span>Upload Patient Files</span>
                </Link>
                <button
                  type="button"
                  data-cursor="Upload"
                  onClick={() => setScannerOpen(true)}
                  className="btn-ios-secondary w-full sm:w-auto px-3 sm:px-5"
                >
                  <QrCode className="h-4 w-4 shrink-0" />
                  <span className="sm:hidden">Upload QR</span>
                  <span className="hidden sm:inline">Upload MedistoryID QR</span>
                </button>
                <Link to="/doctor/patients" className="btn-ios-secondary w-full sm:w-auto px-3 sm:px-5">
                  <span className="sm:hidden">Directory</span>
                  <span className="hidden sm:inline">Open Patient Directory</span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </Link>
              </div>
            </div>
          </section>

          {/* 4 Clean Stat Pills */}
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="daylight-card relative overflow-hidden p-5 flex items-center gap-4">
              <DaylightWaveBackdrop variant="lavender" />
              <div className="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-pale-lavender text-secondary-navy">
                <Users className="h-5 w-5" />
              </div>
              <div className="relative z-10">
                <p className="text-xs text-muted-slate">Assigned Patients</p>
                <p className="font-display text-2xl font-bold text-primary-navy">
                  <NumberOdometer value={patients.length} />
                </p>
              </div>
            </div>
            <div className="daylight-card relative overflow-hidden p-5 flex items-center gap-4">
              <DaylightWaveBackdrop variant="lavender" />
              <div className="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-pale-lavender text-secondary-navy">
                <FileText className="h-5 w-5" />
              </div>
              <div className="relative z-10">
                <p className="text-xs text-muted-slate">Documents</p>
                <p className="font-display text-2xl font-bold text-primary-navy">
                  <NumberOdometer value={totalDocs} />
                </p>
              </div>
            </div>
            <div className="daylight-card relative overflow-hidden p-5 flex items-center gap-4">
              <DaylightWaveBackdrop variant="lavender" />
              <div className="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-soft-yellow/60 text-primary-navy">
                <FolderKanban className="h-5 w-5" />
              </div>
              <div className="relative z-10">
                <p className="text-xs text-muted-slate">Needs Verification</p>
                <p className="font-display text-2xl font-bold text-primary-navy">
                  <NumberOdometer value={totalVerify} />
                </p>
              </div>
            </div>
            <div className="daylight-card relative overflow-hidden p-5 flex items-center gap-4">
              <DaylightWaveBackdrop variant="lavender" />
              <div
                className={`relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
                  totalDiscrepancies > 0 ? 'bg-alert-red/12 text-alert-red' : 'bg-sage/25 text-success-green'
                }`}
              >
                {totalDiscrepancies > 0 ? (
                  <AlertCircle className="h-5 w-5" />
                ) : (
                  <CheckCircle2 className="h-5 w-5" />
                )}
              </div>
              <div className="relative z-10">
                <p className="text-xs text-muted-slate">Discrepancy Alerts</p>
                <div className="flex items-baseline gap-2">
                  <p className="font-display text-2xl font-bold text-primary-navy">
                    <NumberOdometer value={totalDiscrepancies} />
                  </p>
                  <span className="text-[11px] font-semibold text-success-green">
                    <NumberOdometer value={totalResolvedDiscrepancies} /> verified
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Personalized Human Anatomy Explorer — visible immediately after login */}
          <AnatomyExplorer
            patient={selectedPatient || profile}
            processedCount={selectedOverview?.counts?.processed_documents ?? 0}
            facts={selectedPatientFacts}
            discrepancies={selectedPatientDiscrepancies}
            onRequestUpload={() => navigate('/doctor/upload')}
            onRequestCamera={() =>
              selectedPatient ? setCameraOpen(true) : navigate('/doctor/upload')
            }
            onOpenDocument={(docId, page, bbox, quoteText) =>
              setViewer({ documentId: docId, page: page || 1, bbox, quoteText })
            }
            headerExtra={
              patients.length > 1 ? (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#535775]">
                  <span className="sr-only">Select patient anatomy</span>
                  <select
                    aria-label="Select patient anatomy"
                    value={selectedPatient?.id || ''}
                    onChange={(e) => setSelectedPatientId(e.target.value)}
                    className="rounded-xl border border-[#D4CCB0] bg-[#FFFDF5] px-3 py-1.5 min-h-[38px] text-xs font-semibold text-[#1525A8] focus:border-[#1525A8] focus:outline-none focus:ring-2 focus:ring-[#1525A8]/25"
                  >
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null
            }
          />

          {/* Direct Dashboard Contradiction Verification Queue */}
          <section className="space-y-4">
            <div className="daylight-card p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-primary-navy">
                  Patient Contradictions &amp; Verification
                </h2>
                <p className="text-xs text-muted-slate mt-0.5">
                  Verify contradictions directly here — dashboard counts and the patient’s stored summary update immediately.
                </p>
              </div>
              <SlidingToggle
                variant="cream"
                size="sm"
                ariaLabel="Filter contradictions"
                value={filter}
                onChange={setFilter}
                className="w-full sm:w-auto"
                options={[
                  { id: 'all', label: 'All', badge: contradictions.length, cursorLabel: 'Filter' },
                  { id: 'open', label: 'Open', badge: openContradictions.length, badgeAlert: openContradictions.length > 0, cursorLabel: 'Filter' },
                  { id: 'verified', label: 'Verified', badge: verifiedContradictions.length, cursorLabel: 'Filter' },
                ]}
              />
            </div>

            {visibleContradictions.length === 0 ? (
              <EmptyState
                icon={CheckCircle2}
                title={
                  contradictions.length === 0
                    ? 'No patient contradictions detected'
                    : filter === 'open'
                      ? 'All contradictions verified'
                      : 'No verified contradictions yet'
                }
                description={
                  contradictions.length === 0
                    ? 'Assigned patients currently have no conflicting medications, allergies, or same-day labs.'
                    : 'Use Verify Contradiction on open alerts to mark them verified and update dashboard status.'
                }
              />
            ) : (
              <div className="space-y-4">
                {visibleContradictions.map((item) => (
                  <ContradictionCard
                    key={item.id}
                    item={item}
                    patientBadge={item._patient}
                    note={notes[item.id] || ''}
                    onNoteChange={(val) => setNotes({ ...notes, [item.id]: val })}
                    onAction={handleVerifyContradiction}
                    busy={busyId === item.id}
                    onOpenDocument={(docId, page, bbox, quoteText) =>
                      setViewer({ documentId: docId, page: page || 1, bbox, quoteText })
                    }
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      )}
      {scannerOpen && <QRScannerModal onClose={() => setScannerOpen(false)} />}
      {cameraOpen && (
        <CameraCaptureModal
          open={cameraOpen}
          title={selectedPatient ? `Capture Report for ${selectedPatient.full_name}` : 'Capture Medical Report'}
          subtitle="Take a clear photo to process and map clinical findings onto the anatomy view."
          onCapture={handleCameraCapture}
          onFallbackUpload={() => {
            setCameraOpen(false)
            navigate('/doctor/upload')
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

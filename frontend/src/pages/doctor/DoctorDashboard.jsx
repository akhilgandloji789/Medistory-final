import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertCircle, ArrowRight, CheckCircle2, FileText, FolderKanban, QrCode, Upload, Users } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { DOCTOR_NAV } from '../../lib/nav'
import { useAuth } from '../../context/AuthContext'
import { apiRequest } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/ui/States'
import { BalanceRing, DaylightWaveBackdrop } from '../../components/ui/DaylightAccents'
import { QRScannerModal } from '../../components/doctor/QRScannerModal'
import { ContradictionCard } from '../../components/doctor/RadarTab'
import { DocumentViewerModal } from '../../components/doctor/DocumentViewerModal'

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
  const toast = useToast()

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true)
    setError('')
    try {
      const res = await apiRequest('/patients')
      const list = res.items || []
      setPatients(list)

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
                <h2 className="font-display text-xl font-semibold text-primary-navy">
                  Record Clarity
                </h2>
                <p className="text-xs text-muted-slate">
                  {verifiedFactsCount} of {totalFacts} facts verified
                </p>
                <p className="text-xs text-muted-slate">
                  {totalResolvedDiscrepancies} of {totalDiscrepancies + totalResolvedDiscrepancies} contradictions verified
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
                <h2 className="font-display text-2xl font-semibold text-primary-navy leading-snug">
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
                  onClick={() => setScannerOpen(true)}
                  className="btn-ios-secondary w-full sm:w-auto px-3 sm:px-5"
                >
                  <QrCode className="h-4 w-4 shrink-0" />
                  <span className="sm:hidden">Scan QR</span>
                  <span className="hidden sm:inline">Scan MedistoryID QR</span>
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
                <p className="font-display text-2xl font-semibold text-primary-navy">{patients.length}</p>
              </div>
            </div>
            <div className="daylight-card relative overflow-hidden p-5 flex items-center gap-4">
              <DaylightWaveBackdrop variant="lavender" />
              <div className="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-pale-lavender text-secondary-navy">
                <FileText className="h-5 w-5" />
              </div>
              <div className="relative z-10">
                <p className="text-xs text-muted-slate">Documents</p>
                <p className="font-display text-2xl font-semibold text-primary-navy">{totalDocs}</p>
              </div>
            </div>
            <div className="daylight-card relative overflow-hidden p-5 flex items-center gap-4">
              <DaylightWaveBackdrop variant="lavender" />
              <div className="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-soft-yellow/60 text-primary-navy">
                <FolderKanban className="h-5 w-5" />
              </div>
              <div className="relative z-10">
                <p className="text-xs text-muted-slate">Needs Verification</p>
                <p className="font-display text-2xl font-semibold text-primary-navy">{totalVerify}</p>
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
                  <p className="font-display text-2xl font-semibold text-primary-navy">{totalDiscrepancies}</p>
                  <span className="text-[11px] font-semibold text-success-green">
                    {totalResolvedDiscrepancies} verified
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Direct Dashboard Contradiction Verification Queue */}
          <section className="space-y-4">
            <div className="daylight-card p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-primary-navy">
                  Patient Contradictions &amp; Verification
                </h2>
                <p className="text-xs text-muted-slate mt-0.5">
                  Verify contradictions directly here — dashboard counts and the patient’s stored summary update immediately.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2 w-full sm:w-auto sm:inline-flex">
                {[
                  { id: 'all', label: `All (${contradictions.length})` },
                  { id: 'open', label: `Open (${openContradictions.length})` },
                  { id: 'verified', label: `Verified (${verifiedContradictions.length})` },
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

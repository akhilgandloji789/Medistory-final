import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Clock, FileText, MessageSquare, QrCode, Search, Users } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { DOCTOR_NAV } from '../../lib/nav'
import { apiRequest } from '../../lib/api'
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/ui/States'
import { DaylightWaveBackdrop } from '../../components/ui/DaylightAccents'
import { QRScannerModal } from '../../components/doctor/QRScannerModal'

export function PatientDirectoryPage() {
  const [patients, setPatients] = useState([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [scannerOpen, setScannerOpen] = useState(false)

  const loadPatients = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest('/patients')
      setPatients(res.items || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadPatients()
  }, [])

  const filtered = patients.filter((p) => {
    const q = query.trim().toLowerCase()
    if (!q) return true
    return p.full_name.toLowerCase().includes(q) || p.patient_code.toLowerCase().includes(q)
  })

  return (
    <AppShell
      title="Patient Directory"
      subtitle="Access timelines, clinical AI chat, documents, and charts directly per patient"
      navItems={DOCTOR_NAV}
    >
      <div className="space-y-4">
        <div className="daylight-lavender-card relative overflow-hidden p-5 flex flex-wrap items-center justify-between gap-3">
          <DaylightWaveBackdrop variant="lavender" />
          <div className="relative z-10 flex-1 min-w-[220px] max-w-sm">
            <Search className="h-4 w-4 text-muted-slate absolute left-4 top-3.5" />
            <input
              type="search"
              aria-label="Search patients"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by name or patient code..."
              className="w-full rounded-full bg-white/90 pl-10 pr-4 py-2.5 text-sm shadow-card"
            />
          </div>
          <button
            type="button"
            data-cursor="Upload"
            onClick={() => setScannerOpen(true)}
            className="relative z-10 btn-ios-primary w-full sm:w-auto px-5 py-2.5 text-xs sm:text-sm"
          >
            <QrCode className="h-4 w-4" />
            Upload MedistoryID QR
          </button>
        </div>

        {loading ? (
          <LoadingSkeleton rows={4} />
        ) : error ? (
          <ErrorState message={error} onRetry={loadPatients} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No consented patients found"
            description="Once a patient approves your access request or shares their MedistoryID QR, their chart appears here."
          />
        ) : (
          <div className="daylight-card overflow-hidden">
            <div className="divide-y divide-soft-lavender/45">
              {filtered.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 hover:bg-pale-lavender/35 transition-colors"
                >
                  <Link to={`/doctor/patients/${p.id}`} className="min-w-0 flex-1">
                    <div className="flex items-center gap-2.5">
                      <span className="rounded-full bg-pale-lavender px-2.5 py-0.5 font-mono text-xs font-semibold text-secondary-navy">
                        {p.patient_code}
                      </span>
                      <p className="font-semibold text-primary-navy truncate">{p.full_name}</p>
                    </div>
                    <p className="text-xs text-muted-slate mt-1">
                      {p.date_of_birth || 'Unknown DOB'} · {p.sex || 'N/A'} · Blood {p.blood_group || '—'}
                    </p>
                  </Link>

                  <div className="w-full sm:w-auto grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                    <Link
                      to={`/doctor/patients/${p.id}?tab=timeline`}
                      className="btn-ios-soft w-full sm:w-auto px-3 sm:px-3.5 py-2 min-h-[40px] sm:min-h-[34px]"
                    >
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      History
                    </Link>
                    <Link
                      to={`/doctor/patients/${p.id}?tab=chat`}
                      className="btn-ios-soft w-full sm:w-auto px-3 sm:px-3.5 py-2 min-h-[40px] sm:min-h-[34px]"
                    >
                      <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                      AI Chat
                    </Link>
                    <Link
                      to={`/doctor/patients/${p.id}?tab=documents`}
                      className="btn-ios-soft w-full sm:w-auto px-3 sm:px-3.5 py-2 min-h-[40px] sm:min-h-[34px]"
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0" />
                      Upload &amp; Docs
                    </Link>
                    <Link
                      to={`/doctor/patients/${p.id}`}
                      className="btn-ios-primary w-full sm:w-auto px-3 sm:px-4 py-2 min-h-[40px] sm:min-h-[34px] text-xs"
                    >
                      Open Chart
                      <ChevronRight className="h-4 w-4 shrink-0" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      {scannerOpen && <QRScannerModal onClose={() => setScannerOpen(false)} />}
    </AppShell>
  )
}

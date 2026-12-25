import { useEffect, useState } from 'react'
import { CheckCircle2, ShieldCheck, ShieldOff, UserPlus } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { PATIENT_NAV } from '../../lib/nav'
import { apiRequest } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/ui/States'
import { DaylightWaveBackdrop } from '../../components/ui/DaylightAccents'

export function DoctorAccessPage() {
  const [rows, setRows] = useState([])
  const [expiryMap, setExpiryMap] = useState({})
  const [doctorEmail, setDoctorEmail] = useState('')
  const [granting, setGranting] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const toast = useToast()

  const loadAccess = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest('/me/access')
      setRows(res.items || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadAccess()
  }, [])

  const handleRespond = async (id, action) => {
    try {
      const exp = expiryMap[id]
      await apiRequest(`/me/access/${id}`, {
        method: 'PATCH',
        body: {
          action,
          expires_at: action === 'approve' && exp ? new Date(exp).toISOString() : null,
        },
      })
      toast.success(action === 'approve' ? 'Doctor consent approved.' : 'Doctor access revoked immediately.')
      await loadAccess()
    } catch (err) {
      toast.error(err.message)
    }
  }

  const handleGrantByEmail = async (e) => {
    e.preventDefault()
    if (!doctorEmail.trim()) return
    setGranting(true)
    try {
      await apiRequest('/me/access/grant', {
        method: 'POST',
        body: { doctor_email: doctorEmail.trim() },
      })
      toast.success(`Granted record access to ${doctorEmail.trim()}.`)
      setDoctorEmail('')
      await loadAccess()
    } catch (err) {
      toast.error(err.message)
    } finally {
      setGranting(false)
    }
  }

  return (
    <AppShell
      title="Doctor Access & Consent"
      subtitle="Share your records with a doctor by email or revoke active access immediately"
      navItems={PATIENT_NAV}
    >
      <div className="space-y-6">
        <section className="daylight-lavender-card relative overflow-hidden p-6">
          <DaylightWaveBackdrop variant="lavender" />
          <div className="relative z-10">
            <h2 className="font-display text-base font-semibold text-primary-navy">
              Share Records with a Doctor
            </h2>
            <p className="text-xs text-secondary-navy/90 mt-1">
              Enter a registered doctor&apos;s email so they can review your 5-minute clinical timeline, alerts, and PDFs.
            </p>
            <form onSubmit={handleGrantByEmail} className="mt-4 flex flex-col sm:flex-row gap-3">
              <input
                type="email"
                required
                value={doctorEmail}
                onChange={(e) => setDoctorEmail(e.target.value)}
                placeholder="doctor@hospital.org"
                className="input-ios w-full sm:flex-1 sm:min-w-[240px]"
              />
              <button type="submit" disabled={granting} className="btn-ios-primary w-full sm:w-auto px-5">
                <UserPlus className="h-4 w-4" />
                {granting ? 'Sharing...' : 'Grant Access'}
              </button>
            </form>
          </div>
        </section>

        {loading ? (
          <LoadingSkeleton rows={3} />
        ) : error ? (
          <ErrorState message={error} onRetry={loadAccess} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title="No doctors connected yet"
            description="Share your records above by entering your doctor's email, or wait for a clinician request."
          />
        ) : (
          <div className="daylight-card overflow-hidden">
          <div className="divide-y divide-soft-lavender/45">
            {rows.map((row) => (
              <div key={row.id} className="p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="font-display text-base font-semibold text-primary-navy">
                      {row.doctor?.full_name || 'Assigned Doctor'}
                    </h2>
                    <span
                      className={`inline-flex rounded-full px-3 py-0.5 text-xs font-semibold capitalize ${
                        row.status === 'active'
                          ? 'bg-sage/25 text-success-green'
                          : row.status === 'revoked'
                          ? 'bg-alert-red/12 text-alert-red'
                          : 'bg-soft-yellow/70 text-primary-navy'
                      }`}
                    >
                      {row.status}
                    </span>
                  </div>
                  <p className="text-xs text-muted-slate mt-1">
                    {row.doctor?.specialty || 'General'} · {row.doctor?.email}
                  </p>
                  {row.expires_at && (
                    <p className="text-xs text-muted-slate mt-1">
                      Expires: {new Date(row.expires_at).toLocaleString()}
                    </p>
                  )}
                </div>

                <div className="w-full sm:w-auto grid grid-cols-1 sm:flex sm:flex-wrap sm:items-center gap-2.5">
                  {row.status === 'pending' && (
                    <>
                      <div className="w-full sm:w-auto">
                        <label htmlFor={`exp-${row.id}`} className="sr-only">
                          Optional consent expiry
                        </label>
                        <input
                          id={`exp-${row.id}`}
                          type="datetime-local"
                          value={expiryMap[row.id] || ''}
                          onChange={(e) => setExpiryMap({ ...expiryMap, [row.id]: e.target.value })}
                          className="input-ios py-1.5 min-h-[40px] sm:min-h-[38px] text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRespond(row.id, 'approve')}
                        className="btn-ios-primary w-full sm:w-auto px-4 py-2 min-h-[40px] sm:min-h-[38px] text-xs"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Approve Access
                      </button>
                    </>
                  )}
                  {row.status !== 'revoked' && (
                    <button
                      type="button"
                      onClick={() => handleRespond(row.id, 'revoke')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-full border border-alert-red/40 w-full sm:w-auto px-4 py-2 min-h-[40px] sm:min-h-[38px] text-xs font-semibold text-alert-red hover:bg-alert-red/10 whitespace-nowrap"
                    >
                      <ShieldOff className="h-4 w-4" />
                      Revoke Immediately
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          </div>
        )}
      </div>
    </AppShell>
  )
}

import { useEffect, useState } from 'react'
import { KeyRound, Link2, ShieldOff } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { ADMIN_NAV } from '../../lib/nav'
import { apiRequest } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/ui/States'

export function AdminAccessPage() {
  const [doctors, setDoctors] = useState([])
  const [patients, setPatients] = useState([])
  const [assignments, setAssignments] = useState([])
  const [doctorId, setDoctorId] = useState('')
  const [patientId, setPatientId] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const toast = useToast()

  const loadAll = async () => {
    setLoading(true)
    setError('')
    try {
      const [docsRes, patsRes, accRes] = await Promise.all([
        apiRequest('/admin/doctors'),
        apiRequest('/admin/patients'),
        apiRequest('/admin/access'),
      ])
      setDoctors(docsRes.items || [])
      setPatients(patsRes.items || [])
      setAssignments(accRes.items || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadAll()
  }, [])

  const handleAssign = async (e) => {
    e.preventDefault()
    if (!doctorId || !patientId) return
    setSubmitting(true)
    try {
      await apiRequest('/admin/access', {
        method: 'POST',
        body: {
          doctor_id: doctorId,
          patient_id: patientId,
          expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
        },
      })
      toast.success('Doctor assigned (pending patient approval).')
      setExpiresAt('')
      await loadAll()
    } catch (err) {
      toast.error(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleRevoke = async (accessId) => {
    try {
      await apiRequest(`/admin/access/${accessId}`, {
        method: 'PATCH',
        body: { action: 'revoke' },
      })
      toast.success('Access revoked immediately.')
      await loadAll()
    } catch (err) {
      toast.error(err.message)
    }
  }

  return (
    <AppShell
      title="Access Management"
      subtitle="Assign doctors to patients (patient consent required to activate; admin can revoke)"
      navItems={ADMIN_NAV}
    >
      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAll} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="lg:col-span-4 daylight-card p-6 h-fit">
            <h2 className="font-display text-base font-semibold text-primary-navy">Assign Clinician</h2>
            <form onSubmit={handleAssign} className="mt-4 space-y-4">
              <div>
                <label htmlFor="assign-doc" className="block text-xs font-medium text-ink mb-1">
                  Doctor
                </label>
                <select
                  id="assign-doc"
                  required
                  value={doctorId}
                  onChange={(e) => setDoctorId(e.target.value)}
                  className="input-ios"
                >
                  <option value="">Select a doctor</option>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.full_name} ({d.email})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="assign-pat" className="block text-xs font-medium text-ink mb-1">
                  Patient
                </label>
                <select
                  id="assign-pat"
                  required
                  value={patientId}
                  onChange={(e) => setPatientId(e.target.value)}
                  className="input-ios"
                >
                  <option value="">Select a patient</option>
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name} ({p.patient_code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="assign-exp" className="block text-xs font-medium text-ink mb-1">
                  Optional expiry
                </label>
                <input
                  id="assign-exp"
                  type="datetime-local"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="input-ios"
                />
              </div>
              <button type="submit" disabled={submitting} className="btn-ios-primary w-full">
                <Link2 className="h-4 w-4" />
                {submitting ? 'Assigning...' : 'Assign Access (Pending)'}
              </button>
            </form>
          </section>

          <section className="lg:col-span-8">
            {assignments.length === 0 ? (
              <EmptyState
                icon={KeyRound}
                title="No access assignments yet"
                description="Assign a clinician to a patient to initiate consent."
              />
            ) : (
              <div className="daylight-card overflow-hidden">
                <div className="divide-y divide-warm-border">
                  {assignments.map((row) => (
                    <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 hover:bg-warm-canvas/60">
                      <div>
                        <p className="font-semibold text-primary-navy">
                          {row.doctor?.full_name} → {row.patient?.full_name}
                        </p>
                        <p className="text-xs text-muted-slate">
                          {row.doctor?.email} · {row.patient?.patient_code}
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold capitalize ${
                            row.status === 'active'
                              ? 'bg-sage/25 text-success-green'
                              : row.status === 'revoked'
                              ? 'bg-alert-red/10 text-alert-red'
                              : 'bg-soft-yellow/60 text-primary-navy'
                          }`}
                        >
                          {row.status}
                        </span>
                        {row.status !== 'revoked' && (
                          <button
                            type="button"
                            onClick={() => handleRevoke(row.id)}
                            className="inline-flex items-center gap-1 rounded-full border border-alert-red/40 px-3.5 py-1.5 text-xs font-semibold text-alert-red hover:bg-alert-red/10"
                          >
                            <ShieldOff className="h-3.5 w-3.5" />
                            Revoke
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </AppShell>
  )
}

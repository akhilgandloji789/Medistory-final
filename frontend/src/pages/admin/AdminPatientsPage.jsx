import { useEffect, useState } from 'react'
import { Check, Copy, Plus, Users } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { ADMIN_NAV } from '../../lib/nav'
import { apiRequest } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/ui/States'

export function AdminPatientsPage() {
  const [patients, setPatients] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState({
    full_name: '',
    email: '',
    patient_code: '',
    date_of_birth: '',
    sex: 'Male',
    blood_group: 'O+',
    emergency_contact_name: '',
    emergency_contact_phone: '',
  })
  const [submitting, setSubmitting] = useState(false)
  const [inviteLink, setInviteLink] = useState('')
  const [copied, setCopied] = useState(false)
  const toast = useToast()

  const loadPatients = async () => {
    setLoading(true)
    setError('')
    try {
      const data = await apiRequest('/admin/patients')
      setPatients(data.items || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadPatients()
  }, [])

  const handleCreate = async (e) => {
    e.preventDefault()
    setSubmitting(true)
    setInviteLink('')
    try {
      const res = await apiRequest('/admin/patients', {
        method: 'POST',
        body: {
          ...form,
          date_of_birth: form.date_of_birth || null,
          redirect_to: `${window.location.origin}/accept-invitation`,
        },
      })
      setInviteLink(res.invite_link || '')
      setForm({
        full_name: '',
        email: '',
        patient_code: '',
        date_of_birth: '',
        sex: 'Male',
        blood_group: 'O+',
        emergency_contact_name: '',
        emergency_contact_phone: '',
      })
      toast.success('Synthetic patient account created.')
      await loadPatients()
    } catch (err) {
      toast.error(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  const copyInvite = async () => {
    if (!inviteLink) return
    await navigator.clipboard.writeText(inviteLink)
    setCopied(true)
    toast.success('Invite link copied.')
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <AppShell
      title="Patients"
      subtitle="Register synthetic patient records and issue invitation-only accounts"
      navItems={ADMIN_NAV}
    >
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="lg:col-span-5 daylight-card p-6 h-fit">
          <h2 className="font-display text-base font-semibold text-primary-navy">Create Synthetic Patient</h2>
          <form onSubmit={handleCreate} className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="pat-name" className="block text-xs font-medium text-ink mb-1">
                  Full name
                </label>
                <input
                  id="pat-name"
                  type="text"
                  required
                  value={form.full_name}
                  onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                  placeholder="Raghavendra Rao"
                  className="input-ios"
                />
              </div>
              <div>
                <label htmlFor="pat-code" className="block text-xs font-medium text-ink mb-1">
                  Patient code
                </label>
                <input
                  id="pat-code"
                  type="text"
                  required
                  value={form.patient_code}
                  onChange={(e) => setForm({ ...form, patient_code: e.target.value })}
                  placeholder="SYN-2026-001"
                  className="input-ios"
                />
              </div>
            </div>

            <div>
              <label htmlFor="pat-email" className="block text-xs font-medium text-ink mb-1">
                Email
              </label>
              <input
                id="pat-email"
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="patient@medistory.demo"
                className="input-ios"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="pat-dob" className="block text-xs font-medium text-ink mb-1">
                  Date of birth
                </label>
                <input
                  id="pat-dob"
                  type="date"
                  value={form.date_of_birth}
                  onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })}
                  className="input-ios"
                />
              </div>
              <div>
                <label htmlFor="pat-sex" className="block text-xs font-medium text-ink mb-1">
                  Sex
                </label>
                <select
                  id="pat-sex"
                  value={form.sex}
                  onChange={(e) => setForm({ ...form, sex: e.target.value })}
                  className="input-ios"
                >
                  <option>Male</option>
                  <option>Female</option>
                  <option>Other</option>
                </select>
              </div>
              <div>
                <label htmlFor="pat-blood" className="block text-xs font-medium text-ink mb-1">
                  Blood group
                </label>
                <input
                  id="pat-blood"
                  type="text"
                  value={form.blood_group}
                  onChange={(e) => setForm({ ...form, blood_group: e.target.value })}
                  className="input-ios"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="pat-ec-name" className="block text-xs font-medium text-ink mb-1">
                  Emergency contact
                </label>
                <input
                  id="pat-ec-name"
                  type="text"
                  value={form.emergency_contact_name}
                  onChange={(e) => setForm({ ...form, emergency_contact_name: e.target.value })}
                  placeholder="Ananya Rao"
                  className="input-ios"
                />
              </div>
              <div>
                <label htmlFor="pat-ec-phone" className="block text-xs font-medium text-ink mb-1">
                  Emergency phone
                </label>
                <input
                  id="pat-ec-phone"
                  type="text"
                  value={form.emergency_contact_phone}
                  onChange={(e) => setForm({ ...form, emergency_contact_phone: e.target.value })}
                  placeholder="+91-90000-00001"
                  className="input-ios"
                />
              </div>
            </div>

            <button type="submit" disabled={submitting} className="btn-ios-primary w-full mt-1">
              <Plus className="h-4 w-4" />
              {submitting ? 'Creating patient...' : 'Create Patient Invite'}
            </button>
          </form>

          {inviteLink && (
            <div className="mt-4 rounded-card border border-soft-lavender bg-pale-lavender p-4 space-y-2">
              <p className="text-xs font-semibold text-primary-navy">Patient Invite Link</p>
              <p className="text-[11px] text-muted-slate break-all">{inviteLink}</p>
              <button type="button" onClick={copyInvite} className="btn-ios-primary px-4 py-1.5 min-h-[36px] text-xs">
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy Invite Link'}
              </button>
            </div>
          )}
        </section>

        <section className="lg:col-span-7">
          {loading ? (
            <LoadingSkeleton rows={4} />
          ) : error ? (
            <ErrorState message={error} onRetry={loadPatients} />
          ) : patients.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No synthetic patients yet"
              description="Register a patient record to assign clinicians."
            />
          ) : (
            <div className="daylight-card overflow-hidden">
              <div className="divide-y divide-warm-border">
                {patients.map((pat) => (
                  <div key={pat.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 hover:bg-warm-canvas/60">
                    <div>
                      <span className="font-mono text-[11px] font-semibold text-secondary-navy">
                        {pat.patient_code}
                      </span>
                      <p className="font-semibold text-primary-navy">{pat.full_name}</p>
                      <p className="text-xs text-muted-slate">
                        {pat.date_of_birth || 'Unknown DOB'} · {pat.sex || 'N/A'}
                      </p>
                    </div>
                    <span className="rounded-full bg-pale-lavender px-3 py-1 text-xs font-semibold text-primary-navy">
                      {pat.blood_group || '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  )
}

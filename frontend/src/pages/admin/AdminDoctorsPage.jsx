import { useEffect, useState } from 'react'
import { Copy, Check, Plus, Stethoscope } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { ADMIN_NAV } from '../../lib/nav'
import { apiRequest } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/ui/States'

export function AdminDoctorsPage() {
  const [doctors, setDoctors] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [specialty, setSpecialty] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [inviteLink, setInviteLink] = useState('')
  const [copied, setCopied] = useState(false)
  const toast = useToast()

  const loadDoctors = async () => {
    setLoading(true)
    setError('')
    try {
      const data = await apiRequest('/admin/doctors')
      setDoctors(data.items || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadDoctors()
  }, [])

  const handleCreate = async (e) => {
    e.preventDefault()
    setSubmitting(true)
    setInviteLink('')
    try {
      const res = await apiRequest('/admin/doctors', {
        method: 'POST',
        body: {
          full_name: fullName.trim(),
          email: email.trim(),
          specialty: specialty.trim() || null,
          redirect_to: `${window.location.origin}/accept-invitation`,
        },
      })
      setInviteLink(res.invite_link || '')
      setFullName('')
      setEmail('')
      setSpecialty('')
      toast.success('Doctor invitation created.')
      await loadDoctors()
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
    toast.success('Invite link copied to clipboard.')
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <AppShell
      title="Doctors"
      subtitle="Invite and manage clinician accounts (invitation-only)"
      navItems={ADMIN_NAV}
    >
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="lg:col-span-4 daylight-card p-6 h-fit">
          <h2 className="font-display text-base font-semibold text-primary-navy">Invite Doctor</h2>
          <form onSubmit={handleCreate} className="mt-4 space-y-4">
            <div>
              <label htmlFor="doc-name" className="block text-xs font-medium text-ink mb-1">
                Full name
              </label>
              <input
                id="doc-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Dr. Meera Nair"
                className="input-ios"
              />
            </div>
            <div>
              <label htmlFor="doc-email" className="block text-xs font-medium text-ink mb-1">
                Email
              </label>
              <input
                id="doc-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="doctor@hospital.demo"
                className="input-ios"
              />
            </div>
            <div>
              <label htmlFor="doc-spec" className="block text-xs font-medium text-ink mb-1">
                Specialty
              </label>
              <input
                id="doc-spec"
                type="text"
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                placeholder="Internal Medicine"
                className="input-ios"
              />
            </div>
            <button type="submit" disabled={submitting} className="btn-ios-primary w-full">
              <Plus className="h-4 w-4" />
              {submitting ? 'Creating invite...' : 'Create Doctor Invite'}
            </button>
          </form>

          {inviteLink && (
            <div className="mt-5 rounded-card border border-soft-lavender bg-pale-lavender p-4 space-y-2.5">
              <p className="text-xs font-semibold text-primary-navy">Set-password Invite Link</p>
              <p className="text-[11px] text-muted-slate break-all">{inviteLink}</p>
              <button type="button" onClick={copyInvite} className="btn-ios-primary px-4 py-1.5 min-h-[36px] text-xs">
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy Invite Link'}
              </button>
            </div>
          )}
        </section>

        <section className="lg:col-span-8">
          {loading ? (
            <LoadingSkeleton rows={4} />
          ) : error ? (
            <ErrorState message={error} onRetry={loadDoctors} />
          ) : doctors.length === 0 ? (
            <EmptyState
              icon={Stethoscope}
              title="No doctors invited yet"
              description="Use the form on the left to invite your first clinician."
            />
          ) : (
            <div className="daylight-card overflow-hidden">
              <div className="divide-y divide-warm-border">
                {doctors.map((doc) => (
                  <div key={doc.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 hover:bg-warm-canvas/60">
                    <div>
                      <p className="font-semibold text-primary-navy">{doc.full_name}</p>
                      <p className="text-xs text-muted-slate">
                        {doc.email} · {doc.specialty || 'General'}
                      </p>
                    </div>
                    <span className="inline-flex rounded-full bg-sage/25 px-3 py-1 text-xs font-semibold text-success-green">
                      {doc.is_active ? 'Active' : 'Disabled'}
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

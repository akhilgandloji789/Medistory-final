import { useEffect, useState } from 'react'
import { UserCheck } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { PATIENT_NAV } from '../../lib/nav'
import { useAuth } from '../../context/AuthContext'
import { apiRequest } from '../../lib/api'
import { ErrorState, LoadingSkeleton } from '../../components/ui/States'
import { DaylightWaveBackdrop } from '../../components/ui/DaylightAccents'

export function ProfilePage() {
  const { profile } = useAuth()
  const [patient, setPatient] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadProfile = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest('/me/record')
      setPatient(res.patient)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadProfile()
  }, [])

  return (
    <AppShell title="My Profile" subtitle="Account & synthetic patient demographics" navItems={PATIENT_NAV}>
      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadProfile} />
      ) : (
        <div className="daylight-card relative overflow-hidden p-6 max-w-2xl space-y-5">
          <DaylightWaveBackdrop variant="lavender" />
          <div className="relative z-10 flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-pale-lavender text-secondary-navy">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-primary-navy">{patient?.full_name}</h2>
              <p className="text-xs text-muted-slate">{profile?.email}</p>
            </div>
          </div>
          <dl className="relative z-10 grid gap-4 sm:grid-cols-2 text-sm">
            <div className="rounded-[5px] bg-[#FBF8EC]/90 p-4">
              <dt className="text-xs text-muted-slate">Patient Code</dt>
              <dd className="font-mono font-semibold text-primary-navy mt-0.5">{patient?.patient_code}</dd>
            </div>
            <div className="rounded-[5px] bg-[#FBF8EC]/90 p-4">
              <dt className="text-xs text-muted-slate">Date of Birth / Sex</dt>
              <dd className="font-semibold text-ink mt-0.5">
                {patient?.date_of_birth || 'Unknown'} · {patient?.sex || 'N/A'}
              </dd>
            </div>
            <div className="rounded-[5px] bg-[#FBF8EC]/90 p-4">
              <dt className="text-xs text-muted-slate">Blood Group</dt>
              <dd className="font-semibold text-ink mt-0.5">{patient?.blood_group || 'N/A'}</dd>
            </div>
            <div className="rounded-[5px] bg-[#FBF8EC]/90 p-4">
              <dt className="text-xs text-muted-slate">Emergency Contact</dt>
              <dd className="font-semibold text-ink mt-0.5">
                {patient?.emergency_contact_name || 'Not set'} ({patient?.emergency_contact_phone || '—'})
              </dd>
            </div>
          </dl>
        </div>
      )}
    </AppShell>
  )
}

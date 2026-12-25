import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { AlertCircle, ShieldAlert } from 'lucide-react'
import { apiRequest } from '../lib/api'
import { DisclaimerBanner } from '../components/layout/DisclaimerBanner'
import { ErrorState, LoadingSkeleton } from '../components/ui/States'
import { MedistoryLogo } from '../components/ui/MedistoryLogo'

export function EmergencyPassportView() {
  const { token } = useParams()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadPassport = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest(`/share/${encodeURIComponent(token)}`, { skipAuth: true })
      setData(res)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadPassport()
  }, [token])

  return (
    <div className="min-h-screen flex flex-col">
      <DisclaimerBanner />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">
        {loading ? (
          <LoadingSkeleton rows={4} />
        ) : error ? (
          <ErrorState title="Emergency Passport Unavailable" message={error} onRetry={loadPassport} />
        ) : data && (
          <div className="rounded-[32px] border border-warm-border bg-gradient-to-br from-white via-[#FCFBFE] to-[#EFEDFD] p-8 shadow-soft space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-warm-border pb-4">
              <div>
                <div className="mb-3">
                  <MedistoryLogo size="sm" />
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-alert-red/12 px-3.5 py-1 text-xs font-semibold text-alert-red">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Emergency Medical Passport (Read-Only)
                </span>
                <h1 className="mt-2 font-display text-2xl font-bold text-primary-navy">
                  Patient Code: {data.patient_code}
                </h1>
              </div>
              <div className="text-xs text-muted-slate text-right">
                <p>Expires: {new Date(data.expires_at).toLocaleString()}</p>
                <p>Views: {data.access_count}</p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 text-sm">
              <div className="rounded-card border border-alert-red/30 bg-alert-red/5 p-4">
                <h2 className="flex items-center gap-1.5 font-semibold text-alert-red text-xs uppercase tracking-wider">
                  <AlertCircle className="h-4 w-4" />
                  Documented Allergies
                </h2>
                <ul className="mt-2 space-y-1 text-ink font-semibold">
                  {(data.allergies || []).map((a, i) => (
                    <li key={i}>{a.name}</li>
                  ))}
                  {!data.allergies?.length && <li className="text-muted-slate">None documented</li>}
                </ul>
              </div>

              <div className="rounded-card border border-warm-border bg-warm-canvas p-4">
                <h2 className="font-semibold text-primary-navy text-xs uppercase tracking-wider">
                  Emergency Contact
                </h2>
                <p className="mt-2 font-semibold text-ink">{data.emergency_contact?.name || 'Not listed'}</p>
                <p className="text-muted-slate">{data.emergency_contact?.phone || '—'}</p>
              </div>

              <div className="rounded-card border border-warm-border bg-warm-canvas p-4">
                <h2 className="font-semibold text-primary-navy text-xs uppercase tracking-wider">
                  Documented Conditions
                </h2>
                <ul className="mt-2 space-y-1 text-ink">
                  {(data.documented_conditions || []).map((c, i) => (
                    <li key={i}>{c.name}</li>
                  ))}
                  {!data.documented_conditions?.length && <li className="text-muted-slate">None</li>}
                </ul>
              </div>

              <div className="rounded-card border border-warm-border bg-warm-canvas p-4">
                <h2 className="font-semibold text-primary-navy text-xs uppercase tracking-wider">
                  Latest Documented Medications
                </h2>
                <ul className="mt-2 space-y-1 text-ink">
                  {(data.latest_documented_medications || []).map((m, i) => (
                    <li key={i}>
                      {m.name} {m.dosage || ''} {m.frequency || ''}
                    </li>
                  ))}
                  {!data.latest_documented_medications?.length && (
                    <li className="text-muted-slate">None</li>
                  )}
                </ul>
              </div>
            </div>

            {data.procedures?.length > 0 && (
              <div className="rounded-card border border-warm-border bg-warm-canvas p-4 text-sm">
                <h2 className="font-semibold text-primary-navy text-xs uppercase tracking-wider">
                  Documented Procedures
                </h2>
                <ul className="mt-2 space-y-1 text-ink">
                  {data.procedures.map((p, i) => (
                    <li key={i}>
                      {p.name} {p.date ? `(${p.date})` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  )
}

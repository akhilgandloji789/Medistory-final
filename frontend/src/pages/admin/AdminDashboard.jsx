import { useEffect, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertCircle, FileText, KeyRound, Stethoscope, Users } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { ADMIN_NAV } from '../../lib/nav'
import { apiRequest } from '../../lib/api'
import { ErrorState, LoadingSkeleton } from '../../components/ui/States'
import { DaylightWaveBackdrop } from '../../components/ui/DaylightAccents'
import { NumberOdometer } from '../../components/ui/NumberOdometer'

export function AdminDashboard() {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadStats = async () => {
    setLoading(true)
    setError('')
    try {
      const data = await apiRequest('/admin/stats')
      setStats(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadStats()
  }, [])

  const cards = stats?.cards || {}
  const statItems = [
    { label: 'Doctors', value: cards.doctors ?? 0, icon: Stethoscope, accent: 'bg-pale-lavender text-secondary-navy' },
    { label: 'Patients', value: cards.patients ?? 0, icon: Users, accent: 'bg-pale-lavender text-secondary-navy' },
    { label: 'Active Consents', value: cards.active_consents ?? 0, icon: KeyRound, accent: 'bg-sage/25 text-success-green' },
    { label: 'Documents', value: cards.documents ?? 0, icon: FileText, accent: 'bg-soft-yellow/60 text-primary-navy' },
    { label: 'Open Discrepancies', value: cards.open_discrepancies ?? 0, icon: AlertCircle, accent: 'bg-alert-red/12 text-alert-red' },
  ]

  const chartData = stats?.chart || []

  return (
    <AppShell
      title="Admin Overview"
      subtitle="Platform roster, consent status, and operational audit metrics (no clinical access)"
      navItems={ADMIN_NAV}
    >
      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadStats} />
      ) : (
        <div className="space-y-6">
          <section aria-label="System metrics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {statItems.map((item) => {
              const Icon = item.icon
              return (
                <div key={item.label} className="daylight-card relative overflow-hidden p-5">
                  <DaylightWaveBackdrop variant="lavender" />
                  <div className="relative z-10">
                    <div className={`inline-flex h-11 w-11 items-center justify-center rounded-full ${item.accent}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <p className="mt-4 text-xs font-medium uppercase tracking-wider text-muted-slate">
                      {item.label}
                    </p>
                    <p className="mt-1 font-display text-2xl font-bold text-primary-navy">
                      <NumberOdometer value={item.value} />
                    </p>
                  </div>
                </div>
              )
            })}
          </section>

          <div className="grid gap-5 lg:grid-cols-12">
            <section className="lg:col-span-8 daylight-lavender-card relative overflow-hidden p-6">
              <DaylightWaveBackdrop variant="lavender" />
              <div className="relative z-10 flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-primary-navy">
                    Document Pipeline Breakdown
                  </h2>
                  <p className="text-xs text-muted-slate mt-0.5">
                    Aggregated document counts by processing stage across the workspace.
                  </p>
                </div>
                <span className="rounded-full bg-pale-lavender px-3 py-1 text-xs font-semibold text-secondary-navy">
                  Live Counts
                </span>
              </div>
              <div className="relative z-10 mt-6 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#DCD5B9" vertical={false} />
                    <XAxis dataKey="status" tick={{ fill: '#535775', fontSize: 12 }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fill: '#535775', fontSize: 12 }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '18px',
                        border: '1px solid #E9E6E2',
                        backgroundColor: '#FFFFFF',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="count" radius={[14, 14, 14, 14]} barSize={32}>
                      {chartData.map((entry, idx) => (
                        <Cell
                          key={entry.status || idx}
                          fill={
                            entry.status === 'done'
                              ? '#F8DF86'
                              : entry.status === 'failed'
                              ? '#D95353'
                              : '#D9D8F7'
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="lg:col-span-4 daylight-navy-card relative overflow-hidden p-6 flex flex-col justify-between">
              <DaylightWaveBackdrop variant="navy" />
              <div className="relative z-10 space-y-2">
                <h2 className="font-display text-xl font-bold">Zero Clinical Access</h2>
                <p className="text-sm text-soft-lavender/90 leading-relaxed">
                  Admins manage clinicians, consent, and audit logs—blocked from clinical notes and PDFs.
                </p>
              </div>
              <div className="relative z-10 mt-6 rounded-full bg-white/10 px-4 py-2 text-xs font-medium text-soft-yellow w-fit">
                RLS + Service Guard Active
              </div>
            </section>
          </div>
        </div>
      )}
    </AppShell>
  )
}

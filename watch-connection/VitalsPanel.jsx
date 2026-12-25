/**
 * watch-connection/VitalsPanel.jsx
 *
 * Web display of Health Connect readings that the Android companion app has
 * already synced to the backend. This panel does not and cannot read Health
 * Connect: browsers have no Health Connect API.
 *
 * Not mounted into any existing page. To review it, render
 * <VitalsPanel patientId={...} /> from a patient or doctor page later.
 * Tailwind only scans frontend/src, so add '../watch-connection/**' to
 * frontend/tailwind.config.js content before relying on its utility classes.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, Droplets, Footprints, HeartPulse, Moon, RefreshCw, Smartphone, Info } from 'lucide-react'
import { getHealthSummary, getHealthSamples, isNotImplementedError } from './healthApiClient'
import { HEALTH_METRICS, METRIC_META, formatReading } from './healthTypes'

const METRIC_ICON = {
  heart_rate: HeartPulse,
  steps: Footprints,
  sleep: Moon,
  spo2: Droplets,
  blood_pressure: Activity,
}

const RANGE_OPTIONS = [
  { id: '1', label: '24 hours', hours: 24 },
  { id: '7', label: '7 days', hours: 24 * 7 },
  { id: '30', label: '30 days', hours: 24 * 30 },
]

function formatWhen(iso) {
  if (!iso) return 'Unknown time'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'Unknown time'
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }) + ' IST'
}

function dayKey(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'Unknown date'
  return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })
}

function connectionLabel(connections) {
  if (!connections || connections.length === 0) return { text: 'No Android device connected', tone: 'muted' }
  const active = connections.filter((c) => c.status === 'active')
  if (active.length === 0) return { text: 'Health Connect sync stopped', tone: 'warn' }
  return { text: `Health Connect connected (${active.length} device${active.length > 1 ? 's' : ''})`, tone: 'ok' }
}

/**
 * @param {{ patientId: string, refreshMs?: number }} props
 * refreshMs: how often the web page re-reads stored data (default 5 minutes). This only
 * refreshes the display; the phone decides when new readings are uploaded.
 */
export function VitalsPanel({ patientId, refreshMs = 5 * 60 * 1000 }) {
  const [summary, setSummary] = useState(null)
  const [samples, setSamples] = useState([])
  const [metricFilter, setMetricFilter] = useState('all')
  const [range, setRange] = useState('7')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [unavailable, setUnavailable] = useState(false)

  const load = useCallback(async () => {
    if (!patientId) return
    setError('')
    try {
      const hours = RANGE_OPTIONS.find((r) => r.id === range)?.hours || 168
      const from = new Date(Date.now() - hours * 3600 * 1000).toISOString()
      const [sum, list] = await Promise.all([
        getHealthSummary(patientId),
        getHealthSamples(patientId, {
          from,
          metric: metricFilter === 'all' ? undefined : metricFilter,
          limit: 500,
        }),
      ])
      if (sum?.patient_id && sum.patient_id !== patientId) {
        throw new Error('Received readings for a different patient record')
      }
      setSummary(sum)
      setSamples(Array.isArray(list?.items) ? list.items.filter((s) => !s.patient_id || s.patient_id === patientId) : [])
      setUnavailable(false)
    } catch (err) {
      if (isNotImplementedError(err)) {
        setUnavailable(true)
        setSummary(null)
        setSamples([])
      } else {
        setError(err?.message || 'Unable to load device readings.')
      }
    } finally {
      setLoading(false)
    }
  }, [patientId, range, metricFilter])

  useEffect(() => {
    setLoading(true)
    load()
    if (!refreshMs) return undefined
    const id = setInterval(load, refreshMs)
    return () => clearInterval(id)
  }, [load, refreshMs])

  const groups = useMemo(() => {
    const sorted = [...samples].sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
    const map = new Map()
    for (const s of sorted) {
      const key = dayKey(s.started_at)
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(s)
    }
    return [...map.entries()]
  }, [samples])

  const conn = connectionLabel(summary?.connections)

  return (
    <section className="daylight-card p-6 space-y-5" aria-labelledby="vitals-panel-title">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="vitals-panel-title" className="font-display text-lg font-semibold text-primary-navy">
            Device vitals
          </h2>
          <p className="mt-1 text-xs text-muted-slate">
            Synced from Android Health Connect. Device data for clinician review, not a diagnosis.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded-full border border-warm-border bg-cream-surface px-3 py-1.5 text-xs font-medium text-primary-navy"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </header>

      <div className="flex items-start gap-2 rounded-[14px] border border-warm-border bg-pale-lavender/70 px-3 py-2 text-xs text-ink">
        <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-primary-navy" />
        <p>
          This browser cannot read Health Connect. Readings appear here only after the patient installs the
          Medistory Android app, grants Health Connect permission, and the app syncs. The phone checks for new
          data about every 5 to 10 minutes, and Android may delay background syncs.
        </p>
      </div>

      {loading && <div className="h-24 w-full rounded-[22px] bg-white/60 animate-pulse" aria-busy="true" />}

      {!loading && unavailable && (
        <div className="rounded-[14px] border border-warm-border bg-cream-surface px-4 py-6 text-center text-sm text-muted-slate">
          Device readings are not available yet. The wearables endpoints are not enabled on the Medistory API.
        </div>
      )}

      {!loading && error && (
        <div role="alert" className="rounded-[14px] border border-alert-red/30 bg-alert-red/5 px-4 py-3 text-sm text-alert-red">
          {error}
        </div>
      )}

      {!loading && !unavailable && !error && (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span
              className={
                conn.tone === 'ok' ? 'font-medium text-success-green' : conn.tone === 'warn' ? 'font-medium text-alert-red' : 'text-muted-slate'
              }
            >
              {conn.text}
            </span>
            <span className="text-muted-slate">Last sync: {summary?.last_sync_at ? formatWhen(summary.last_sync_at) : 'Never'}</span>
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {HEALTH_METRICS.map((metric) => {
              const Icon = METRIC_ICON[metric]
              let reading = summary?.latest?.[metric]
              let caption = reading ? formatWhen(reading.measured_at) : ''
              if (metric === 'steps' && summary?.steps_today) {
                reading = { value: summary.steps_today.total }
                caption = 'Today'
              }
              if (metric === 'sleep' && summary?.last_sleep) {
                reading = { value: summary.last_sleep.minutes }
                caption = `Ended ${formatWhen(summary.last_sleep.ended_at)}`
              }
              return (
                <div key={metric} className="rounded-[14px] border border-warm-border bg-cream-surface p-3">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-muted-slate">
                    <Icon className="h-3.5 w-3.5 text-primary-navy" />
                    {METRIC_META[metric].label}
                  </div>
                  <div className="mt-2 font-display text-base font-semibold text-ink">{formatReading(metric, reading)}</div>
                  <div className="mt-1 text-[11px] text-muted-slate">{caption || '\u00a0'}</div>
                </div>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-muted-slate" htmlFor="vitals-metric">Metric</label>
            <select
              id="vitals-metric"
              value={metricFilter}
              onChange={(e) => setMetricFilter(e.target.value)}
              className="rounded-full border border-warm-border bg-cream-surface px-3 py-1 text-xs text-ink"
            >
              <option value="all">All</option>
              {HEALTH_METRICS.map((m) => (
                <option key={m} value={m}>{METRIC_META[m].label}</option>
              ))}
            </select>
            <label className="ml-2 text-xs text-muted-slate" htmlFor="vitals-range">Range</label>
            <select
              id="vitals-range"
              value={range}
              onChange={(e) => setRange(e.target.value)}
              className="rounded-full border border-warm-border bg-cream-surface px-3 py-1 text-xs text-ink"
            >
              {RANGE_OPTIONS.map((r) => (
                <option key={r.id} value={r.id}>{r.label}</option>
              ))}
            </select>
          </div>

          <div aria-label="Device readings timeline">
            {groups.length === 0 ? (
              <p className="rounded-[14px] border border-dashed border-warm-border px-4 py-6 text-center text-sm text-muted-slate">
                No device readings stored for this period.
              </p>
            ) : (
              <ol className="relative space-y-5 border-l border-warm-border pl-5">
                {groups.map(([day, items]) => (
                  <li key={day}>
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-primary-navy">{day}</div>
                    <ul className="space-y-2">
                      {items.map((s) => {
                        const Icon = METRIC_ICON[s.metric] || Activity
                        return (
                          <li key={s.id || `${s.metric}-${s.source_record_id}`} className="relative flex items-start gap-3">
                            <span className="absolute -left-[27px] mt-1.5 h-2.5 w-2.5 rounded-full bg-primary-navy" />
                            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary-navy" />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap justify-between gap-2 text-sm">
                                <span className="font-medium text-ink">
                                  {METRIC_META[s.metric]?.label || s.metric}: {formatReading(s.metric, s)}
                                </span>
                                <span className="text-xs text-muted-slate">{formatWhen(s.started_at)}</span>
                              </div>
                              <div className="text-[11px] text-muted-slate">
                                Health Connect{s.source_app ? ` · ${s.source_app}` : ''}{s.device_name ? ` · ${s.device_name}` : ''}
                              </div>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <p className="flex items-start gap-1.5 text-[11px] text-muted-slate">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Wearable readings can be incomplete or delayed. They are shown as recorded by the device and are kept
            separate from facts extracted from medical documents.
          </p>
        </>
      )}
    </section>
  )
}

export default VitalsPanel

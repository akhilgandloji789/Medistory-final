import { useEffect, useState } from 'react'
import { ExternalLink, GitCompare } from 'lucide-react'
import { apiRequest } from '../../lib/api'
import { ErrorState, LoadingSkeleton } from '../ui/States'
import { DaylightWaveBackdrop } from '../ui/DaylightAccents'

export function CompareTab({ patientId, onOpenDocument }) {
  const [mode, setMode] = useState('last-visit')
  const [year, setYear] = useState('2023')
  const [visits, setVisits] = useState([])
  const [visitId, setVisitId] = useState('')
  const [diff, setDiff] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    apiRequest(`/patients/${patientId}/timeline?category=hospital_visit`)
      .then((res) => {
        const list = res.dated || []
        setVisits(list)
        if (list.length > 0 && !visitId) {
          setVisitId(list[list.length - 1].visit_id || '')
        }
      })
      .catch(() => {})
  }, [patientId])

  const runCompare = async (overrideMode = mode) => {
    setLoading(true)
    setError('')
    try {
      const body = {
        mode: overrideMode,
        year: overrideMode === 'year' ? Number(year) : null,
        visit_id: overrideMode === 'visit' && visitId ? visitId : null,
        include_narrative: true,
      }
      const res = await apiRequest(`/patients/${patientId}/compare`, { method: 'POST', body })
      setDiff(res)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    runCompare(mode)
  }, [patientId])

  return (
    <div className="space-y-5">
      <section className="daylight-card p-5 flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-auto">
          <span className="block text-xs font-semibold uppercase tracking-wider text-muted-slate mb-2">
            Compare Mode
          </span>
          <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
            {[
              { id: 'last-visit', label: 'What Changed Since Last Visit' },
              { id: 'year', label: 'Time Machine (Year vs Today)' },
              { id: 'visit', label: 'Visit vs Today' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setMode(m.id)
                  runCompare(m.id)
                }}
                className={`rounded-full px-4 py-2.5 sm:py-2 min-h-[40px] sm:min-h-[36px] text-xs font-semibold text-center transition-[background-color,color,border-color,box-shadow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
                  mode === m.id
                    ? 'bg-primary-navy text-white shadow-pill'
                    : 'border border-warm-border bg-warm-canvas text-ink hover:bg-pale-lavender'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {mode === 'year' && (
          <div className="flex items-end gap-2">
            <div>
              <label htmlFor="cmp-year" className="block text-xs text-muted-slate mb-1">
                Snapshot Year
              </label>
              <input
                id="cmp-year"
                type="number"
                min="1950"
                max="2100"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="input-ios w-28 py-1.5 min-h-[38px]"
              />
            </div>
            <button
              type="button"
              onClick={() => runCompare('year')}
              className="btn-ios-primary px-5 py-1.5 min-h-[38px] text-xs"
            >
              Compare
            </button>
          </div>
        )}

        {mode === 'visit' && (
          <div className="flex items-end gap-2">
            <div>
              <label htmlFor="cmp-visit" className="block text-xs text-muted-slate mb-1">
                Select Visit
              </label>
              <select
                id="cmp-visit"
                value={visitId}
                onChange={(e) => setVisitId(e.target.value)}
                className="input-ios py-1.5 min-h-[38px]"
              >
                {visits.map((v) => (
                  <option key={v.id} value={v.visit_id}>
                    {v.event_date} · {v.hospital_name || v.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => runCompare('visit')}
              className="btn-ios-primary px-5 py-1.5 min-h-[38px] text-xs"
            >
              Compare
            </button>
          </div>
        )}
      </section>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => runCompare(mode)} />
      ) : diff && (
        <div className="space-y-5">
          <div className="daylight-navy-card relative overflow-hidden p-6">
            <DaylightWaveBackdrop variant="navy" />
            <div className="relative z-10 max-w-3xl">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-soft-yellow">
                <GitCompare className="h-4 w-4" />
                {diff.snapshot_a_label} → {diff.snapshot_b_label}
              </div>
              <p className="mt-2.5 text-sm leading-relaxed text-white/95">{diff.neutral_narrative}</p>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <SectionList
              title={`Medication Changes (${diff.medication_changes?.length || 0})`}
              items={diff.medication_changes || []}
              renderRow={(m) => (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-primary-navy capitalize">{m.change_type.replace('_', ' ')}: </span>
                    <span className="text-ink font-medium">{m.medication}</span>
                    {m.from_dosage || m.to_dosage ? (
                      <span className="text-muted-slate">
                        {' '}
                        ({m.from_dosage || '—'} → {m.to_dosage || 'stopped'})
                      </span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDocument(m.document_id, m.source_page)}
                    className="btn-ios-soft px-2.5 py-1 min-h-[28px]"
                  >
                    p.{m.source_page}
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              )}
            />

            <SectionList
              title={`Lab Changes (${diff.lab_changes?.length || 0})`}
              items={diff.lab_changes || []}
              renderRow={(l) => (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-ink">{l.name}: </span>
                    <span>
                      {l.value} {l.unit || ''}
                    </span>
                    <span className="text-muted-slate"> · {l.event_date || 'undated'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDocument(l.document_id, l.source_page)}
                    className="btn-ios-soft px-2.5 py-1 min-h-[28px]"
                  >
                    p.{l.source_page}
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              )}
            />

            <SectionList
              title={`New Conditions (${diff.new_conditions?.length || 0})`}
              items={diff.new_conditions || []}
              renderRow={(c) => (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span>
                    <strong className="text-ink">{c.name}</strong> · {c.event_date || 'undated'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenDocument(c.document_id, c.source_page)}
                    className="btn-ios-soft px-2.5 py-1 min-h-[28px]"
                  >
                    p.{c.source_page}
                  </button>
                </div>
              )}
            />

            <SectionList
              title={`Procedures & Allergies (${(diff.new_procedures?.length || 0) + (diff.allergy_updates?.length || 0)})`}
              items={[...(diff.new_procedures || []), ...(diff.allergy_updates || [])]}
              renderRow={(x) => (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span>
                    <strong className="text-ink">{x.name}</strong> · {x.event_date || 'undated'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenDocument(x.document_id, x.source_page)}
                    className="btn-ios-soft px-2.5 py-1 min-h-[28px]"
                  >
                    p.{x.source_page}
                  </button>
                </div>
              )}
            />
          </div>
        </div>
      )}
    </div>
  )
}

function SectionList({ title, items, renderRow }) {
  return (
    <div className="daylight-card p-5 space-y-3">
      <h3 className="font-display text-sm font-bold text-primary-navy">{title}</h3>
      {items.length === 0 ? (
        <p className="text-xs text-muted-slate">No differences recorded in this section.</p>
      ) : (
        <ul className="space-y-2.5 divide-y divide-warm-border">
          {items.map((item, idx) => (
            <li key={idx} className="pt-2.5 first:pt-0">
              {renderRow(item)}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

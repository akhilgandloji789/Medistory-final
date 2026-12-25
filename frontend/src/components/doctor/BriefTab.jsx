import { useEffect, useMemo, useState } from 'react'
import { Download, ExternalLink, FileText, Printer, RefreshCw } from 'lucide-react'
import { apiRequest } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import { ErrorState, LoadingSkeleton } from '../ui/States'
import { LabTrendChart } from './LabTrendChart'
import { AnatomyExplorer, matchOrganFacts } from './AnatomyExplorer'
import { TwentySecondBrief } from './TwentySecondBrief'
import { useClinicalFocus } from '../../context/ClinicalFocusContext'
import { AnatomyUnlockPrompt } from './AnatomyUnlockPrompt'
import { buildOrganHotspots, hasProcessedReport } from '../../lib/organHotspots'

function highlightClinicalText(text = '') {
  if (!text) return null
  const pattern =
    /(\b(?:type 2 diabetes(?: mellitus)?|essential hypertension|hba1c[^.]{0,24}|not written[^.]{0,40}|penicillin|nkda)\b)/gi
  const parts = String(text).split(pattern)
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="clinical-highlight">
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    )
  )
}

export function BriefTab({ patientId, onOpenDocument }) {
  const [brief, setBrief] = useState(null)
  const [dossier, setDossier] = useState(null)
  const [facts, setFacts] = useState([])
  const [documents, setDocuments] = useState([])
  const [patientSex, setPatientSex] = useState('')
  const [showDossier, setShowDossier] = useState(false)
  const [loading, setLoading] = useState(true)
  const [regenerating, setRegenerating] = useState(false)
  const [error, setError] = useState('')
  const [selectedOrgan, setSelectedOrgan] = useState(null)
  const toast = useToast()
  const focus = useClinicalFocus()
  const activeOrgan = selectedOrgan || focus.selectedOrgan

  const loadBrief = async () => {
    setLoading(true)
    setError('')
    try {
      const [res, dosRes, factsRes, docsRes, overviewRes] = await Promise.all([
        apiRequest(`/patients/${patientId}/brief`),
        apiRequest(`/patients/${patientId}/dossier`).catch(() => null),
        apiRequest(`/patients/${patientId}/facts`).catch(() => ({ items: [] })),
        apiRequest(`/patients/${patientId}/documents`).catch(() => ({ items: [] })),
        apiRequest(`/patients/${patientId}/overview`).catch(() => null),
      ])
      setBrief(res)
      if (dosRes) setDossier(dosRes)
      const nextFacts = factsRes?.items || []
      const nextDocs = docsRes?.items || []
      setFacts(nextFacts)
      setDocuments(nextDocs)
      setPatientSex(overviewRes?.patient?.sex || '')
      if (hasProcessedReport({ documents: nextDocs })) {
        try {
          const organs = await apiRequest(`/api/voice/organs/${patientId}`)
          focus.setOrganHotspots(organs.organ_hotspots || buildOrganHotspots(nextFacts))
        } catch {
          focus.setOrganHotspots(buildOrganHotspots(nextFacts))
        }
      } else {
        focus.setOrganHotspots([])
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadBrief()
  }, [patientId])

  const handleRegenerate = async () => {
    setRegenerating(true)
    try {
      const [res, dosRes] = await Promise.all([
        apiRequest(`/patients/${patientId}/brief/regenerate`, { method: 'POST' }),
        apiRequest(`/patients/${patientId}/dossier/regenerate`, { method: 'POST' }).catch(() => null),
      ])
      setBrief(res)
      if (dosRes) setDossier(dosRes)
      toast.success('5-Minute Brief & stored patient dossier regenerated.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setRegenerating(false)
    }
  }

  const handleDownloadDossier = () => {
    if (dossier?.signed_url) {
      window.open(dossier.signed_url, '_blank', 'noopener,noreferrer')
      return
    }
    if (!dossier?.detailed_text) return
    const blob = new Blob([dossier.detailed_text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'detailed_summary.txt'
    a.click()
    URL.revokeObjectURL(url)
  }

  const explorerFacts = useMemo(() => {
    if (facts.length) return facts
    return [
      ...(brief?.diagnoses || []),
      ...(brief?.latest_documented_medications || []),
      ...(brief?.allergies_and_uncertainties || []),
      ...(brief?.significant_labs || []),
    ]
  }, [facts, brief])

  const anatomyReady = hasProcessedReport({ documents })
  const derivedHotspots = anatomyReady
    ? focus.organHotspots?.length
      ? focus.organHotspots
      : buildOrganHotspots(explorerFacts)
    : []

  const organMatches = activeOrgan ? matchOrganFacts(activeOrgan, explorerFacts) : []
  const matchIds = new Set([
    ...organMatches.map((item) => item.id || item.fact_id).filter(Boolean),
    ...(focus.highlightFactIds || []),
  ])

  if (loading) return <LoadingSkeleton rows={5} />
  if (error) return <ErrorState message={error} onRetry={loadBrief} />
  if (!brief) return null

  return (
    <div className="space-y-5">
      <div className="no-print daylight-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-muted-slate px-2">
          Latest record date:{' '}
          <strong className="text-ink tabular-clinical">{brief.date_of_latest_record || 'Unknown'}</strong>{' '}
          <span className="rounded-[4px] bg-parchment-recessed px-2.5 py-0.5 text-[11px] font-medium text-cobalt hairline">
            {brief.cached ? 'Cached' : 'Freshly generated'}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex sm:flex-wrap">
          {dossier?.detailed_text && (
            <>
              <button
                type="button"
                onClick={() => setShowDossier((v) => !v)}
                className="btn-ios-soft w-full sm:w-auto px-3 sm:px-3.5 py-2 min-h-[40px] sm:min-h-[38px] text-xs"
              >
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span className="sm:hidden">{showDossier ? 'Hide Summary' : 'DB Summary'}</span>
                <span className="hidden sm:inline">
                  {showDossier ? 'Hide Stored Summary' : 'Stored DB Summary (.txt)'}
                </span>
              </button>
              <button
                type="button"
                onClick={handleDownloadDossier}
                className="btn-ios-secondary w-full sm:w-auto px-3 sm:px-3.5 py-2 min-h-[40px] sm:min-h-[38px] text-xs"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                Download .txt
              </button>
            </>
          )}
          <button
            type="button"
            disabled={regenerating}
            onClick={handleRegenerate}
            className="btn-ios-secondary w-full sm:w-auto px-3 sm:px-4 py-2 min-h-[40px] sm:min-h-[38px] text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${regenerating ? 'animate-spin' : ''}`} />
            {regenerating ? 'Regenerating…' : 'Regenerate'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="btn-ios-primary w-full sm:w-auto px-3 sm:px-4 py-2 min-h-[40px] sm:min-h-[38px] text-xs"
          >
            <Printer className="h-3.5 w-3.5 shrink-0" />
            <span className="sm:hidden">Print / PDF</span>
            <span className="hidden sm:inline">Print / Save PDF</span>
          </button>
        </div>
      </div>

      <TwentySecondBrief brief={brief} />

      {showDossier && dossier?.detailed_text && (
        <section className="no-print daylight-card p-5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-xl text-ink">
              Stored Detailed Summary in Supabase ({dossier.storage_path || 'detailed_summary.txt'})
            </h3>
            <span className="rounded-[4px] bg-parchment-recessed px-2.5 py-0.5 text-[11px] font-medium text-cobalt hairline">
              Used automatically by Ask Medistory AI
            </span>
          </div>
          <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-[5px] bg-parchment p-4 font-mono text-[11px] leading-relaxed text-ink hairline">
            {dossier.detailed_text}
          </pre>
        </section>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(18rem,22rem)_minmax(0,1fr)]">
        <div className="xl:sticky xl:top-4 self-start">
          {anatomyReady ? (
            <AnatomyExplorer
              facts={explorerFacts}
              selectedOrgan={activeOrgan}
              onSelectOrgan={setSelectedOrgan}
              hotspots={derivedHotspots}
              sex={patientSex}
            />
          ) : (
            <AnatomyUnlockPrompt />
          )}
        </div>

        <div className="space-y-5">
          <section className="print-card daylight-card p-6 space-y-2">
            <h3 className="font-display text-2xl text-ink">Clinical description</h3>
            <p className="mt-1.5 text-sm text-ink/90 leading-relaxed">{highlightClinicalText(brief.overview)}</p>
          </section>

          {activeOrgan && (
            <section className="daylight-card p-5 space-y-2">
              <h3 className="font-display text-xl text-ink">Organ filter</h3>
              {organMatches.length === 0 ? (
                <p className="text-sm text-muted-slate">
                  No matching facts for this organ in the current record. Other brief sections stay visible.
                </p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {organMatches.map((item, idx) => (
                    <li key={item.id || item.fact_id || idx} className="rounded-[5px] bg-parchment px-3 py-2 hairline">
                      <span className="font-semibold">{item.name}</span>
                      {item.value ? <span className="tabular-clinical"> {item.value}</span> : null}
                      {item.dosage ? <span className="tabular-clinical"> {item.dosage}</span> : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <BriefSection
              title="Diagnoses & Conditions"
              items={brief.diagnoses}
              render={(d) => `${d.name} (${d.source_label})`}
              onOpen={(d) => onOpenDocument(d.document_id, d.source_page)}
              matchIds={matchIds}
              selectedOrgan={activeOrgan}
            />
            <BriefSection
              title="Latest Documented Medications"
              items={brief.latest_documented_medications}
              render={(m) => `${m.name} ${m.dosage || ''} ${m.frequency || ''} — ${m.label}`}
              onOpen={(m) => onOpenDocument(m.document_id, m.source_page)}
              matchIds={matchIds}
              selectedOrgan={activeOrgan}
            />
            <BriefSection
              title="Allergies & Uncertainties"
              items={brief.allergies_and_uncertainties}
              render={(a) => `${a.name} (${a.verification_status}, ${a.source_label})`}
              onOpen={(a) => onOpenDocument(a.document_id, a.source_page)}
              matchIds={matchIds}
              selectedOrgan={activeOrgan}
            />
            <BriefSection
              title="Procedures"
              items={brief.procedures}
              render={(p) => `${p.name} (${p.source_label})`}
              onOpen={(p) => onOpenDocument(p.document_id, p.source_page)}
              matchIds={matchIds}
              selectedOrgan={activeOrgan}
            />
          </div>

          <LabTrendChart labs={brief.significant_labs || []} />

          <div className="grid gap-4 md:grid-cols-2">
            <section className="print-card daylight-card p-5 space-y-2.5">
              <h3 className="font-display text-xl text-alert-red">
                Record Conflicts ({brief.record_conflicts?.length || 0})
              </h3>
              {(brief.record_conflicts || []).length === 0 ? (
                <p className="text-xs text-muted-slate">None detected.</p>
              ) : (
                <ul className="space-y-2 text-xs text-ink">
                  {brief.record_conflicts.map((c) => (
                    <li key={c.id} className="rounded-[5px] bg-parchment border border-dashed border-review p-3">
                      {c.explanation} <span className="text-muted-slate">({c.status})</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="print-card daylight-card p-5 space-y-2.5">
              <h3 className="font-display text-xl text-ink">
                Not Found in Uploaded Records ({brief.missing_information?.length || 0})
              </h3>
              {(brief.missing_information || []).length === 0 ? (
                <p className="text-xs text-muted-slate">None flagged.</p>
              ) : (
                <ul className="space-y-2 text-xs text-ink">
                  {brief.missing_information.map((m) => (
                    <li key={m.id} className="rounded-[5px] bg-parchment p-3 hairline">
                      {m.description}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="print-card daylight-card p-5">
            <h3 className="font-display text-xl text-ink mb-3">Key Source Links</h3>
            <div className="flex flex-wrap gap-2">
              {(brief.key_source_links || []).map((src) => (
                <button
                  key={src.document_id}
                  type="button"
                  onClick={() => onOpenDocument(src.document_id, 1)}
                  className="btn-ios-secondary px-3.5 py-1.5 min-h-[34px] text-xs"
                >
                  {src.filename} {src.document_date ? `(${src.document_date})` : ''}
                  <ExternalLink className="h-3 w-3" />
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

function BriefSection({ title, items = [], render, onOpen, matchIds, selectedOrgan }) {
  return (
    <section className="print-card daylight-card p-5 space-y-2.5">
      <h3 className="font-display text-xl text-ink">{title}</h3>
      {items.length === 0 ? (
        <p className="text-xs text-muted-slate">Not documented in uploaded records.</p>
      ) : (
        <ul className="space-y-2 text-xs text-ink">
          {items.map((item, idx) => {
            const highlighted =
              matchIds.has(item.fact_id) ||
              matchIds.has(item.id) ||
              (selectedOrgan && matchOrganFacts(selectedOrgan, [item]).length)
            return (
              <li
                key={item.fact_id || idx}
                className={`flex items-start justify-between gap-2 rounded-[4px] px-2 py-1 ${
                  highlighted ? 'bg-highlight' : selectedOrgan || matchIds.size ? 'opacity-55' : ''
                }`}
              >
                <span>{render(item)}</span>
                {item.document_id && (
                  <button
                    type="button"
                    onClick={() => onOpen(item)}
                    className="no-print shrink-0 btn-ios-soft px-2.5 py-0.5 min-h-[26px]"
                  >
                    p.{item.source_page}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

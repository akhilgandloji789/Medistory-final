import { useEffect, useRef, useState } from 'react'
import {
  Download,
  ExternalLink,
  FileText,
  Pause,
  Play,
  Printer,
  RefreshCw,
  Square,
} from 'lucide-react'
import { apiRequest } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import { ErrorState, LoadingSkeleton } from '../ui/States'
import { LabTrendChart } from './LabTrendChart'
import { AnatomyExplorer } from './AnatomyExplorer'
import {
  BRIEF_CHAPTERS,
  BRIEF_DURATION_SECONDS,
  clampBriefTime,
  formatBriefTime,
  getBriefChapterIndex,
  getBriefProgressPercent,
} from '../../lib/briefPlayer'

export function BriefTab({
  patientId,
  onOpenDocument,
  patient = null,
  documents = null,
  processedCount = null,
  facts = null,
  discrepancies = null,
  onRequestUpload = null,
}) {
  const [brief, setBrief] = useState(null)
  const [dossier, setDossier] = useState(null)
  const [fallbackOverview, setFallbackOverview] = useState(null)
  const [fallbackDocuments, setFallbackDocuments] = useState(null)
  const [showDossier, setShowDossier] = useState(false)
  const [loading, setLoading] = useState(true)
  const [regenerating, setRegenerating] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  // Fixed 20-second guided brief player state: 'idle' | 'playing' | 'paused' | 'finished'
  const [playerState, setPlayerState] = useState('idle')
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const lastTickRef = useRef(0)

  const needsFallbackOverview = documents === null && processedCount === null

  const loadBrief = async () => {
    setLoading(true)
    setError('')
    try {
      const [res, dosRes, ovRes, docsRes] = await Promise.all([
        apiRequest(`/patients/${patientId}/brief`),
        apiRequest(`/patients/${patientId}/dossier`).catch(() => null),
        needsFallbackOverview
          ? apiRequest(`/patients/${patientId}/overview`).catch(() => null)
          : Promise.resolve(null),
        documents === null
          ? apiRequest(`/patients/${patientId}/documents`).catch(() => null)
          : Promise.resolve(null),
      ])
      setBrief(res)
      if (dosRes) setDossier(dosRes)
      if (ovRes) setFallbackOverview(ovRes)
      if (docsRes) setFallbackDocuments(docsRes.items || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadBrief()
    setPlayerState('idle')
    setElapsedSeconds(0)
  }, [patientId])

  useEffect(() => {
    if (playerState !== 'playing') return undefined
    lastTickRef.current = performance.now()
    const id = window.setInterval(() => {
      const now = performance.now()
      const delta = (now - lastTickRef.current) / 1000
      lastTickRef.current = now
      setElapsedSeconds((prev) => {
        const next = clampBriefTime(prev + delta)
        if (next >= BRIEF_DURATION_SECONDS) {
          setPlayerState('finished')
          return BRIEF_DURATION_SECONDS
        }
        return next
      })
    }, 100)
    return () => window.clearInterval(id)
  }, [playerState])

  const handlePlay = () => {
    if (elapsedSeconds >= BRIEF_DURATION_SECONDS) {
      setElapsedSeconds(0)
    }
    setPlayerState('playing')
  }

  const handlePause = () => {
    setPlayerState('paused')
  }

  const handleResume = () => {
    setPlayerState('playing')
  }

  const handleStop = () => {
    setPlayerState('idle')
    setElapsedSeconds(0)
  }

  const handleRegenerate = async () => {
    setRegenerating(true)
    try {
      const [res, dosRes] = await Promise.all([
        apiRequest(`/patients/${patientId}/brief/regenerate`, { method: 'POST' }),
        apiRequest(`/patients/${patientId}/dossier/regenerate`, { method: 'POST' }).catch(() => null),
      ])
      setBrief(res)
      if (dosRes) setDossier(dosRes)
      toast.success('20-second brief & stored patient dossier regenerated.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setRegenerating(false)
    }
  }

  const handleDownloadDossier = () => {
    // Prefer the stored detailed_summary.txt in Supabase Storage (signed URL from the backend).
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

  if (loading) return <LoadingSkeleton rows={5} />
  if (error) return <ErrorState message={error} onRetry={loadBrief} />
  if (!brief) return null

  const activeChapterIdx = getBriefChapterIndex(elapsedSeconds)
  const activeChapter = BRIEF_CHAPTERS[activeChapterIdx]
  const progressPct = getBriefProgressPercent(elapsedSeconds)

  const highlightOverview = playerState !== 'idle' && activeChapter.id === 'overview'
  const highlightMeds = playerState !== 'idle' && activeChapter.id === 'meds'
  const highlightConflicts = playerState !== 'idle' && activeChapter.id === 'conflicts'
  const highlightLabs = playerState !== 'idle' && activeChapter.id === 'labs'

  return (
    <div className="space-y-5">
      {/* Fixed 20-Second Clinical Brief Player */}
      <section
        aria-label="20-second clinical brief playback"
        data-testid="brief-player"
        className="no-print daylight-navy-card p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-[#F3E5A8]">
              Fixed 20-Second Brief
            </p>
            <h3 className="font-display text-lg font-bold text-[#F6F2DF]">
              {playerState === 'idle'
                ? 'Ready to guide your review in 20 seconds'
                : playerState === 'finished'
                  ? '20-second clinical brief completed'
                  : `Section ${activeChapterIdx + 1} of 4: ${activeChapter.label}`}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="brief-timer"
              className="font-mono text-sm font-bold tabular-nums text-[#F6F2DF] mr-2"
            >
              {formatBriefTime(elapsedSeconds)} / {BRIEF_DURATION_SECONDS.toFixed(1)}s
            </span>

            {playerState === 'idle' || playerState === 'finished' ? (
              <button
                type="button"
                data-cursor="Play"
                onClick={handlePlay}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#F6F2DF] px-4 py-2 min-h-[40px] text-xs font-bold text-[#1525A8] hover:bg-white transition-colors"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                {playerState === 'finished' ? 'Play Again' : 'Play'}
              </button>
            ) : playerState === 'playing' ? (
              <button
                type="button"
                data-cursor="Pause"
                onClick={handlePause}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#F6F2DF] px-4 py-2 min-h-[40px] text-xs font-bold text-[#1525A8] hover:bg-white transition-colors"
              >
                <Pause className="h-3.5 w-3.5 fill-current" />
                Pause
              </button>
            ) : (
              <button
                type="button"
                data-cursor="Resume"
                onClick={handleResume}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#F6F2DF] px-4 py-2 min-h-[40px] text-xs font-bold text-[#1525A8] hover:bg-white transition-colors"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Resume
              </button>
            )}

            <button
              type="button"
              data-cursor="Stop"
              disabled={playerState === 'idle' && elapsedSeconds === 0}
              onClick={handleStop}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#F6F2DF]/40 bg-transparent px-4 py-2 min-h-[40px] text-xs font-semibold text-[#F6F2DF] hover:bg-white/10 disabled:opacity-45 transition-colors"
            >
              <Square className="h-3 w-3 fill-current" />
              Stop
            </button>
          </div>
        </div>

        {/* Progress track */}
        <div className="space-y-2">
          <div className="h-2 w-full rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full w-full origin-left bg-[#F3E5A8] transition-transform duration-100 ease-linear motion-reduce:transition-none"
              style={{ transform: `scaleX(${Math.max(0, Math.min(1, progressPct / 100))})` }}
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            {BRIEF_CHAPTERS.map((chap, idx) => {
              const isCurrent = playerState !== 'idle' && idx === activeChapterIdx
              return (
                <button
                  key={chap.id}
                  type="button"
                  data-cursor="Play"
                  onClick={() => {
                    setElapsedSeconds(chap.start)
                    setPlayerState('playing')
                  }}
                  className={`text-left rounded-[10px] px-2.5 py-1.5 border transition-colors ${
                    isCurrent
                      ? 'border-[#F3E5A8] bg-white/15 text-[#F6F2DF] font-semibold'
                      : 'border-white/15 text-[#F6F2DF]/75 hover:text-[#F6F2DF]'
                  }`}
                >
                  <span className="font-mono tabular-nums mr-1">{chap.start}–{chap.end}s</span>
                  {chap.label}
                </button>
              )
            })}
          </div>
        </div>
      </section>

      {/* Utility actions bar */}
      <div className="no-print daylight-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-[#535775] px-1">
          Latest record date: <strong className="text-[#1525A8]">{brief.date_of_latest_record || 'Unknown'}</strong> ·{' '}
          <span className="font-semibold text-[#11163A]">
            {brief.cached ? 'Cached' : 'Freshly generated'}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex sm:flex-wrap">
          {dossier?.detailed_text && (
            <>
              <button
                type="button"
                data-cursor="View"
                onClick={() => setShowDossier((v) => !v)}
                className="btn-ios-soft w-full sm:w-auto px-3 sm:px-3.5 py-2 min-h-[40px] sm:min-h-[38px] text-xs"
              >
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span>{showDossier ? 'Hide Summary' : 'Stored Summary'}</span>
              </button>
              <button
                type="button"
                data-cursor="Download"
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
            {regenerating ? 'Regenerating...' : 'Regenerate'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="btn-ios-primary w-full sm:w-auto px-3 sm:px-4 py-2 min-h-[40px] sm:min-h-[38px] text-xs"
          >
            <Printer className="h-3.5 w-3.5 shrink-0" />
            Print / PDF
          </button>
        </div>
      </div>

      {showDossier && dossier?.detailed_text && (
        <section className="no-print daylight-card p-5 space-y-2.5">
          <h3 className="font-display text-sm font-bold text-[#1525A8]">
            Stored Detailed Summary ({dossier.storage_path || 'detailed_summary.txt'})
          </h3>
          <pre className="max-h-80 overflow-y-auto overscroll-contain whitespace-pre-wrap rounded-[14px] border border-[#DCD5B9] bg-[#F6F2DF] p-4 font-mono text-[11px] leading-relaxed text-[#11163A]">
            {dossier.detailed_text}
          </pre>
        </section>
      )}

      {/* Overview */}
      <section
        className={`print-card daylight-lavender-card p-6 space-y-2 transition-[box-shadow,border-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
          highlightOverview ? 'ring-2 ring-[#1525A8]' : ''
        }`}
      >
        <div className="max-w-3xl">
          <h3 className="font-display text-base font-bold text-[#1525A8]">
            Clinical Overview
          </h3>
          <p className="mt-1.5 text-sm text-[#11163A] leading-relaxed">{brief.overview}</p>
        </div>
      </section>

      {/* Personalized Anatomy Explorer — strictly gated on processed reports */}
      <div className="no-print">
        <AnatomyExplorer
          patient={patient || fallbackOverview?.patient || null}
          documents={documents ?? fallbackDocuments}
          processedCount={
            processedCount !== null
              ? processedCount
              : (fallbackOverview?.counts?.processed_documents ?? 0)
          }
          facts={
            Array.isArray(facts)
              ? facts
              : [
                  ...(fallbackOverview?.allergies || []),
                  ...(fallbackOverview?.medications || []),
                  ...(fallbackOverview?.diagnoses || []),
                  ...(fallbackOverview?.labs || []),
                  ...(fallbackOverview?.procedures || []),
                ]
          }
          discrepancies={
            Array.isArray(discrepancies)
              ? discrepancies
              : fallbackOverview?.open_discrepancies || brief.record_conflicts || []
          }
          onOpenDocument={onOpenDocument}
          onRequestUpload={onRequestUpload}
        />
      </div>

      <div className={`grid gap-4 md:grid-cols-2 rounded-[20px] transition-[box-shadow,border-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${highlightMeds ? 'ring-2 ring-[#1525A8] p-1' : ''}`}>
        <BriefSection
          title="Diagnoses & Conditions"
          items={brief.diagnoses}
          render={(d) => `${d.name} (${d.source_label})`}
          onOpen={(d) => onOpenDocument(d.document_id, d.source_page)}
        />
        <BriefSection
          title="Latest Documented Medications"
          items={brief.latest_documented_medications}
          render={(m) => `${m.name} ${m.dosage || ''} ${m.frequency || ''} — ${m.label}`}
          onOpen={(m) => onOpenDocument(m.document_id, m.source_page)}
        />
      </div>

      <div className={`grid gap-4 md:grid-cols-2 rounded-[20px] transition-[box-shadow,border-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${highlightConflicts ? 'ring-2 ring-[#B91C1C] p-1' : ''}`}>
        <BriefSection
          title="Allergies & Uncertainties"
          items={brief.allergies_and_uncertainties}
          render={(a) => `${a.name} (${a.verification_status} · ${a.source_label})`}
          onOpen={(a) => onOpenDocument(a.document_id, a.source_page)}
        />
        <BriefSection
          title="Procedures"
          items={brief.procedures}
          render={(p) => `${p.name} (${p.source_label})`}
          onOpen={(p) => onOpenDocument(p.document_id, p.source_page)}
        />
      </div>

      <div className={`space-y-4 rounded-[20px] transition-[box-shadow,border-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${highlightLabs ? 'ring-2 ring-[#1525A8] p-1' : ''}`}>
        <LabTrendChart labs={brief.significant_labs || []} />

        <div className="grid gap-4 md:grid-cols-2">
          <section className="print-card daylight-card p-5 space-y-2.5">
            <h3 className="font-display text-sm font-bold text-[#B91C1C]">
              Record Conflicts ({brief.record_conflicts?.length || 0})
            </h3>
            {(brief.record_conflicts || []).length === 0 ? (
              <p className="text-xs text-[#535775]">None detected.</p>
            ) : (
              <ul className="space-y-2 text-xs text-[#11163A]">
                {brief.record_conflicts.map((c) => (
                  <li key={c.id} className="rounded-[12px] bg-[#F6F2DF] border border-[#DCD5B9] p-3">
                    {c.explanation} <span className="text-[#535775]">({c.status})</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="print-card daylight-card p-5 space-y-2.5">
            <h3 className="font-display text-sm font-bold text-[#1525A8]">
              Not Found in Uploaded Records ({brief.missing_information?.length || 0})
            </h3>
            {(brief.missing_information || []).length === 0 ? (
              <p className="text-xs text-[#535775]">None flagged.</p>
            ) : (
              <ul className="space-y-2 text-xs text-[#11163A]">
                {brief.missing_information.map((m) => (
                  <li key={m.id} className="rounded-[12px] bg-[#F6F2DF] border border-[#DCD5B9] p-3">
                    {m.description}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <section className="print-card daylight-card p-5">
        <h3 className="font-display text-sm font-bold text-[#1525A8] mb-3">Key Source Links</h3>
        <div className="flex flex-wrap gap-2">
          {(brief.key_source_links || []).map((src) => (
            <button
              key={src.document_id}
              type="button"
              data-cursor="View"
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
  )
}

function BriefSection({ title, items = [], render, onOpen }) {
  return (
    <section className="print-card daylight-card p-5 space-y-2.5">
      <h3 className="font-display text-sm font-bold text-[#1525A8]">{title}</h3>
      {items.length === 0 ? (
        <p className="text-xs text-[#535775]">Not documented in uploaded records.</p>
      ) : (
        <ul className="space-y-2 text-xs text-[#11163A]">
          {items.map((item, idx) => (
            <li key={item.fact_id || idx} className="flex items-start justify-between gap-2">
              <span>{render(item)}</span>
              {item.document_id && (
                <button
                  type="button"
                  data-cursor="View"
                  onClick={() => onOpen(item)}
                  className="no-print shrink-0 btn-ios-soft px-2.5 py-0.5 min-h-[26px]"
                >
                  p.{item.source_page}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

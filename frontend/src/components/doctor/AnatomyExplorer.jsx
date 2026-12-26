import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  Bone,
  Brain,
  Camera,
  Dumbbell,
  ExternalLink,
  FileUp,
  HeartPulse,
  Layers,
  Upload,
  User,
} from 'lucide-react'
import { detectAnatomyGender } from '../../lib/anatomyGender'
import {
  classifyFactContext,
  classifyRegionContext,
  evaluateAnatomyReadiness,
} from '../../lib/anatomyGating'
import {
  ANATOMY_LAYERS,
  ANATOMY_SUBSTRUCTURES,
  matchFactsToRegionStrict,
} from '../../lib/anatomyModel3D'
import { SlidingToggle } from '../ui/SlidingToggle'
import { Anatomy3DCanvas } from './Anatomy3DCanvas'

const GENDER_LABELS = {
  female: 'Female',
  male: 'Male',
  neutral: 'Neutral',
}

// Calibrated clinical organ systems mapped strictly to real report records
const REGIONS = [
  {
    id: 'heart',
    label: 'Heart & Vessels',
    short: 'Heart',
    keywords: [
      'card',
      'heart',
      'coronary',
      'angio',
      'hypertens',
      'bp',
      'blood pressure',
      'lisinopril',
      'atorva',
      'statin',
      'cad',
      'cholesterol',
      'lipid',
    ],
    summary: 'Cardiac rhythm, vascular perfusion, blood pressure & lipid history.',
  },
  {
    id: 'neuro',
    label: 'Brain & Nerves',
    short: 'Nerves',
    keywords: [
      'brain',
      'neuro',
      'migraine',
      'headache',
      'nerve',
      'stroke',
      'seizure',
      'penicillin',
      'allergy',
      'amoxicillin',
      'sulfa',
      'retinal',
      'ophthalm',
    ],
    summary: 'Central & peripheral nervous pathways, allergies & neuro-sensory findings.',
  },
  {
    id: 'endocrine',
    label: 'Thyroid & Endocrine',
    short: 'Endocrine',
    keywords: ['thyroid', 'tsh', 'levothyroxine', 'endocrine', 'hormone'],
    summary: 'Thyroid regulation and endocrine hormone panels.',
  },
  {
    id: 'metabolic',
    label: 'Metabolic & Pancreas',
    short: 'Metabolic',
    keywords: ['diabet', 'hba1c', 'a1c', 'glucose', 'metformin', 'insulin', 'liver', 'hepatic'],
    summary: 'Glycemic control, HbA1c progression & metabolic medication dosing.',
  },
  {
    id: 'renal',
    label: 'Kidneys & Renal',
    short: 'Renal',
    keywords: ['kidney', 'renal', 'creatinine', 'egfr', 'urea', 'urine'],
    summary: 'Renal clearance monitoring and medication safety correlation.',
  },
  {
    id: 'skeletal',
    label: 'Skeleton & Bone',
    short: 'Skeleton',
    keywords: ['bone', 'vitamin d', 'dexa', 'osteo', 'joint', 'fracture', 'calcium', 'spine'],
    summary: 'Axial & appendicular skeleton highlights and bone density markers.',
  },
]

const LAYER_ICONS = {
  all: Layers,
  muscles: Dumbbell,
  nerves: Brain,
  skeleton: Bone,
  organs: HeartPulse,
}

const CONTEXT_RING_STYLE = {
  documented: {
    label: 'Documented condition',
    shortBadge: 'Documented',
    badgeClass: 'text-[#B91C1C]',
    dotClass: 'bg-[#B91C1C]',
  },
  medication: {
    label: 'Medication-indicated',
    shortBadge: 'Med-indicated',
    badgeClass: 'text-[#B45309]',
    dotClass: 'bg-[#D97706]',
  },
  lab: {
    label: 'Lab finding',
    shortBadge: 'Lab',
    badgeClass: 'text-[#1525A8]',
    dotClass: 'bg-[#1525A8]',
  },
  none: {
    label: 'No mapped findings',
    shortBadge: 'Unmapped',
    badgeClass: 'text-[#535775]',
    dotClass: 'bg-[#DCD5B9]',
  },
}

export function AnatomyExplorer({
  patient = null,
  facts = [],
  discrepancies = [],
  documents = null,
  processedCount = null,
  onOpenDocument = null,
  onRequestUpload = null,
  onRequestCamera = null,
  headerExtra = null,
}) {
  const readiness = useMemo(
    () => evaluateAnatomyReadiness({ documents, processedCount, facts }),
    [documents, processedCount, facts]
  )

  const autoGender = useMemo(() => detectAnatomyGender(patient), [patient])
  const [overrideGender, setOverrideGender] = useState('auto')
  const [layer, setLayer] = useState('all')
  const [selectedRegionId, setSelectedRegionId] = useState('heart')
  const [activeSubstructure, setActiveSubstructure] = useState(null)

  // STRICT REAL-PATIENT DATA ONLY: ignore any facts if no processed reports exist
  const verifiedFactsPool = useMemo(
    () => (readiness.ready && Array.isArray(facts) ? facts : []),
    [readiness.ready, facts]
  )

  const regionContexts = useMemo(() => {
    const map = {}
    for (const r of REGIONS) {
      map[r.id] = classifyRegionContext(matchFactsToRegionStrict(verifiedFactsPool, r.keywords))
    }
    return map
  }, [verifiedFactsPool])

  useEffect(() => {
    if (!readiness.ready) return
    if ((regionContexts[selectedRegionId]?.total || 0) === 0) {
      const firstPopulated = REGIONS.find((r) => (regionContexts[r.id]?.total || 0) > 0)
      if (firstPopulated && firstPopulated.id !== selectedRegionId) {
        setSelectedRegionId(firstPopulated.id)
      }
    }
  }, [readiness.ready, regionContexts, patient?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const activeGender = overrideGender === 'auto' ? autoGender.gender : overrideGender
  const genderLabel = GENDER_LABELS[activeGender] || 'Neutral'
  const activeRegion = REGIONS.find((r) => r.id === selectedRegionId) || REGIONS[0]
  const activeContext = regionContexts[activeRegion.id] || classifyRegionContext([])
  const activeLayerMeta = ANATOMY_LAYERS.find((l) => l.id === layer) || ANATOMY_LAYERS[0]

  const matchedFacts = useMemo(
    () => matchFactsToRegionStrict(verifiedFactsPool, activeRegion.keywords),
    [verifiedFactsPool, activeRegion]
  )

  const matchedDiscrepancies = useMemo(() => {
    if (!readiness.ready || !Array.isArray(discrepancies)) return []
    return discrepancies.filter((d) => {
      const hay = `${d.explanation || ''} ${d.type || ''}`.toLowerCase()
      return activeRegion.keywords.some((kw) => hay.includes(kw))
    })
  }, [readiness.ready, discrepancies, activeRegion])

  const visibleSubstructures = useMemo(() => {
    if (layer === 'all') return ANATOMY_SUBSTRUCTURES.slice(0, 6)
    return ANATOMY_SUBSTRUCTURES.filter((s) => s.layer === layer)
  }, [layer])

  const sourceLabel =
    overrideGender !== 'auto'
      ? `Manual: ${genderLabel}`
      : autoGender.source === 'record'
        ? `From report sex: ${genderLabel}`
        : autoGender.source === 'inferred'
          ? `Inferred from name: ${genderLabel}`
          : 'Neutral fallback'

  const statusSubtitle = readiness.ready
    ? `Interactive 3D Clinical Atlas · ${readiness.processedCount} processed report${readiness.processedCount === 1 ? '' : 's'}`
    : readiness.pendingCount > 0
      ? `Interactive 3D Clinical Atlas · ${readiness.pendingCount} report${readiness.pendingCount === 1 ? '' : 's'} processing`
      : 'Interactive 3D Clinical Atlas · No uploaded reports yet'

  const layerOptions = useMemo(
    () =>
      ANATOMY_LAYERS.map((l) => ({
        id: l.id,
        label: l.short,
        icon: LAYER_ICONS[l.id],
        cursorLabel: 'Layer',
      })),
    []
  )

  return (
    <section
      aria-label="Personalized 3D Human Anatomy Explorer"
      data-testid="anatomy-explorer"
      data-anatomy-ready={readiness.ready ? 'true' : 'false'}
      data-anatomy-gender={activeGender}
      data-anatomy-layer={layer}
      className="daylight-card overflow-hidden min-w-0 max-w-full"
    >
      {/* Editorial Header */}
      <div className="border-b border-[#DCD5B9] bg-[#EFEAD5]/75 px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 sm:gap-4 min-w-0">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#535775]">
            {statusSubtitle}
          </p>
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#1525A8] leading-snug">
            Human Anatomy Explorer
          </h2>
          <p className="text-xs text-[#535775] mt-0.5 truncate">
            {patient?.full_name ? `${patient.full_name} · ` : ''}
            <span data-testid="anatomy-gender-source" className="font-semibold text-[#11163A]">
              {sourceLabel}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {headerExtra}
          <SlidingToggle
            variant="paper"
            size="sm"
            role="group"
            ariaLabel="Anatomy figure selection"
            value={overrideGender}
            onChange={setOverrideGender}
            options={[
              { id: 'auto', label: 'Auto', cursorLabel: 'Auto' },
              { id: 'female', label: 'Female', cursorLabel: 'Female' },
              { id: 'male', label: 'Male', cursorLabel: 'Male' },
              { id: 'neutral', label: 'Neutral', cursorLabel: 'Neutral' },
            ]}
          />
        </div>
      </div>

      {/* Dedicated Layer Isolation Toolbar: All | Muscles | Nerves | Skeleton & Bones | Organs */}
      <div className="border-b border-[#E8E3CC] bg-[#FAF6E6]/90 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 min-w-0">
        <SlidingToggle
          variant="cream"
          size="xs"
          role="tablist"
          ariaLabel="Anatomy layer filters"
          value={layer}
          onChange={(next) => {
            setLayer(next)
            setActiveSubstructure(null)
          }}
          options={layerOptions}
        />
        <p className="text-[11px] text-[#535775] hidden md:block">
          {activeLayerMeta.description}
        </p>
      </div>

      {/* Main Split Stage */}
      <div className="grid lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#DCD5B9] min-w-0">
        {/* Left: Full 360° Interactive Three.js 3D Anatomy Viewport */}
        <div className="lg:col-span-6 p-4 sm:p-6 bg-[#F6F2DF]/75 flex flex-col justify-between gap-4 min-w-0">
          <Anatomy3DCanvas
            gender={activeGender}
            activeLayer={layer}
            regionContexts={regionContexts}
            selectedRegionId={selectedRegionId}
            onSelectRegion={(regionId, sub) => {
              setSelectedRegionId(regionId)
              if (sub) setActiveSubstructure(sub)
            }}
            onHoverSubstructure={(sub) => {
              if (sub) setActiveSubstructure(sub)
            }}
          />

          {/* Compact Color-Coded Real-Data Legend */}
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] font-medium text-[#535775]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full border-2 border-[#B91C1C]" aria-hidden="true" />
              Documented condition
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full border-2 border-dashed border-[#D97706]" aria-hidden="true" />
              Medication-indicated
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full border-2 border-[#1525A8]" aria-hidden="true" />
              Lab finding
            </span>
          </div>

          {/* Live ECG Reference Strip */}
          <div className="rounded-xl border border-[#DCD5B9] bg-[#FFFDF5] p-3 shadow-[0_4px_14px_rgba(17,22,58,0.04)]">
            <div className="flex items-center justify-between text-[11px] mb-1.5">
              <span className="font-bold uppercase tracking-wider text-[#1525A8] flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-[#B91C1C]" />
                {readiness.ready ? 'Live ECG · Lead II' : 'Cardiac Reference · Lead II'}
              </span>
              <span className="font-mono tabular-nums text-[#535775]">
                Sinus · 72 BPM · 0.83s
              </span>
            </div>
            <div
              className="rounded-lg border border-[#E8E3CC] bg-[#F6F2DF] overflow-hidden"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(185,28,28,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(185,28,28,0.08) 1px, transparent 1px)',
                backgroundSize: '16px 16px',
              }}
            >
              <svg viewBox="0 0 480 64" className="w-full h-12 block" aria-hidden="true">
                <path
                  d="M0 38 L34 38 Q42 29 50 38 L66 38 L74 44 L82 10 L90 54 L98 38 L112 38 Q124 24 136 38 L194 38 Q202 29 210 38 L226 38 L234 44 L242 10 L250 54 L258 38 L272 38 Q284 24 296 38 L354 38 Q362 29 370 38 L386 38 L394 44 L402 10 L410 54 L418 38 L432 38 Q444 24 456 38 L480 38"
                  fill="none"
                  stroke="#B91C1C"
                  strokeOpacity="0.22"
                  strokeWidth="1.6"
                />
                <path
                  className="anatomy-ecg-trace"
                  d="M0 38 L34 38 Q42 29 50 38 L66 38 L74 44 L82 10 L90 54 L98 38 L112 38 Q124 24 136 38 L194 38 Q202 29 210 38 L226 38 L234 44 L242 10 L250 54 L258 38 L272 38 Q284 24 296 38 L354 38 Q362 29 370 38 L386 38 L394 44 L402 10 L410 54 L418 38 L432 38 Q444 24 456 38 L480 38"
                  fill="none"
                  stroke="#1525A8"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </div>
        </div>

        {/* Right: Substructures + Body Systems + STRICT real report findings */}
        <div className="lg:col-span-6 p-4 sm:p-6 space-y-5 bg-[#FFFDF5] min-w-0">
          {!readiness.ready && (
            <div
              data-testid="anatomy-upload-prompt"
              className="rounded-2xl border border-[#DCD5B9] bg-[#EFEAD5]/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#D4CCB0] bg-[#FFFDF5] text-[#1525A8]">
                  <FileUp className="h-4 w-4" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-bold text-[#1525A8]">
                    {readiness.pendingCount > 0
                      ? `${readiness.pendingCount} report${readiness.pendingCount === 1 ? '' : 's'} processing`
                      : 'No uploaded reports yet'}
                  </p>
                  <p className="text-[11px] text-[#535775] leading-snug">
                    {readiness.pendingCount > 0
                      ? 'Findings will highlight onto the organs strictly from this patient’s reports once processed.'
                      : 'Upload a medical PDF or capture a prescription to map real findings onto the organs. Zero placeholder alerts are shown.'}
                  </p>
                </div>
              </div>

              {(onRequestUpload || onRequestCamera) && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {onRequestUpload && (
                    <button
                      type="button"
                      onClick={onRequestUpload}
                      data-cursor="Upload"
                      className="btn-ios-primary px-3.5 py-2 min-h-[38px] text-xs"
                    >
                      <Upload className="h-3.5 w-3.5 shrink-0" />
                      Upload Report
                    </button>
                  )}
                  {onRequestCamera && (
                    <button
                      type="button"
                      onClick={onRequestCamera}
                      data-cursor="Camera"
                      className="btn-ios-soft px-3.5 py-2 min-h-[38px] text-xs"
                    >
                      <Camera className="h-3.5 w-3.5 shrink-0" />
                      Camera Capture
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Fine-grained Interactive Substructure Chips for Active Layer */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#535775]">
                {activeLayerMeta.label} Substructures
              </p>
              <span className="text-[10px] font-mono text-[#535775]">
                Hover or tap to inspect
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {visibleSubstructures.map((sub) => {
                const active = activeSubstructure?.id === sub.id
                return (
                  <button
                    key={sub.id}
                    type="button"
                    data-cursor="Inspect"
                    onClick={() => {
                      setActiveSubstructure(sub)
                      setSelectedRegionId(sub.regionId)
                    }}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-[background-color,border-color,color] duration-150 ${
                      active
                        ? 'border-[#1525A8] bg-[#1525A8] text-[#F6F2DF]'
                        : 'border-[#DCD5B9] bg-[#F6F2DF]/65 text-[#11163A] hover:border-[#1525A8]/60 hover:bg-[#EFEAD5]'
                    }`}
                  >
                    {sub.label}
                  </button>
                )
              })}
            </div>
            {activeSubstructure && (
              <div className="mt-2.5 rounded-xl border border-[#DCD5B9] bg-[#FAF6E6]/80 px-3.5 py-2.5">
                <p className="text-xs font-bold text-[#1525A8]">{activeSubstructure.label}</p>
                <p className="text-[11px] text-[#535775] leading-snug mt-0.5">
                  {activeSubstructure.detail}
                </p>
              </div>
            )}
          </div>

          {/* 6 Clinical Body Systems */}
          <div className="border-t border-[#E8E3CC] pt-4">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#535775] mb-2.5">
              Select Body System (Real Report Mapping)
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {REGIONS.map((region) => {
                const isSelected = region.id === selectedRegionId
                const ctx = regionContexts[region.id] || { status: 'none', total: 0 }
                const style = CONTEXT_RING_STYLE[ctx.status]
                return (
                  <button
                    key={region.id}
                    type="button"
                    data-cursor="View"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedRegionId(region.id)}
                    className={`rounded-xl border px-3 py-2.5 min-h-[48px] text-left transition-[background-color,border-color,color,box-shadow,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                      isSelected
                        ? 'border-[#1525A8] bg-[#1525A8] text-[#F6F2DF] shadow-[0_8px_20px_rgba(21,37,168,0.2)]'
                        : 'border-[#DCD5B9] bg-[#F6F2DF]/60 text-[#11163A] hover:border-[#1525A8]/70 hover:bg-[#EFEAD5]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold truncate">{region.short}</span>
                      <span
                        className={`font-mono text-[11px] tabular-nums font-bold ${
                          isSelected ? 'text-[#F3E5A8]' : style.badgeClass
                        }`}
                      >
                        {ctx.total}
                      </span>
                    </div>
                    <p
                      className={`text-[10px] font-medium mt-0.5 truncate ${
                        isSelected ? 'text-[#F6F2DF]/80' : 'text-[#535775]'
                      }`}
                    >
                      {ctx.status === 'none' ? 'No records' : style.shortBadge}
                    </p>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="border-t border-[#E8E3CC] pt-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#1525A8]">
                  {activeRegion.label}
                </h3>
                <p className="text-xs text-[#535775] mt-0.5">{activeRegion.summary}</p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#535775] shrink-0">
                <User className="h-3.5 w-3.5" />
                {genderLabel}
              </span>
            </div>

            {activeContext.total > 0 && (
              <p className="text-[11px] font-semibold text-[#535775] tabular-nums">
                {activeContext.conditionCount} documented condition{activeContext.conditionCount === 1 ? '' : 's'} ·{' '}
                {activeContext.medicationCount} medication-indicated ·{' '}
                {activeContext.labCount} lab finding{activeContext.labCount === 1 ? '' : 's'}
              </p>
            )}

            {matchedDiscrepancies.length > 0 && (
              <div className="rounded-xl border border-[#B91C1C]/35 bg-[#B91C1C]/5 p-3.5 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#B91C1C]">
                  Linked Record Conflicts ({matchedDiscrepancies.length})
                </p>
                {matchedDiscrepancies.map((d) => (
                  <p key={d.id} className="text-xs text-[#11163A] leading-relaxed">
                    {d.explanation}
                  </p>
                ))}
              </div>
            )}

            {matchedFacts.length === 0 ? (
              <div className="rounded-xl border border-[#DCD5B9] bg-[#F6F2DF]/60 p-4 text-xs text-[#535775]">
                {readiness.ready ? (
                  <>
                    No extracted records mapped specifically to <strong>{activeRegion.label}</strong> from this patient’s uploaded reports.
                  </>
                ) : (
                  <>
                    No uploaded reports yet for <strong>{patient?.full_name || 'this patient'}</strong>. Findings will appear here only after a real report is uploaded and processed.
                  </>
                )}
              </div>
            ) : (
              <ul className="space-y-2 max-h-[300px] overflow-y-auto overscroll-contain pr-1">
                {matchedFacts.map((fact) => {
                  const kind = classifyFactContext(fact)
                  const kindMeta = CONTEXT_RING_STYLE[kind]
                  return (
                    <li
                      key={fact.id}
                      className="rounded-xl border border-[#DCD5B9] bg-[#F6F2DF]/55 p-3.5 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#11163A]">
                            {fact.name}
                            {fact.value ? `: ${fact.value} ${fact.unit || ''}` : ''}
                            {fact.dosage ? ` · ${fact.dosage}` : ''}
                          </span>
                          <span className={`text-[10px] font-bold uppercase tracking-wider ${kindMeta.badgeClass}`}>
                            {kindMeta.shortBadge}
                          </span>
                        </div>
                        <p className="text-xs text-[#535775]">
                          {fact.event_date || 'Date unknown'}
                          {fact.frequency ? ` · ${fact.frequency}` : ''}
                          {fact.verification_status ? ` · ${fact.verification_status}` : ''}
                        </p>
                        {fact.source_text && (
                          <p className="text-[11px] text-[#535775]/90 italic leading-snug pt-0.5">
                            “{fact.source_text}”
                          </p>
                        )}
                      </div>
                      {onOpenDocument && fact.document_id && (
                        <button
                          type="button"
                          data-cursor="View"
                          onClick={() => onOpenDocument(fact.document_id, fact.source_page || 1)}
                          className="btn-ios-soft shrink-0 px-3 min-h-[34px] text-[11px]"
                        >
                          p.{fact.source_page || 1}
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

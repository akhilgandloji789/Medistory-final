import { useMemo, useRef, useState } from 'react'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import { LivingAnatomy } from '../ui/LivingAnatomy'
import { useClinicalFocus } from '../../context/ClinicalFocusContext'

export const ANATOMY_ORGANS = [
  {
    id: 'thyroid',
    label: 'Thyroid',
    x: 50,
    y: 16.8,
    keywords: ['thyroid', 'tsh', 't3', 't4', 'hashimoto', 'goitre', 'goiter', 'levothyroxine', 'thyronorm', 'hypothyroid'],
  },
  {
    id: 'heart',
    label: 'Heart',
    x: 53.7,
    y: 26.8,
    keywords: [
      'heart',
      'cardiac',
      'coronary',
      'hypertension',
      'blood pressure',
      'bp ',
      'troponin',
      'ecg',
      'cad',
      'cholesterol',
      'lipid',
      'atorvastatin',
      'amlodipine',
      'telmisartan',
      'losartan',
      'atenolol',
    ],
  },
  {
    id: 'lungs',
    label: 'Lungs',
    x: 46.2,
    y: 28.4,
    keywords: ['lung', 'asthma', 'respiratory', 'salbutamol', 'budesonide', 'montelukast', 'wheeze', 'copd'],
  },
  {
    id: 'pancreas',
    label: 'Pancreas',
    x: 50,
    y: 39.5,
    keywords: [
      'pancrea',
      'diabetes',
      'hba1c',
      'glucose',
      'insulin',
      'metformin',
      'glimepiride',
      'sitagliptin',
      'amylase',
      'lipase',
      'glucophage',
      'glycomet',
    ],
  },
  {
    id: 'kidneys',
    label: 'Kidneys',
    x: 50,
    y: 45.5,
    keywords: ['kidney', 'renal', 'creatinine', 'egfr', 'urea', 'nephro', 'dialysis'],
  },
]

function factText(fact) {
  return [
    fact?.name,
    fact?.value,
    fact?.dosage,
    fact?.frequency,
    fact?.category,
    fact?.note,
    fact?.source_label,
    fact?.label,
    fact?.normalized_name,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

export function matchOrganFacts(organId, facts = []) {
  const organ = ANATOMY_ORGANS.find((item) => item.id === organId)
  if (!organ) return []
  return facts.filter((fact) => {
    const text = ` ${factText(fact)} `
    return organ.keywords.some((keyword) => text.includes(keyword))
  })
}

function ringClass(tier, active) {
  if (tier === 'conflict') return 'organ-ring-conflict'
  if (tier === 'documented') return 'organ-ring-documented'
  if (tier === 'indicated') return 'organ-ring-indicated'
  return active ? 'border-cobalt bg-cobalt/15' : 'border-cobalt/70 bg-parchment/40'
}

export function AnatomyExplorer({
  facts = [],
  selectedOrgan = null,
  onSelectOrgan,
  title = 'Anatomy explorer',
  hotspots = null,
  sex = '',
}) {
  const stageRef = useRef(null)
  const [zoom, setZoom] = useState(1)
  const [tilt, setTilt] = useState({ x: 0, y: 0 })
  const focus = useClinicalFocus()
  const reduceMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const resolvedOrgan = selectedOrgan ?? focus.selectedOrgan
  const hotspotRows = hotspots || focus.organHotspots || []
  const hotspotByOrgan = useMemo(() => {
    const map = {}
    hotspotRows.forEach((row) => {
      map[row.organ] = row
    })
    return map
  }, [hotspotRows])

  const matched = useMemo(
    () => (resolvedOrgan ? matchOrganFacts(resolvedOrgan, facts) : []),
    [facts, resolvedOrgan]
  )

  const handleMove = (event) => {
    if (reduceMotion || !stageRef.current) return
    const rect = stageRef.current.getBoundingClientRect()
    const px = (event.clientX - rect.left) / rect.width - 0.5
    const py = (event.clientY - rect.top) / rect.height - 0.5
    setTilt({ x: py * -8, y: px * 10 })
  }

  const selectOrgan = (organId) => {
    const next = resolvedOrgan === organId ? null : organId
    onSelectOrgan?.(next)
    focus.setSelectedOrgan(next)
    if (next) {
      const ids = matchOrganFacts(next, facts).map((item) => item.id || item.fact_id).filter(Boolean)
      focus.focusFacts(ids, next)
    } else {
      focus.focusFacts([], null)
    }
  }

  const resetView = () => {
    setZoom(1)
    setTilt({ x: 0, y: 0 })
    onSelectOrgan?.(null)
    focus.setSelectedOrgan(null)
    focus.focusFacts([], null)
  }

  return (
    <section className="overflow-hidden rounded-[6px] bg-parchment-elevated text-ink hairline" data-testid="anatomy-explorer">
      <div className="flex items-start justify-between gap-3 px-4 pt-4">
        <div>
          <h2 className="font-display text-2xl leading-none">{title}</h2>
          <p className="mt-1 text-xs text-muted-slate">
            Personalized from this patient’s extracted report
            {sex ? ` · ${sex}` : ''}. Solid cobalt = documented condition. Dashed amber = medication-indicated context.
            Pulsing crimson = duplicate-salt conflict.
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => setZoom((z) => Math.max(0.85, Number((z - 0.1).toFixed(2))))}
            className="inline-flex h-11 w-11 items-center justify-center rounded-[4px] bg-parchment text-cobalt hairline"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => setZoom((z) => Math.min(1.45, Number((z + 0.1).toFixed(2))))}
            className="inline-flex h-11 w-11 items-center justify-center rounded-[4px] bg-parchment text-cobalt hairline"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Reset anatomy view"
            onClick={resetView}
            className="inline-flex h-11 w-11 items-center justify-center rounded-[4px] bg-parchment text-cobalt hairline"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        className="relative mx-auto mt-2 h-[28rem] w-full max-w-md bg-parchment"
        style={{ perspective: '900px' }}
        onMouseMove={handleMove}
        onMouseLeave={() => setTilt({ x: 0, y: 0 })}
      >
        <div
          className="absolute inset-0 origin-center"
          style={{
            transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg) scale(${zoom})`,
            transformStyle: 'preserve-3d',
            transition: reduceMotion ? 'none' : 'transform 180ms cubic-bezier(0.23, 1, 0.32, 1)',
          }}
        >
          <LivingAnatomy className="h-full w-full" showEcg sex={sex} />
          {ANATOMY_ORGANS.map((organ) => {
            const active = resolvedOrgan === organ.id
            const tier = hotspotByOrgan[organ.id]?.tier || 'none'
            return (
              <button
                key={organ.id}
                type="button"
                aria-pressed={active}
                aria-label={`${organ.label} hotspot`}
                data-organ={organ.id}
                data-tier={tier}
                onClick={() => selectOrgan(organ.id)}
                className="absolute z-30 -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${organ.x}%`, top: `${organ.y}%` }}
              >
                <span className={`block rounded-full border-2 ${active ? 'h-8 w-8' : 'h-5 w-5'} ${ringClass(tier, active)}`} />
                {active && (
                  <>
                    <span className="pointer-events-none absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full border border-cobalt/70" />
                    <span className="pointer-events-none absolute left-1/2 top-1/2 h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-full border border-cobalt/35" />
                  </>
                )}
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 px-4 pb-4">
        {ANATOMY_ORGANS.map((organ) => {
          const active = resolvedOrgan === organ.id
          const tier = hotspotByOrgan[organ.id]?.tier || 'none'
          return (
            <button
              key={organ.id}
              type="button"
              aria-pressed={active}
              onClick={() => selectOrgan(organ.id)}
              className={`min-h-[44px] rounded-[4px] px-3 py-2 text-xs font-semibold ${
                active ? 'bg-cobalt text-parchment' : 'bg-parchment text-ink hairline'
              }`}
            >
              {organ.label}
              {tier !== 'none' ? ` · ${tier}` : ''}
            </button>
          )
        })}
      </div>

      <div className="border-t border-[rgba(13,22,94,0.16)] px-4 py-3 text-xs text-muted-slate">
        {resolvedOrgan ? (
          matched.length ? (
            <p>
              {matched.length} matching fact{matched.length === 1 ? '' : 's'} for{' '}
              {ANATOMY_ORGANS.find((o) => o.id === resolvedOrgan)?.label}.
            </p>
          ) : (
            <p>No documented facts matched this organ in the uploaded record. The brief remains complete below.</p>
          )
        ) : (
          <p>Select Thyroid, Heart, Lungs, Pancreas, or Kidneys to highlight matching documented facts.</p>
        )}
      </div>
    </section>
  )
}

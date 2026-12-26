import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  Filter,
  FlaskConical,
  HelpCircle,
  Hospital,
  Pause,
  Pill,
  Play,
  Stethoscope,
  X,
  XCircle,
} from 'lucide-react'
import { apiRequest } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import { EmptyState, ErrorState, LoadingSkeleton } from '../ui/States'
import { CheckmarkDraw } from '../ui/CheckmarkDraw'

const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'diagnosis', label: 'Diagnoses' },
  { id: 'medication', label: 'Medications' },
  { id: 'allergy', label: 'Allergies' },
  { id: 'lab', label: 'Labs' },
  { id: 'procedure', label: 'Procedures' },
  { id: 'hospital_visit', label: 'Hospital visits' },
]

const CATEGORY_META = {
  diagnosis: { label: 'Diagnosis', Icon: Stethoscope },
  medication: { label: 'Medication', Icon: Pill },
  allergy: { label: 'Allergy', Icon: AlertCircle },
  lab: { label: 'Lab Result', Icon: FlaskConical },
  procedure: { label: 'Procedure', Icon: Activity },
  hospital_visit: { label: 'Hospital Visit', Icon: Hospital },
}

function formatDisplayDate(dateStr, precision) {
  if (!dateStr) return 'Date unknown'
  const parts = String(dateStr).split('-')
  if (parts.length !== 3) return dateStr
  const [y, m, d] = parts
  if (precision === 'year') return y
  if (precision === 'month') return `${m}/${y}`
  return `${d}/${m}/${y}`
}

function formatMilestoneTitle(group) {
  const visitItem = group.items.find((i) => i.entry_type === 'visit')
  if (group.documentFilename) {
    const clean = group.documentFilename
      .replace(/\.pdf$/i, '')
      .replace(/^\d+[_-]+/, '')
      .replace(/[_-]+/g, ' ')
      .trim()
    if (clean) return clean
  }
  if (visitItem?.name) return visitItem.name
  return group.items[0]?.name || 'Clinical Report'
}

function formatFactSummary(item) {
  const extras = []
  if (item.value) extras.push(`${item.value}${item.unit ? ` ${item.unit}` : ''}`)
  if (item.dosage) extras.push(item.dosage)
  if (item.frequency) extras.push(item.frequency)
  if (extras.length === 0) return item.name
  return `${item.name} — ${extras.join(' · ')}`
}

function getMilestoneStatus(items) {
  const facts = items.filter((i) => i.entry_type === 'fact')
  if (facts.length === 0) {
    return { label: 'Visit recorded', icon: 'check' }
  }
  const verifiedCount = facts.filter((f) => f.verification_status === 'verified').length
  const uncertainCount = facts.filter((f) => f.verification_status === 'uncertain').length
  if (verifiedCount === facts.length) {
    return { label: `Verified (${verifiedCount}/${facts.length})`, icon: 'check' }
  }
  if (uncertainCount > 0) {
    return { label: `${uncertainCount} needs review`, icon: 'help' }
  }
  if (verifiedCount > 0) {
    return { label: `${verifiedCount}/${facts.length} verified`, icon: 'check' }
  }
  return { label: `${facts.length} record${facts.length === 1 ? '' : 's'} extracted`, icon: 'check' }
}

function buildReportMilestones(items, sortOrder) {
  const map = new Map()
  for (const item of items) {
    const key = `${item.event_date || 'unknown'}::${item.document_id || item.id}`
    if (!map.has(key)) {
      map.set(key, {
        key,
        eventDate: item.event_date,
        datePrecision: item.date_precision,
        documentId: item.document_id,
        documentFilename: item.document_filename,
        hospitalName: item.hospital_name,
        primaryPage: item.source_page || 1,
        items: [],
      })
    }
    const group = map.get(key)
    group.items.push(item)
    if (!group.hospitalName && item.hospital_name) {
      group.hospitalName = item.hospital_name
    }
    if (item.source_page && item.source_page < group.primaryPage) {
      group.primaryPage = item.source_page
    }
  }

  const list = Array.from(map.values())
  list.sort((a, b) => {
    const da = a.eventDate || ''
    const db = b.eventDate || ''
    return sortOrder === 'asc' ? da.localeCompare(db) : db.localeCompare(da)
  })
  return list
}

function VerificationBadge({ status }) {
  if (status === 'verified') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-sage/25 px-2.5 py-0.5 text-[11px] font-semibold text-success-green">
        <CheckmarkDraw size={13} tone="success" />
        Verified
      </span>
    )
  }
  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-alert-red/12 px-2.5 py-0.5 text-[11px] font-semibold text-alert-red">
        <XCircle className="h-3 w-3" />
        Rejected
      </span>
    )
  }
  if (status === 'uncertain') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-soft-yellow/70 px-2.5 py-0.5 text-[11px] font-semibold text-primary-navy">
        <HelpCircle className="h-3 w-3" />
        Uncertain
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-pale-lavender px-2.5 py-0.5 text-[11px] font-semibold text-secondary-navy">
      <Clock className="h-3 w-3" />
      Extracted
    </span>
  )
}

function MilestoneCard({
  milestone,
  isExpanded,
  onToggleExpand,
  onSelectItem,
  onOpenDocument,
}) {
  const title = formatMilestoneTitle(milestone)
  const displayDate = formatDisplayDate(milestone.eventDate, milestone.datePrecision)
  const status = getMilestoneStatus(milestone.items)
  const primaryCategory =
    milestone.items.find((i) => i.category !== 'hospital_visit')?.category || milestone.items[0]?.category
  const Icon = CATEGORY_META[primaryCategory]?.Icon || FileText

  const previewItems = isExpanded ? milestone.items : milestone.items.slice(0, 4)
  const hiddenCount = Math.max(0, milestone.items.length - 4)

  return (
    <article className="rounded-[22px] border border-[#0E1978] bg-[#1525A8] p-6 text-[#F6F2DF] shadow-soft transition-[box-shadow,border-color,transform] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/18 text-white">
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-lg sm:text-xl font-bold leading-snug text-white truncate">
              {title}
            </h3>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-white/85">
              <span>{displayDate}</span>
              {milestone.hospitalName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{milestone.hospitalName}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/18 px-3.5 py-1 text-xs font-semibold text-white">
          {status.icon === 'help' ? (
            <HelpCircle className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <CheckmarkDraw size={14} tone="light" />
          )}
          <span>{status.label}</span>
        </span>
      </div>

      {/* Clickable extracted clinical facts */}
      <div className="mt-5 grid gap-2 sm:grid-cols-2">
        {previewItems.map((item) => {
          const catLabel = CATEGORY_META[item.category]?.label || item.category.replace('_', ' ')
          return (
            <button
              key={`${item.entry_type}-${item.id}`}
              type="button"
              onClick={() => onSelectItem(item)}
              className="w-full text-left rounded-full px-4 py-2.5 text-xs flex items-center justify-between gap-2.5 bg-white/16 hover:bg-white/25 text-white transition-colors"
            >
              <span className="truncate font-medium">{formatFactSummary(item)}</span>
              <span className="shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold bg-white/20 text-white">
                {catLabel}
              </span>
            </button>
          )
        })}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap sm:items-center">
        <button
          type="button"
          onClick={onToggleExpand}
          className="inline-flex items-center justify-center gap-1.5 rounded-full bg-white px-3.5 sm:px-4 py-2 min-h-[40px] sm:min-h-[36px] text-xs font-semibold text-[#23224C] hover:bg-white/95 shadow-sm whitespace-nowrap"
        >
          <span>
            {isExpanded
              ? 'Hide Details'
              : hiddenCount > 0
                ? `Details (+${hiddenCount} more)`
                : `Details (${milestone.items.length})`}
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
          />
        </button>

        {milestone.documentId && (
          <button
            type="button"
            onClick={() => onOpenDocument(milestone.documentId, milestone.primaryPage, null, '')}
            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-white px-3.5 sm:px-4 py-2 min-h-[40px] sm:min-h-[36px] text-xs font-semibold text-[#23224C] hover:bg-white/95 shadow-sm whitespace-nowrap"
          >
            <span className="sm:hidden">View Report</span>
            <span className="hidden sm:inline">View Original Report</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          </button>
        )}
      </div>
    </article>
  )
}

export function TimelineTab({ patientId, canEditFacts = true, onOpenDocument }) {
  const [category, setCategory] = useState('all')
  const [year, setYear] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [includeRejected, setIncludeRejected] = useState(false)
  const [sortOrder, setSortOrder] = useState('asc')
  const [data, setData] = useState({ dated: [], date_unknown: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [expandedKeys, setExpandedKeys] = useState({})
  const [editing, setEditing] = useState(false)
  const [editForm, setEditForm] = useState({ value: '', unit: '', dosage: '', frequency: '', note: '' })
  const toast = useToast()

  const loadTimeline = async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      if (category !== 'all') params.set('category', category)
      if (year) params.set('year', year)
      if (dateFrom) params.set('date_from', dateFrom)
      if (dateTo) params.set('date_to', dateTo)
      if (includeRejected) params.set('include_rejected', 'true')
      const res = await apiRequest(`/patients/${patientId}/timeline?${params.toString()}`)
      setData(res)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadTimeline()
  }, [patientId, category, year, dateFrom, dateTo, includeRejected])

  const milestones = useMemo(
    () => buildReportMilestones(data.dated || [], sortOrder),
    [data.dated, sortOrder]
  )

  useEffect(() => {
    setActiveIndex(0)
    setIsPlaying(false)
  }, [milestones.length, sortOrder, category, year, dateFrom, dateTo])

  useEffect(() => {
    if (!isPlaying || milestones.length <= 1) return
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1 >= milestones.length ? 0 : prev + 1))
    }, 2600)
    return () => clearInterval(timer)
  }, [isPlaying, milestones.length])

  const safeIndex = milestones.length > 0 ? Math.min(activeIndex, milestones.length - 1) : 0
  const activeMilestone = milestones[safeIndex] || null
  const sliderPct =
    milestones.length > 1 ? Math.round((safeIndex / (milestones.length - 1)) * 100) : 100

  const openItem = (item) => {
    setSelected(item)
    setEditing(false)
    setEditForm({
      value: item.value || '',
      unit: item.unit || '',
      dosage: item.dosage || '',
      frequency: item.frequency || '',
      note: '',
    })
  }

  const toggleExpand = (key) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const handleFactAction = async (action) => {
    if (!selected || selected.entry_type !== 'fact') return
    try {
      const body = action === 'edit' ? { action: 'edit', ...editForm } : { action }
      const res = await apiRequest(`/facts/${selected.id}`, { method: 'PATCH', body })
      toast.success(`Fact ${action === 'verify' ? 'verified' : action === 'reject' ? 'rejected' : 'updated'}.`)
      setSelected({ ...selected, ...res.fact })
      setEditing(false)
      await loadTimeline()
    } catch (err) {
      toast.error(err.message)
    }
  }

  return (
    <div className="space-y-6">
      {/* Minimal Borderless Filter Bar */}
      <section className="daylight-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-slate">
            <Filter className="h-4 w-4 text-secondary-navy" />
            Timeline Filters
          </div>

          <div className="grid grid-cols-2 w-full sm:w-auto sm:inline-flex items-center rounded-full border border-[#DCD5B9] bg-[#EFEAD5] p-1">
            <button
              type="button"
              onClick={() => setSortOrder('asc')}
              className={`rounded-full px-3 py-1.5 min-h-[34px] text-xs font-semibold text-center whitespace-nowrap transition-[background-color,color,box-shadow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
                sortOrder === 'asc'
                  ? 'bg-[#1525A8] text-[#F6F2DF] shadow-pill'
                  : 'text-[#535775] hover:text-[#1525A8]'
              }`}
            >
              Oldest → Newest
            </button>
            <button
              type="button"
              onClick={() => setSortOrder('desc')}
              className={`rounded-full px-3 py-1.5 min-h-[34px] text-xs font-semibold text-center whitespace-nowrap transition-[background-color,color,box-shadow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
                sortOrder === 'desc'
                  ? 'bg-[#1525A8] text-[#F6F2DF] shadow-pill'
                  : 'text-[#535775] hover:text-[#1525A8]'
              }`}
            >
              Newest → Oldest
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-[background-color,color,box-shadow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
                category === cat.id
                  ? 'bg-primary-navy text-white shadow-pill'
                  : 'bg-pale-lavender/85 text-ink hover:bg-soft-lavender/70'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-4 items-end">
          <div>
            <label htmlFor="tl-year" className="block text-xs font-medium text-muted-slate mb-1">
              Year
            </label>
            <input
              id="tl-year"
              type="number"
              min="1900"
              max="2100"
              placeholder="e.g. 2024"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="input-ios py-2 min-h-[38px]"
            />
          </div>
          <div>
            <label htmlFor="tl-from" className="block text-xs font-medium text-muted-slate mb-1">
              From date
            </label>
            <input
              id="tl-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="input-ios py-2 min-h-[38px]"
            />
          </div>
          <div>
            <label htmlFor="tl-to" className="block text-xs font-medium text-muted-slate mb-1">
              To date
            </label>
            <input
              id="tl-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="input-ios py-2 min-h-[38px]"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-ink pb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includeRejected}
              onChange={(e) => setIncludeRejected(e.target.checked)}
              className="rounded border-warm-border"
            />
            Show rejected facts
          </label>
        </div>
      </section>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadTimeline} />
      ) : data.dated.length === 0 && data.date_unknown.length === 0 ? (
        <EmptyState
          icon={Clock}
          title="No timeline events yet"
          description="Upload and process medical PDFs to populate the longitudinal timeline."
        />
      ) : (
        <div className="space-y-6">
          {/* Chronological Timeline Bar + Focused Milestone Card */}
          {activeMilestone && (
            <section className="rounded-[24px] border border-[#DCD5B9] bg-[#FBF8EC] p-6 sm:p-7 shadow-[0_12px_32px_-16px_rgba(13,22,94,0.18)] space-y-6">
              {/* Top Date Header */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1525A8] text-[#F6F2DF] shadow-[0_6px_18px_-6px_rgba(13,22,94,0.38)]">
                    <Calendar className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#535775]">
                      Chronological Clinical Timeline · {safeIndex + 1} of {milestones.length}
                    </p>
                    <p className="font-display text-lg sm:text-xl font-extrabold text-[#0D165E]">
                      {formatDisplayDate(activeMilestone.eventDate, activeMilestone.datePrecision)}
                      <span className="ml-2 text-xs font-semibold text-[#1525A8]">
                        ({activeMilestone.items.length} report event{activeMilestone.items.length === 1 ? '' : 's'})
                      </span>
                    </p>
                  </div>
                </div>

                {/* Prev / Auto-Play / Next */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safeIndex <= 0}
                    onClick={() => {
                      setIsPlaying(false)
                      setActiveIndex((i) => Math.max(0, i - 1))
                    }}
                    aria-label="Previous report date"
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-[#CFC7AB] bg-[#F6F2DF] text-[#1525A8] hover:bg-[#EFEAD5] disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={milestones.length <= 1}
                    onClick={() => setIsPlaying((p) => !p)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#1525A8] hover:bg-[#0D165E] px-4 py-2 text-xs font-bold text-[#F6F2DF] shadow-[0_6px_16px_-6px_rgba(13,22,94,0.38)] disabled:opacity-50"
                  >
                    {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    <span>{isPlaying ? 'Pause' : 'Play'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={safeIndex >= milestones.length - 1}
                    onClick={() => {
                      setIsPlaying(false)
                      setActiveIndex((i) => Math.min(milestones.length - 1, i + 1))
                    }}
                    aria-label="Next report date"
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-[#CFC7AB] bg-[#F6F2DF] text-[#1525A8] hover:bg-[#EFEAD5] disabled:opacity-40"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Interactive Timeline Track & Thumb */}
              <div className="space-y-3 pt-1">
                <div className="relative flex items-center h-9 select-none">
                  {/* Track Background */}
                  <div className="w-full h-3.5 rounded-full border border-[#CFC7AB]/70 bg-[#E5DEC3] overflow-hidden shadow-inner">
                    {/* Active Ultramarine Fill (GPU scaleX only) */}
                    <div
                      className="h-full w-full origin-left rounded-full bg-[#1525A8] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
                      style={{ transform: `scaleX(${Math.max(0, Math.min(1, sliderPct / 100))})` }}
                    />
                  </div>

                  {/* Visual Thumb */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex h-7 w-7 items-center justify-center rounded-full bg-[#FBF8EC] border-[4px] border-[#1525A8] shadow-[0_6px_16px_-4px_rgba(13,22,94,0.35)] motion-reduce:transition-none"
                    style={{ left: `${sliderPct}%` }}
                  />

                  {/* Accessible Native Range Input */}
                  <input
                    type="range"
                    aria-label="Slide across patient timeline dates"
                    min={0}
                    max={Math.max(0, milestones.length - 1)}
                    step={1}
                    value={safeIndex}
                    onChange={(e) => {
                      setIsPlaying(false)
                      setActiveIndex(Number(e.target.value))
                    }}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </div>

                {/* Clickable Date Ticks */}
                <div className="flex flex-wrap items-center gap-2">
                  {milestones.map((m, idx) => {
                    const active = idx === safeIndex
                    const labelDate = formatDisplayDate(m.eventDate, m.datePrecision)
                    return (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => {
                          setIsPlaying(false)
                          setActiveIndex(idx)
                        }}
                        className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-[background-color,color,box-shadow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
                          active
                            ? 'bg-[#1525A8] text-[#F6F2DF] shadow-pill'
                            : 'border border-[#DCD5B9] bg-[#F6F2DF] text-[#11163A] hover:bg-[#EFEAD5] hover:text-[#1525A8]'
                        }`}
                      >
                        {labelDate}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Active Report Milestone Details Card */}
              <MilestoneCard
                milestone={activeMilestone}
                isExpanded={Boolean(expandedKeys[activeMilestone.key])}
                onToggleExpand={() => toggleExpand(activeMilestone.key)}
                onSelectItem={openItem}
                onOpenDocument={onOpenDocument}
              />
            </section>
          )}

          {/* Undated Entries */}
          {data.date_unknown.length > 0 && (
            <section className="daylight-card overflow-hidden p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-primary-navy">Date Unknown</h3>
                <span className="rounded-full bg-soft-yellow/60 px-3 py-1 text-xs font-semibold text-primary-navy">
                  {data.date_unknown.length} entries without report date
                </span>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {data.date_unknown.map((item) => (
                  <button
                    key={`${item.entry_type}-${item.id}`}
                    type="button"
                    onClick={() => openItem(item)}
                    className="w-full text-left rounded-[18px] border border-[#DCD5B9] bg-[#FBF8EC] hover:bg-[#EFEAD5] px-4 py-3 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-primary-navy truncate">
                        {formatFactSummary(item)}
                      </p>
                      <p className="text-xs text-muted-slate truncate mt-0.5">
                        <span className="capitalize">{item.category.replace('_', ' ')}</span> ·{' '}
                        {item.document_filename} · p.{item.source_page}
                      </p>
                    </div>
                    {item.entry_type === 'fact' && <VerificationBadge status={item.verification_status} />}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Evidence & Verification Inspector Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D165E]/45 backdrop-blur-sm p-4 overscroll-contain"
          onClick={() => setSelected(null)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            className="w-full max-w-lg rounded-[26px] bg-white/95 backdrop-blur-xl p-6 shadow-[0_24px_64px_rgba(36,34,84,0.28)] space-y-4 max-h-[90vh] overflow-y-auto overscroll-contain"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="rounded-full bg-pale-lavender px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-secondary-navy">
                  {selected.category.replace('_', ' ')}
                </span>
                <h3 className="font-display text-lg font-bold text-primary-navy mt-1.5">
                  {selected.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close detail panel"
                className="rounded-full p-2 text-muted-slate hover:bg-pale-lavender"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {selected.entry_type === 'fact' && (
              <div className="flex flex-wrap items-center gap-2">
                <VerificationBadge status={selected.verification_status} />
                <span className="text-xs text-muted-slate">
                  Confidence: <strong className="capitalize">{selected.confidence}</strong>
                </span>
              </div>
            )}

            <dl className="grid grid-cols-2 gap-3 rounded-[18px] border border-[#DCD5B9] bg-[#EFEAD5]/70 p-4 text-xs">
              <div>
                <dt className="text-muted-slate">Report Date</dt>
                <dd className="font-semibold text-ink mt-0.5">
                  {selected.event_date
                    ? `${formatDisplayDate(selected.event_date, selected.date_precision)} (${selected.date_precision})`
                    : 'Date unknown'}
                </dd>
              </div>
              <div>
                <dt className="text-muted-slate">Source Page</dt>
                <dd className="font-semibold text-ink mt-0.5 break-words">
                  {selected.document_filename} · p.{selected.source_page}
                </dd>
              </div>
              {selected.value && (
                <div>
                  <dt className="text-muted-slate">Value</dt>
                  <dd className="font-semibold text-ink mt-0.5">
                    {selected.value} {selected.unit || ''}
                  </dd>
                </div>
              )}
              {(selected.dosage || selected.frequency) && (
                <div>
                  <dt className="text-muted-slate">Regimen</dt>
                  <dd className="font-semibold text-ink mt-0.5">
                    {[selected.dosage, selected.frequency].filter(Boolean).join(' · ')}
                  </dd>
                </div>
              )}
            </dl>

            <div className="rounded-[18px] bg-pale-lavender/80 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-secondary-navy">
                Verbatim Source Quote
              </p>
              <p className="mt-1 text-xs text-ink leading-relaxed">“{selected.source_text}”</p>
            </div>

            <button
              type="button"
              onClick={() =>
                onOpenDocument(selected.document_id, selected.source_page, selected.bbox, selected.source_text)
              }
              className="btn-ios-primary w-full text-xs"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              View Original Record (Page {selected.source_page})
            </button>

            {canEditFacts && selected.entry_type === 'fact' && (
              <div className="pt-2 space-y-3">
                <div className="grid grid-cols-3 gap-2 w-full sm:flex sm:flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleFactAction('verify')}
                    className="btn-ios-primary w-full sm:w-auto px-3 sm:px-4 py-2 min-h-[40px] sm:min-h-[36px] text-xs"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    Verify
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing((v) => !v)}
                    className="btn-ios-secondary w-full sm:w-auto px-3 sm:px-4 py-2 min-h-[40px] sm:min-h-[36px] text-xs"
                  >
                    <Edit3 className="h-3.5 w-3.5 shrink-0" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFactAction('reject')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-full bg-alert-red/10 w-full sm:w-auto px-3 sm:px-4 py-2 min-h-[40px] sm:min-h-[36px] text-xs font-semibold text-alert-red hover:bg-alert-red/20 whitespace-nowrap"
                  >
                    <XCircle className="h-3.5 w-3.5 shrink-0" />
                    Reject
                  </button>
                </div>

                {editing && (
                  <div className="rounded-[18px] border border-[#DCD5B9] bg-[#EFEAD5]/70 p-4 space-y-2.5 text-xs">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        aria-label="Edit value"
                        placeholder="Value"
                        value={editForm.value}
                        onChange={(e) => setEditForm({ ...editForm, value: e.target.value })}
                        className="input-ios py-1.5 min-h-[36px]"
                      />
                      <input
                        type="text"
                        aria-label="Edit unit"
                        placeholder="Unit"
                        value={editForm.unit}
                        onChange={(e) => setEditForm({ ...editForm, unit: e.target.value })}
                        className="input-ios py-1.5 min-h-[36px]"
                      />
                      <input
                        type="text"
                        aria-label="Edit dosage"
                        placeholder="Dosage"
                        value={editForm.dosage}
                        onChange={(e) => setEditForm({ ...editForm, dosage: e.target.value })}
                        className="input-ios py-1.5 min-h-[36px]"
                      />
                      <input
                        type="text"
                        aria-label="Edit frequency"
                        placeholder="Frequency"
                        value={editForm.frequency}
                        onChange={(e) => setEditForm({ ...editForm, frequency: e.target.value })}
                        className="input-ios py-1.5 min-h-[36px]"
                      />
                    </div>
                    <input
                      type="text"
                      aria-label="Edit reason note"
                      placeholder="Clinician note (original preserved in history)"
                      value={editForm.note}
                      onChange={(e) => setEditForm({ ...editForm, note: e.target.value })}
                      className="input-ios py-1.5 min-h-[36px]"
                    />
                    <button
                      type="button"
                      onClick={() => handleFactAction('edit')}
                      className="btn-ios-primary px-4 py-1.5 min-h-[36px] text-xs"
                    >
                      Save & Verify Edit
                    </button>
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  )
}

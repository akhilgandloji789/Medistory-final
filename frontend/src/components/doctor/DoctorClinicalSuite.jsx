import { useEffect, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  Clock,
  FileBarChart2,
  GitCompare,
  HelpCircle,
  MessageSquare,
} from 'lucide-react'
import { TimelineTab } from './TimelineTab'
import { ChatTab } from './ChatTab'
import { RadarTab } from './RadarTab'
import { BriefTab } from './BriefTab'
import { CompareTab } from './CompareTab'
import { MissingHistoryTab } from './MissingHistoryTab'

export const DOCTOR_INSIGHT_TABS = [
  { id: 'timeline', label: 'History Timeline', icon: Clock },
  { id: 'chat', label: 'Ask AI Chatbot', icon: MessageSquare },
  { id: 'radar', label: 'Alerts & Radar', icon: AlertTriangle },
  { id: 'brief', label: '5-Min Brief', icon: FileBarChart2 },
  { id: 'compare', label: 'Compare', icon: GitCompare },
  { id: 'missing', label: 'Missing History', icon: HelpCircle },
]

export function DoctorClinicalSuite({
  patientId,
  overview,
  refreshToken = 0,
  defaultTab = 'timeline',
  activeTab: controlledTab = null,
  onTabChange = null,
  onOpenDocument,
  onRefreshOverview = null,
  suggestedQuestionsOverride = null,
  hideAttentionBanner = false,
}) {
  const [internalTab, setInternalTab] = useState(defaultTab)
  useEffect(() => {
    setInternalTab(defaultTab)
  }, [defaultTab])

  const activeTab = controlledTab ?? internalTab
  const setActiveTab = (tabId) => {
    if (onTabChange) onTabChange(tabId)
    else setInternalTab(tabId)
  }

  const openAlerts = overview?.open_discrepancies || []
  const openDiscCount = overview?.counts?.open_discrepancies ?? openAlerts.length ?? 0
  const openMissCount = overview?.counts?.open_missing ?? 0

  if (!patientId) return null

  return (
    <div key={`${patientId}-${refreshToken}`} className="space-y-5">
      {/* Attention Highlights Banner (mirrors Patient's MyHistoryPage) */}
      {!hideAttentionBanner && openAlerts.length > 0 && (
        <section className="daylight-card p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold tracking-normal text-alert-red flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" />
            Highlights Needing Attention (Not a Diagnosis)
          </h2>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {openAlerts.slice(0, 6).map((item) => (
              <div key={item.id} className="rounded-[5px] bg-alert-red/10 p-3.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-primary-navy capitalize">
                    {item.type?.replace(/_/g, ' ') || 'Clinical Conflict'}
                  </span>
                  <span className="rounded-full bg-alert-red/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-alert-red">
                    {item.severity || 'review'}
                  </span>
                </div>
                <p className="text-ink leading-relaxed">{item.explanation}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Feature Switcher (History, Chatbot, Alerts, Brief, Compare, Missing) */}
      <section className="daylight-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Activity className="h-4 w-4 text-cobalt" />
            Complete Patient Clinical Workspace
          </div>
          <div className="grid grid-cols-2 gap-2 w-full sm:flex sm:flex-wrap sm:w-auto">
            {DOCTOR_INSIGHT_TABS.map((tab) => {
              const Icon = tab.icon
              const isActive = activeTab === tab.id
              let label = tab.label
              if (tab.id === 'radar') label = `Alerts & Radar (${openDiscCount})`
              if (tab.id === 'missing') label = `Missing (${openMissCount})`
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-[4px] px-3 sm:px-4 py-2 min-h-[40px] sm:min-h-[36px] text-xs font-semibold whitespace-nowrap ${
                    isActive
                      ? 'bg-cobalt text-parchment'
                      : 'bg-parchment text-ink hairline hover:bg-parchment-recessed'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              )
            })}
          </div>
        </div>
      </section>

      {activeTab === 'timeline' && (
        <TimelineTab patientId={patientId} canEditFacts onOpenDocument={onOpenDocument} />
      )}
      {activeTab === 'chat' && (
        <ChatTab
          patientId={patientId}
          onOpenDocument={onOpenDocument}
          suggestedQuestionsOverride={suggestedQuestionsOverride}
        />
      )}
      {activeTab === 'radar' && (
        <RadarTab patientId={patientId} onOpenDocument={onOpenDocument} onUpdated={onRefreshOverview} />
      )}
      {activeTab === 'brief' && <BriefTab patientId={patientId} onOpenDocument={onOpenDocument} />}
      {activeTab === 'compare' && <CompareTab patientId={patientId} onOpenDocument={onOpenDocument} />}
      {activeTab === 'missing' && <MissingHistoryTab patientId={patientId} />}
    </div>
  )
}

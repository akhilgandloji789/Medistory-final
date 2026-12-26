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
import { DaylightWaveBackdrop } from '../ui/DaylightAccents'
import { SlidingToggle } from '../ui/SlidingToggle'
import { TimelineTab } from './TimelineTab'
import { ChatTab } from './ChatTab'
import { RadarTab } from './RadarTab'
import { BriefTab } from './BriefTab'
import { CompareTab } from './CompareTab'
import { MissingHistoryTab } from './MissingHistoryTab'
import { AnatomyExplorer } from './AnatomyExplorer'

export const DOCTOR_INSIGHT_TABS = [
  { id: 'anatomy', label: 'Anatomy', icon: Activity },
  { id: 'timeline', label: 'Timeline', icon: Clock },
  { id: 'chat', label: 'AI Chat', icon: MessageSquare },
  { id: 'radar', label: 'Alerts', icon: AlertTriangle },
  { id: 'brief', label: '20s Brief', icon: FileBarChart2 },
  { id: 'compare', label: 'Compare', icon: GitCompare },
  { id: 'missing', label: 'Missing', icon: HelpCircle },
]

export function DoctorClinicalSuite({
  patientId,
  overview,
  documents = null,
  refreshToken = 0,
  defaultTab = 'timeline',
  activeTab: controlledTab = null,
  onTabChange = null,
  onOpenDocument,
  onRefreshOverview = null,
  onRequestUpload = null,
  onRequestCamera = null,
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
  const combinedFacts = [
    ...(overview?.allergies || []),
    ...(overview?.medications || []),
    ...(overview?.diagnoses || []),
    ...(overview?.labs || []),
    ...(overview?.procedures || []),
  ]
  const processedCount = overview?.counts?.processed_documents ?? null

  if (!patientId) return null

  return (
    <div key={`${patientId}-${refreshToken}`} className="space-y-5">
      {/* Attention Highlights Banner (mirrors Patient's MyHistoryPage) */}
      {!hideAttentionBanner && openAlerts.length > 0 && (
        <section className="daylight-card p-5 space-y-3">
          <h2 className="font-display text-sm font-bold uppercase tracking-wider text-alert-red flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" />
            Highlights Needing Attention (Not a Diagnosis)
          </h2>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {openAlerts.slice(0, 6).map((item) => (
              <div key={item.id} className="rounded-[18px] bg-alert-red/10 p-3.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-primary-navy capitalize">
                    {item.type?.replace(/_/g, ' ') || 'Clinical Conflict'}
                  </span>
                  <span className="rounded-full bg-alert-red/15 px-2 py-0.5 text-[10px] font-bold uppercase text-alert-red">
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
      <section className="daylight-lavender-card relative overflow-hidden p-4 sm:p-5">
        <DaylightWaveBackdrop variant="lavender" />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-secondary-navy">
            <Activity className="h-4 w-4 text-[#1525A8]" />
            Complete Patient Clinical Workspace
          </div>
          <SlidingToggle
            variant="paper"
            size="sm"
            ariaLabel="Clinical workspace sections"
            value={activeTab}
            onChange={setActiveTab}
            className="w-full xl:w-auto"
            options={DOCTOR_INSIGHT_TABS.map((tab) => ({
              id: tab.id,
              label: tab.label,
              icon: tab.icon,
              badge:
                tab.id === 'radar'
                  ? openDiscCount
                  : tab.id === 'missing'
                    ? openMissCount
                    : undefined,
              badgeAlert: tab.id === 'radar' && openDiscCount > 0,
              cursorLabel: tab.id === 'brief' ? 'Play' : 'View',
            }))}
          />
        </div>
      </section>

      {activeTab === 'anatomy' && (
        <AnatomyExplorer
          patient={overview?.patient}
          documents={documents}
          processedCount={processedCount}
          facts={combinedFacts}
          discrepancies={openAlerts}
          onOpenDocument={onOpenDocument}
          onRequestUpload={onRequestUpload}
          onRequestCamera={onRequestCamera}
        />
      )}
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
      {activeTab === 'brief' && (
        <BriefTab
          patientId={patientId}
          patient={overview?.patient}
          documents={documents}
          processedCount={processedCount}
          facts={combinedFacts}
          discrepancies={openAlerts}
          onOpenDocument={onOpenDocument}
          onRequestUpload={onRequestUpload}
          onRequestCamera={onRequestCamera}
        />
      )}
      {activeTab === 'compare' && <CompareTab patientId={patientId} onOpenDocument={onOpenDocument} />}
      {activeTab === 'missing' && <MissingHistoryTab patientId={patientId} />}
    </div>
  )
}

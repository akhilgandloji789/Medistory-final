import { useEffect, useState } from 'react'
import { ClipboardList, Search } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { ADMIN_NAV } from '../../lib/nav'
import { apiRequest } from '../../lib/api'
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/ui/States'

export function AdminAuditPage() {
  const [logs, setLogs] = useState([])
  const [actionFilter, setActionFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadLogs = async (filter = actionFilter) => {
    setLoading(true)
    setError('')
    try {
      const qs = filter ? `?action=${encodeURIComponent(filter)}` : ''
      const data = await apiRequest(`/admin/audit${qs}`)
      setLogs(data.items || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadLogs('')
  }, [])

  return (
    <AppShell
      title="Audit Logs"
      subtitle="Immutable trail of sensitive actions (clinical values excluded)"
      navItems={ADMIN_NAV}
    >
      <div className="space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            loadLogs(actionFilter)
          }}
          className="flex flex-wrap items-center gap-3"
        >
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="h-4 w-4 text-muted-slate absolute left-4 top-3.5" />
            <input
              type="search"
              aria-label="Filter audit logs by action"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              placeholder="Filter by action (e.g. document, access)..."
              className="w-full rounded-full bg-white/90 pl-10 pr-4 py-2.5 text-sm shadow-card"
            />
          </div>
          <button type="submit" className="btn-ios-primary px-6">
            Filter
          </button>
        </form>

        {loading ? (
          <LoadingSkeleton rows={5} />
        ) : error ? (
          <ErrorState message={error} onRetry={() => loadLogs(actionFilter)} />
        ) : logs.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="No audit events match this filter"
            description="Sensitive actions will appear here automatically."
          />
        ) : (
          <div className="daylight-card overflow-hidden">
            <div className="divide-y divide-soft-lavender/45">
              {logs.map((row) => (
                <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 hover:bg-warm-canvas/60 text-sm">
                  <div className="space-y-0.5">
                    <p className="font-mono text-xs font-semibold text-primary-navy">{row.action}</p>
                    <p className="text-xs text-muted-slate">
                      {row.actor?.full_name || 'System'} ({row.actor?.role || 'public'}) · {row.resource_type}
                      {row.resource_id ? ` (${row.resource_id.slice(0, 8)})` : ''}
                    </p>
                  </div>
                  <span className="text-xs text-muted-slate whitespace-nowrap">
                    {new Date(row.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  )
}

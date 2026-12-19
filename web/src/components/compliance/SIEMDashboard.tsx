import React, { memo, useRef, useState, useEffect, useCallback } from 'react'
import {
  CheckCircle2, Loader2,
  ArrowRight, Clock, XCircle
} from 'lucide-react'
import { authFetch } from '../../lib/api'
import { DashboardHeader } from '../shared/DashboardHeader'
import { RotatingTip } from '../ui/RotatingTip'
import { useAutoRefresh, useFirstLoad } from './useAutoRefresh'

// ── Types ───────────────────────────────────────────────────────────────

interface SIEMEvent {
  id: string
  timestamp: string
  source: string
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info'
  category: string
  message: string
  cluster: string
}

interface SIEMAlert {
  id: string
  name: string
  severity: 'critical' | 'high' | 'medium' | 'low'
  status: 'active' | 'acknowledged' | 'resolved'
  source: string
  triggered_at: string
  correlated_events: number
}

interface SIEMSummary {
  total_events: number
  events_last_24h: number
  total_alerts: number
  active_alerts: number
  critical_alerts: number
  high_alerts: number
  medium_alerts: number
  low_alerts: number
  top_sources: Array<{ source: string; count: number }>
  ingestion_rate: number
}

// ── Severity helpers ────────────────────────────────────────────────────

const SEVERITY_COLORS: Record<string, string> = {
  critical: 'text-red-400',
  high: 'text-orange-400',
  medium: 'text-yellow-400',
  low: 'text-blue-400',
  info: 'text-muted-foreground',
}

const SEVERITY_BG: Record<string, string> = {
  critical: 'bg-red-500/20 border-red-500/30',
  high: 'bg-orange-500/20 border-orange-500/30',
  medium: 'bg-yellow-500/20 border-yellow-500/30',
  low: 'bg-blue-500/20 border-blue-500/30',
  info: 'bg-muted/50 border-border',
}

const STATUS_ICON: Record<string, React.ReactNode> = {
  active: <XCircle className="w-4 h-4 text-red-400" />,
  acknowledged: <Clock className="w-4 h-4 text-yellow-400" />,
  resolved: <CheckCircle2 className="w-4 h-4 text-green-400" />,
}

const SIEMDashboard = memo(function SIEMDashboard() {
  const [events, setEvents] = useState<SIEMEvent[]>([])
  const [alerts, setAlerts] = useState<SIEMAlert[]>([])
  const [summary, setSummary] = useState<SIEMSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'events' | 'alerts' | 'overview'>('overview')
  const [autoRefresh, setAutoRefresh] = useState(false)
  const cancelledRef = useRef(false)

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [eRes, aRes, sRes] = await Promise.all([
        authFetch('/api/v1/compliance/siem/events'),
        authFetch('/api/v1/compliance/siem/alerts'),
        authFetch('/api/v1/compliance/siem/summary'),
      ])
      if (!eRes.ok || !aRes.ok || !sRes.ok) throw new Error('Failed to fetch SIEM data')
      if (cancelledRef.current) return
      setEvents(await eRes.json())
      setAlerts(await aRes.json())
      setSummary(await sRes.json())
    } catch (e: unknown) {
      if (cancelledRef.current) return
      setError(e instanceof Error ? e.message : 'Unknown error')
    } finally {
      if (!cancelledRef.current) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    cancelledRef.current = false
    fetchData()
    return () => { cancelledRef.current = true }
  }, [fetchData])

  useAutoRefresh(autoRefresh, fetchData)
  const isFirstLoad = useFirstLoad(loading, error)

  if (isFirstLoad) return (
    <div className="flex items-center justify-center h-64">
      <Loader2 className="w-8 h-8 animate-spin text-blue-400" />
      <span className="ml-3 text-foreground">Loading SIEM data…</span>
    </div>
  )

  if (error) return (
    <div className="p-6 bg-red-500/10 border border-red-500/30 rounded-lg">
      <p className="text-red-400">{error}</p>
    </div>
  )

  return (
    <div className="space-y-6">
      <DashboardHeader
        title="SIEM Integration"
        subtitle="Security event monitoring, log aggregation, and alert correlation"
        isFetching={loading}
        onRefresh={fetchData}
        autoRefresh={autoRefresh}
        onAutoRefreshChange={setAutoRefresh}
        autoRefreshId="siem-auto-refresh"
        rightExtra={<RotatingTip page="compliance" />}
      />

      {/* Summary cards */}
      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-card/50 rounded-lg p-4 border border-border">
            <p className="text-sm text-muted-foreground">Events (24h)</p>
            <p className="text-2xl font-bold text-foreground">{summary.events_last_24h.toLocaleString()}</p>
          </div>
          <div className="bg-card/50 rounded-lg p-4 border border-red-500/30">
            <p className="text-sm text-muted-foreground">Critical Alerts</p>
            <p className="text-2xl font-bold text-red-400">{summary.critical_alerts}</p>
          </div>
          <div className="bg-card/50 rounded-lg p-4 border border-yellow-500/30">
            <p className="text-sm text-muted-foreground">Active Alerts</p>
            <p className="text-2xl font-bold text-yellow-400">{summary.active_alerts}</p>
          </div>
          <div className="bg-card/50 rounded-lg p-4 border border-blue-500/30">
            <p className="text-sm text-muted-foreground">Ingestion Rate</p>
            <p className="text-2xl font-bold text-blue-400">{summary.ingestion_rate}/s</p>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2 border-b border-border pb-2">
        {(['overview', 'events', 'alerts'] as const).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 rounded-t text-sm font-medium transition-colors ${
              activeTab === tab ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50'
            }`}
          >
            {tab === 'overview' ? 'Overview' : tab === 'events' ? 'Event Timeline' : 'Alert Correlation'}
          </button>
        ))}
      </div>

      {/* Overview tab */}
      {activeTab === 'overview' && summary && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Severity distribution */}
            <div className="bg-card/50 rounded-lg border border-border p-6">
              <h3 className="text-lg font-semibold text-foreground mb-4">Severity Distribution</h3>
              <div className="space-y-3">
                {[
                  { label: 'Critical', count: summary.critical_alerts, color: 'bg-red-500' },
                  { label: 'High', count: summary.high_alerts, color: 'bg-orange-500' },
                  { label: 'Medium', count: summary.medium_alerts, color: 'bg-yellow-500' },
                  { label: 'Low', count: summary.low_alerts, color: 'bg-blue-500' },
                ].map(s => {
                  const total = summary.total_alerts || 1
                  const pct = Math.round((s.count / total) * 100)
                  return (
                    <div key={s.label} className="flex items-center gap-3">
                      <span className="w-16 text-sm text-foreground">{s.label}</span>
                      <div className="flex-1 h-2 bg-secondary rounded-full overflow-hidden">
                        <div className={`h-full ${s.color} rounded-full`} style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-sm text-foreground w-8 text-right">{s.count}</span>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Top sources */}
            <div className="bg-card/50 rounded-lg border border-border p-6">
              <h3 className="text-lg font-semibold text-foreground mb-4">Top Event Sources</h3>
              <div className="space-y-3">
                {(summary.top_sources || []).map(src => (
                  <div key={src.source} className="flex items-center gap-3">
                    <span className="w-32 text-sm text-foreground truncate">{src.source}</span>
                    <div className="flex-1 h-2 bg-secondary rounded-full overflow-hidden">
                      <div className="h-full bg-blue-500 rounded-full" style={{ width: `${Math.round((src.count / summary.events_last_24h) * 100)}%` }} />
                    </div>
                    <span className="text-sm text-foreground w-16 text-right">{src.count.toLocaleString()}</span>
                    <ArrowRight className="w-4 h-4 text-muted-foreground" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Events tab */}
      {activeTab === 'events' && (
        <div className="bg-card/50 rounded-lg border border-border overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-muted-foreground border-b border-border">
                <th className="text-left p-3">Time</th>
                <th className="text-left p-3">Severity</th>
                <th className="text-left p-3">Source</th>
                <th className="text-left p-3">Category</th>
                <th className="text-left p-3">Message</th>
                <th className="text-left p-3">Cluster</th>
              </tr>
            </thead>
            <tbody>
              {events.map(evt => (
                <tr key={evt.id} className="border-b border-border/50 hover:bg-secondary/50">
                  <td className="p-3 text-foreground text-xs">{new Date(evt.timestamp).toLocaleTimeString()}</td>
                  <td className="p-3">
                    <span className={`px-2 py-0.5 rounded text-xs border ${SEVERITY_BG[evt.severity]} ${SEVERITY_COLORS[evt.severity]}`}>
                      {evt.severity}
                    </span>
                  </td>
                  <td className="p-3 font-mono text-blue-300">{evt.source}</td>
                  <td className="p-3 text-foreground">{evt.category}</td>
                  <td className="p-3 text-foreground truncate max-w-xs">{evt.message}</td>
                  <td className="p-3 text-foreground">{evt.cluster}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Alerts tab */}
      {activeTab === 'alerts' && (
        <div className="space-y-4">
          <div className="bg-card/50 rounded-lg border border-border overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-muted-foreground border-b border-border">
                  <th className="text-left p-3">Alert</th>
                  <th className="text-left p-3">Severity</th>
                  <th className="text-left p-3">Status</th>
                  <th className="text-left p-3">Source</th>
                  <th className="text-left p-3">Triggered</th>
                  <th className="text-left p-3">Correlated</th>
                </tr>
              </thead>
              <tbody>
                {alerts.map(alert => (
                  <tr key={alert.id} className="border-b border-border/50 hover:bg-secondary/50">
                    <td className="p-3 text-foreground font-medium">{alert.name}</td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded text-xs border ${SEVERITY_BG[alert.severity]} ${SEVERITY_COLORS[alert.severity]}`}>
                        {alert.severity}
                      </span>
                    </td>
                    <td className="p-3">
                      <span className="flex items-center gap-1.5">
                        {STATUS_ICON[alert.status]}
                        <span className="text-foreground capitalize">{alert.status}</span>
                      </span>
                    </td>
                    <td className="p-3 font-mono text-blue-300">{alert.source}</td>
                    <td className="p-3 text-foreground text-xs">{new Date(alert.triggered_at).toLocaleString()}</td>
                    <td className="p-3 text-foreground">{alert.correlated_events}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
})

export default SIEMDashboard

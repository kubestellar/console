import { useState, useCallback, memo } from 'react'
import { useTranslation } from 'react-i18next'
import { UnifiedDashboard } from '../../lib/unified/dashboard/UnifiedDashboard'
import { oidcDashboardConfig } from '../../config/dashboards/oidc'
import { RefreshIndicator } from '../ui/RefreshIndicator'
import {
  CheckCircle2, XCircle, AlertTriangle, Loader2,
  Users, ShieldCheck, Fingerprint, Clock,
} from 'lucide-react'
import { authFetch, safeJson } from '../../lib/api'
import { useCache } from '../../lib/cache'
import { DashboardHeader } from '../shared/DashboardHeader'
import { RotatingTip } from '../ui/RotatingTip'
import { useAutoRefresh } from './useAutoRefresh'

interface OIDCProvider {
  id: string; name: string; issuer_url: string; status: string
  protocol: string; client_id: string; users_synced: number
  last_sync: string; groups_mapped: number
}

interface OIDCSession {
  id: string; user: string; provider_id: string; provider_name: string
  login_time: string; expires_at: string; ip_address: string; active: boolean
}

interface OIDCSummary {
  total_providers: number; active_providers: number; total_users: number
  active_sessions: number; failed_logins_24h: number; mfa_adoption: number
  evaluated_at: string
}

const STATUS_STYLES: Record<string, string> = {
  connected: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  active: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  degraded: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  disconnected: 'bg-red-500/20 text-red-300 border-red-500/30',
  error: 'bg-red-500/20 text-red-300 border-red-500/30',
}

const OIDC_SUMMARY_CACHE_KEY = 'identity-oidc-summary'
const OIDC_PROVIDERS_CACHE_KEY = 'identity-oidc-providers'
const OIDC_SESSIONS_CACHE_KEY = 'identity-oidc-sessions'

async function fetchOIDCJson<T>(endpoint: string): Promise<T> {
  const response = await authFetch(endpoint)
  if (!response.ok) throw new Error('Failed to load OIDC data')
  return safeJson<T>(response)
}

export const OIDCDashboardContent = memo(function OIDCDashboardContent() {
  const { t } = useTranslation()
  const [activeTab, setActiveTab] = useState<'providers' | 'sessions'>('providers')
  const [autoRefresh, setAutoRefresh] = useState(false)

  const {
    data: summary,
    error: summaryError,
    isLoading: summaryLoading,
    isRefreshing: summaryRefreshing,
    refetch: refetchSummary,
    lastRefresh: summaryLastRefresh,
  } = useCache<OIDCSummary | null>({
    key: OIDC_SUMMARY_CACHE_KEY,
    category: 'rbac',
    initialData: null,
    fetcher: () => fetchOIDCJson<OIDCSummary>('/api/identity/oidc/summary'),
  })
  const {
    data: providers,
    error: providersError,
    isLoading: providersLoading,
    isRefreshing: providersRefreshing,
    refetch: refetchProviders,
  } = useCache<OIDCProvider[]>({
    key: OIDC_PROVIDERS_CACHE_KEY,
    category: 'rbac',
    initialData: [],
    fetcher: () => fetchOIDCJson<OIDCProvider[]>('/api/identity/oidc/providers'),
  })
  const {
    data: sessions,
    error: sessionsError,
    isLoading: sessionsLoading,
    isRefreshing: sessionsRefreshing,
    refetch: refetchSessions,
  } = useCache<OIDCSession[]>({
    key: OIDC_SESSIONS_CACHE_KEY,
    category: 'rbac',
    initialData: [],
    fetcher: () => fetchOIDCJson<OIDCSession[]>('/api/identity/oidc/sessions'),
  })

  const hasCachedData = summary !== null || providers.length > 0 || sessions.length > 0
  const loading = (summaryLoading || providersLoading || sessionsLoading) && !hasCachedData
  const isFetching = loading || summaryRefreshing || providersRefreshing || sessionsRefreshing
  const error = hasCachedData ? null : summaryError ?? providersError ?? sessionsError

  const fetchData = useCallback(async () => {
    await Promise.all([refetchSummary(), refetchProviders(), refetchSessions()])
  }, [refetchProviders, refetchSessions, refetchSummary])

  useAutoRefresh(autoRefresh, fetchData)

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <Loader2 className="w-8 h-8 animate-spin text-blue-400" />
      <span className="ml-3 text-muted-foreground">Loading OIDC federation data…</span>
    </div>
  )

  if (error) return (
    <div className="p-6 text-center">
      <XCircle className="w-12 h-12 text-red-400 mx-auto mb-3" />
      <p className="text-red-300 mb-4">{error}</p>
      <button onClick={fetchData} className="px-4 py-2 min-h-11 bg-blue-600 hover:bg-blue-700 rounded-lg text-sm">{t('common.retry', 'Retry')}</button>
    </div>
  )

  return (
    <div className="space-y-6 p-6">
      <DashboardHeader
        title="OIDC Federation"
        subtitle="Identity provider federation and session management"
        isFetching={isFetching}
        onRefresh={fetchData}
        autoRefresh={autoRefresh}
        onAutoRefreshChange={setAutoRefresh}
        autoRefreshId="oidc-auto-refresh"
        rightExtra={<RotatingTip page="compliance" />}
      />

      {/* Summary Cards */}
      {summary && (
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
          <div className="bg-card/50 border border-border rounded-xl p-4">
            <div className="text-sm text-muted-foreground mb-1">Providers</div>
            <div className="text-3xl font-bold text-blue-400">{summary.active_providers}/{summary.total_providers}</div>
            <div className="text-xs text-muted-foreground mt-1">active / total</div>
          </div>
          <div className="bg-card/50 border border-border rounded-xl p-4">
            <div className="text-sm text-muted-foreground mb-1">Users Synced</div>
            <div className="text-3xl font-bold text-purple-400">{summary.total_users}</div>
            <div className="text-xs text-muted-foreground mt-1">across all providers</div>
          </div>
          <div className="bg-card/50 border border-border rounded-xl p-4">
            <div className="text-sm text-muted-foreground mb-1">Active Sessions</div>
            <div className="text-3xl font-bold text-emerald-400">{summary.active_sessions}</div>
            <div className="text-xs text-muted-foreground mt-1">currently active</div>
          </div>
          <div className="bg-card/50 border border-border rounded-xl p-4">
            <div className="text-sm text-muted-foreground mb-1">MFA Adoption</div>
            <div className="text-3xl font-bold text-cyan-400">{summary.mfa_adoption}%</div>
            <div className="text-xs text-muted-foreground mt-1">of all users</div>
          </div>
          <div className="bg-card/50 border border-border rounded-xl p-4">
            <div className="text-sm text-muted-foreground mb-1">Failed Logins (24h)</div>
            <div className={`text-3xl font-bold ${summary.failed_logins_24h > 10 ? 'text-red-400' : 'text-amber-400'}`}>
              {summary.failed_logins_24h}
            </div>
            <div className="text-xs text-muted-foreground mt-1">last 24 hours</div>
          </div>
        </div>
      )}

      {/* Tab Navigation */}
      <div className="flex gap-1 bg-secondary/30 p-1 rounded-lg w-fit">
        {(['providers', 'sessions'] as const).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
              activeTab === tab ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50'
            }`}
          >
            {tab === 'providers' ? 'Providers' : 'Active Sessions'}
          </button>
        ))}
      </div>

      {/* Providers Tab */}
      {activeTab === 'providers' && (
        <div className="bg-card/50 border border-border rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-muted-foreground text-left">
                <th className="p-3">Provider</th>
                <th className="p-3">Issuer URL</th>
                <th className="p-3">Protocol</th>
                <th className="p-3">Users Synced</th>
                <th className="p-3">Groups</th>
                <th className="p-3">Last Sync</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {providers.map(p => (
                <tr key={p.id} className="border-b border-border/50 hover:bg-secondary/50">
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      <Fingerprint className="w-4 h-4 text-blue-400" />
                      <span className="text-foreground font-medium">{p.name}</span>
                    </div>
                  </td>
                  <td className="p-3 text-foreground font-mono text-xs truncate max-w-[200px]">{p.issuer_url}</td>
                  <td className="p-3">
                    <span className="px-2 py-1 bg-secondary/50 rounded text-xs text-foreground">{p.protocol}</span>
                  </td>
                  <td className="p-3 text-foreground">{p.users_synced}</td>
                  <td className="p-3 text-foreground">{p.groups_mapped}</td>
                  <td className="p-3 text-muted-foreground text-xs">{new Date(p.last_sync).toLocaleString()}</td>
                  <td className="p-3">
                    <span className={`px-2 py-1 rounded-full text-xs font-medium border ${STATUS_STYLES[p.status] || 'bg-muted/50 text-muted-foreground border-border'}`}>
                      {p.status === 'connected' ? <CheckCircle2 className="w-3 h-3 inline mr-1" /> :
                       p.status === 'degraded' ? <AlertTriangle className="w-3 h-3 inline mr-1" /> :
                       <XCircle className="w-3 h-3 inline mr-1" />}
                      {p.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Sessions Tab */}
      {activeTab === 'sessions' && (
        <div className="bg-card/50 border border-border rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-muted-foreground text-left">
                <th className="p-3">User</th>
                <th className="p-3">Provider</th>
                <th className="p-3">Login Time</th>
                <th className="p-3">Expires</th>
                <th className="p-3">IP Address</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map(s => (
                <tr key={s.id} className="border-b border-border/50 hover:bg-secondary/50">
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      <Users className="w-4 h-4 text-purple-400" />
                      <span className="text-foreground font-medium">{s.user}</span>
                    </div>
                  </td>
                  <td className="p-3 text-foreground">{s.provider_name}</td>
                  <td className="p-3 text-muted-foreground text-xs">{new Date(s.login_time).toLocaleString()}</td>
                  <td className="p-3 text-muted-foreground text-xs">{new Date(s.expires_at).toLocaleString()}</td>
                  <td className="p-3 text-foreground font-mono text-xs">{s.ip_address}</td>
                  <td className="p-3">
                    {s.active ? (
                      <span className="px-2 py-1 rounded-full text-xs font-medium border bg-emerald-500/20 text-emerald-300 border-emerald-500/30">
                        <ShieldCheck className="w-3 h-3 inline mr-1" />active
                      </span>
                    ) : (
                      <span className="px-2 py-1 rounded-full text-xs font-medium border bg-muted/50 text-muted-foreground border-border">
                        <Clock className="w-3 h-3 inline mr-1" />expired
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Freshness indicator */}
      {summary && (
        <div className="flex justify-end">
          <RefreshIndicator
            isRefreshing={summaryRefreshing}
            lastUpdated={summaryLastRefresh ? new Date(summaryLastRefresh) : null}
            size="xs"
          />
        </div>
      )}
    </div>
  )
})

export default function OIDCDashboard() {
  return (<>
    <OIDCDashboardContent />
    <UnifiedDashboard config={oidcDashboardConfig} />
  </>)
}

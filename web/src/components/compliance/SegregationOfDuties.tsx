import { useState, useMemo, useCallback, memo } from 'react'
import i18next from 'i18next'
import { UnifiedDashboard } from '../../lib/unified/dashboard/UnifiedDashboard'
import { sodDashboardConfig } from '../../config/dashboards/segregation-of-duties'
import {
  Users, ShieldAlert, CheckCircle2, XCircle, AlertTriangle,
  Loader2, RefreshCw, Filter, UserCheck, UserX,
} from 'lucide-react'
import { cn } from '../../lib/cn'
import { authFetch, safeJson } from '../../lib/api'
import { useCache } from '../../lib/cache'
import { DashboardHeader } from '../shared/DashboardHeader'
import { RotatingTip } from '../ui/RotatingTip'
import { Select } from '../ui/Select'
import { TechnicalAcronym } from '../shared/TechnicalAcronym'
import { useAutoRefresh } from './useAutoRefresh'

interface SoDRule {
  id: string; name: string; description: string; role_a: string; role_b: string
  conflict_type: string; severity: string; regulation: string
}

interface Principal {
  name: string; type: string; roles: string[]; clusters: string[]
}

interface SoDViolation {
  id: string; rule_id: string; principal: string; principal_type: string
  role_a: string; role_b: string; clusters: string[]; severity: string; description: string
}

interface SoDSummary {
  total_rules: number; total_principals: number; total_violations: number
  by_severity: Record<string, number>; by_conflict_type: Record<string, number>
  compliance_score: number; clean_principals: number; conflicted_principals: number
}

const SEVERITY_STYLES: Record<string, string> = {
  critical: 'bg-red-500/20 text-red-400 border-red-500/30',
  high:     'bg-orange-500/20 text-orange-400 border-orange-500/30',
  medium:   'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
  low:      'bg-secondary text-muted-foreground border-border',
}

const TYPE_ICONS: Record<string, string> = {
  user: '👤', group: '👥', serviceaccount: '🤖',
}

function scoreColor(score: number): string {
  if (score >= 80) return 'text-emerald-400'
  if (score >= 60) return 'text-yellow-400'
  if (score >= 40) return 'text-orange-400'
  return 'text-red-400'
}

const SOD_SUMMARY_CACHE_KEY = 'compliance-sod-summary'
const SOD_RULES_CACHE_KEY = 'compliance-sod-rules'
const SOD_PRINCIPALS_CACHE_KEY = 'compliance-sod-principals'
const SOD_VIOLATIONS_CACHE_KEY = 'compliance-sod-violations'

async function fetchSoDJson<T>(endpoint: string): Promise<T> {
  const response = await authFetch(endpoint)
  if (!response.ok) throw new Error('Failed to load SoD data')
  return safeJson<T>(response)
}

export const SegregationOfDutiesContent = memo(function SegregationOfDutiesContent() {
  const [filterSeverity, setFilterSeverity] = useState('all')
  const [activeTab, setActiveTab] = useState<'violations' | 'principals' | 'rules'>('violations')
  const [autoRefresh, setAutoRefresh] = useState(false)

  const {
    data: summary,
    error: summaryError,
    isLoading: summaryLoading,
    isRefreshing: summaryRefreshing,
    refetch: refetchSummary,
  } = useCache<SoDSummary | null>({
    key: SOD_SUMMARY_CACHE_KEY,
    category: 'rbac',
    initialData: null,
    fetcher: () => fetchSoDJson<SoDSummary>('/api/compliance/sod/summary'),
  })
  const {
    data: rules,
    error: rulesError,
    isLoading: rulesLoading,
    isRefreshing: rulesRefreshing,
    refetch: refetchRules,
  } = useCache<SoDRule[]>({
    key: SOD_RULES_CACHE_KEY,
    category: 'rbac',
    initialData: [],
    fetcher: () => fetchSoDJson<SoDRule[]>('/api/compliance/sod/rules'),
  })
  const {
    data: principals,
    error: principalsError,
    isLoading: principalsLoading,
    isRefreshing: principalsRefreshing,
    refetch: refetchPrincipals,
  } = useCache<Principal[]>({
    key: SOD_PRINCIPALS_CACHE_KEY,
    category: 'rbac',
    initialData: [],
    fetcher: () => fetchSoDJson<Principal[]>('/api/compliance/sod/principals'),
  })
  const {
    data: violations,
    error: violationsError,
    isLoading: violationsLoading,
    isRefreshing: violationsRefreshing,
    refetch: refetchViolations,
  } = useCache<SoDViolation[]>({
    key: SOD_VIOLATIONS_CACHE_KEY,
    category: 'rbac',
    initialData: [],
    fetcher: () => fetchSoDJson<SoDViolation[]>('/api/compliance/sod/violations'),
  })

  const hasCachedData = summary !== null || rules.length > 0 || principals.length > 0 || violations.length > 0
  const loading = (summaryLoading || rulesLoading || principalsLoading || violationsLoading) && !hasCachedData
  const isFetching = loading || summaryRefreshing || rulesRefreshing || principalsRefreshing || violationsRefreshing
  const error = hasCachedData ? null : summaryError ?? rulesError ?? principalsError ?? violationsError

  const fetchData = useCallback(async () => {
    await Promise.all([refetchSummary(), refetchRules(), refetchPrincipals(), refetchViolations()])
  }, [refetchPrincipals, refetchRules, refetchSummary, refetchViolations])

  const filteredViolations = useMemo(() =>
    filterSeverity === 'all' ? violations : violations.filter(v => v.severity === filterSeverity),
    [violations, filterSeverity]
  )

  useAutoRefresh(autoRefresh, fetchData)
  const isFirstLoad = loading && !hasCachedData

  if (isFirstLoad) return <div className="flex items-center justify-center h-64"><Loader2 className="w-8 h-8 animate-spin text-muted-foreground" /></div>

  if (error) return (
    <div className="flex flex-col items-center justify-center h-64 gap-3">
      <p className="text-red-400 font-medium">{error}</p>
      <button onClick={fetchData} className="text-indigo-400 hover:text-indigo-300 text-sm flex items-center gap-2 px-4 py-3 min-h-[44px] min-w-[44px]"><RefreshCw className={cn('w-4 h-4', loading && 'animate-spin')} /> Retry</button>
    </div>
  )

  return (
    <div className="space-y-6">
      <DashboardHeader
        title="Segregation of Duties"
        subtitle={<>Detect conflicting privilege assignments across <TechnicalAcronym term="RBAC" /> roles</>}
        isFetching={isFetching}
        onRefresh={fetchData}
        autoRefresh={autoRefresh}
        onAutoRefreshChange={setAutoRefresh}
        autoRefreshId="sod-auto-refresh"
        rightExtra={<RotatingTip page="compliance" />}
      />

      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center gap-2 mb-2"><ShieldAlert className="w-5 h-5 text-indigo-400" /><span className="text-xs text-muted-foreground">Compliance Score</span></div>
            <p className={`text-2xl font-bold ${scoreColor(summary.compliance_score)}`}>{summary.compliance_score}%</p>
          </div>
          <SummaryCard label="Rules" value={summary.total_rules} icon={<ShieldAlert className="w-5 h-5 text-blue-400" />} />
          <SummaryCard label="Principals" value={summary.total_principals} icon={<Users className="w-5 h-5 text-muted-foreground" />} />
          <SummaryCard label="Clean" value={summary.clean_principals} icon={<UserCheck className="w-5 h-5 text-emerald-400" />} />
          <SummaryCard label="Conflicted" value={summary.conflicted_principals} icon={<UserX className="w-5 h-5 text-red-400" />} accent={summary.conflicted_principals > 0 ? 'red' : undefined} />
        </div>
      )}

      <div className="flex gap-1 border-b border-border pb-0">
        {(['violations', 'principals', 'rules'] as const).map(tab => (
          <button key={tab} onClick={() => setActiveTab(tab)} className={`px-4 py-2 min-h-11 text-sm font-medium rounded-t-lg transition-colors ${activeTab === tab ? 'bg-secondary text-foreground border-b-2 border-indigo-400' : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50'}`}>
            {tab === 'violations' && `Violations (${violations.length})`}
            {tab === 'principals' && `Principals (${principals.length})`}
            {tab === 'rules' && `Rules (${rules.length})`}
          </button>
        ))}
      </div>

      {activeTab === 'violations' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-muted-foreground" />
            <div className="w-40">
              <Select value={filterSeverity} onChange={e => setFilterSeverity(e.target.value)} selectSize="sm">
                <option value="all">{i18next.t('common:severityFilters.all', 'All severities')}</option>
                <option value="critical">{i18next.t('common:severityFilters.critical', 'Critical')}</option>
                <option value="high">{i18next.t('common:severityFilters.high', 'High')}</option>
                <option value="medium">{i18next.t('common:severityFilters.medium', 'Medium')}</option>
                <option value="low">{i18next.t('common:severityFilters.low', 'Low')}</option>
              </Select>
            </div>
          </div>
          {filteredViolations.length === 0 ? <p className="text-muted-foreground text-sm text-center py-8">No violations found</p> : filteredViolations.map(v => (
            <div key={v.id} className="rounded-lg border border-border bg-card p-4">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-xs font-medium ${SEVERITY_STYLES[v.severity] ?? SEVERITY_STYLES.medium}`}>{v.severity}</span>
                  <span className="text-sm font-medium text-foreground">{TYPE_ICONS[v.principal_type] ?? '👤'} {v.principal}</span>
                </div>
                <code className="text-xs text-muted-foreground">{v.rule_id}</code>
              </div>
              <p className="text-sm text-foreground mb-2">{v.description}</p>
              <div className="flex gap-2 text-xs">
                <span className="bg-red-500/10 text-red-400 px-2 py-0.5 rounded">{v.role_a}</span>
                <span className="text-muted-foreground">conflicts with</span>
                <span className="bg-red-500/10 text-red-400 px-2 py-0.5 rounded">{v.role_b}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'principals' && (
        <div className="space-y-2">
          {principals.map(p => {
            const hasViolation = violations.some(v => v.principal === p.name)
            return (
              <div key={p.name} className={`rounded-lg border p-3 ${hasViolation ? 'border-red-500/30 bg-red-500/5' : 'border-border bg-card'}`}>
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2">
                    <span>{TYPE_ICONS[p.type] ?? '👤'}</span>
                    <span className="text-sm font-medium text-foreground">{p.name}</span>
                    <code className="text-xs text-muted-foreground">{p.type}</code>
                    {hasViolation ? <AlertTriangle className="w-4 h-4 text-red-400" /> : <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1 mt-1">
                  {(p.roles || []).map(r => <span key={r} className="text-xs bg-secondary px-1.5 py-0.5 rounded text-foreground">{r}</span>)}
                </div>
                <div className="text-xs text-muted-foreground mt-1">Clusters: {(p.clusters || []).join(', ')}</div>
              </div>
            )
          })}
        </div>
      )}

      {activeTab === 'rules' && (
        <div className="space-y-2">
          {rules.map(r => (
            <div key={r.id} className="rounded-lg border border-border bg-card p-4">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-xs font-medium ${SEVERITY_STYLES[r.severity] ?? SEVERITY_STYLES.medium}`}>{r.severity}</span>
                  <span className="text-sm font-medium text-foreground">{r.name}</span>
                </div>
                <code className="text-xs bg-secondary px-1.5 py-0.5 rounded text-muted-foreground">{r.regulation}</code>
              </div>
              <p className="text-sm text-muted-foreground mb-2">{r.description}</p>
              <div className="flex gap-2 text-xs">
                <span className="bg-secondary px-2 py-0.5 rounded text-foreground">{r.role_a}</span>
                <XCircle className="w-4 h-4 text-red-400" />
                <span className="bg-secondary px-2 py-0.5 rounded text-foreground">{r.role_b}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
})

function SummaryCard({ label, value, icon, accent }: { label: string; value: number; icon: React.ReactNode; accent?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-2 mb-2">{icon}<span className="text-xs text-muted-foreground">{label}</span></div>
      <p className={`text-2xl font-bold ${accent === 'red' ? 'text-red-400' : 'text-foreground'}`}>{value}</p>
    </div>
  )
}

export default function SegregationOfDuties() {
  return (<>
    <SegregationOfDutiesContent />
    <UnifiedDashboard config={sodDashboardConfig} />
  </>)
}

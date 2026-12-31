/**
 * Risk cards: risk matrix, risk register, and risk appetite.
 */
import { Scale } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useCardLoadingState } from '../CardDataContext'
import { CardShell, MiniStat } from './shared'
import { useSummaryData } from './useSummaryData'

// ── Risk Matrix Card ─────────────────────────────────────────────────────────────

export function RiskMatrixCard() {
  const nav = useNavigate()
  const { data, isLoading, isRefreshing, isDemoFallback, isFailed, consecutiveFailures, error } = useSummaryData<Record<string, number>>('/api/v1/compliance/erm/risk-matrix/summary')
  const { showSkeleton, showEmptyState } = useCardLoadingState({
    isLoading: isLoading && !data,
    hasAnyData: data != null,
    isRefreshing,
    isDemoData: isDemoFallback,
    isFailed,
    consecutiveFailures,
  })
  const isDemoData = isDemoFallback
  return (
    <CardShell title="Risk Matrix" icon={Scale} onClick={() => nav('/enterprise/risk-matrix')} isDemoData={isDemoData}>
      {error ? (
        <p className="text-red-400 text-sm">{error}</p>
      ) : showSkeleton ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : showEmptyState || !data ? (
        <p className="text-muted-foreground text-sm">No data</p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <MiniStat label="Total Risks" value={data.total_risks ?? 0} isDemoData={isDemoData} />
          <MiniStat label="Critical" value={data.critical ?? 0} color="text-red-400" isDemoData={isDemoData} />
          <MiniStat label="High" value={data.high ?? 0} color="text-red-300" isDemoData={isDemoData} />
          <MiniStat label="Medium" value={data.medium ?? 0} color="text-orange-400" isDemoData={isDemoData} />
        </div>
      )}
    </CardShell>
  )
}

// ── Risk Register Card ───────────────────────────────────────────────────────────

export function RiskRegisterCard() {
  const nav = useNavigate()
  const { data, isLoading, isRefreshing, isDemoFallback, isFailed, consecutiveFailures, error } = useSummaryData<Record<string, number>>('/api/v1/compliance/erm/risk-register/summary')
  const { showSkeleton, showEmptyState } = useCardLoadingState({
    isLoading: isLoading && !data,
    hasAnyData: data != null,
    isRefreshing,
    isDemoData: isDemoFallback,
    isFailed,
    consecutiveFailures,
  })
  const isDemoData = isDemoFallback
  return (
    <CardShell title="Risk Register" icon={Scale} onClick={() => nav('/enterprise/risk-register')} isDemoData={isDemoData}>
      {error ? (
        <p className="text-red-400 text-sm">{error}</p>
      ) : showSkeleton ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : showEmptyState || !data ? (
        <p className="text-muted-foreground text-sm">No data</p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <MiniStat label="Open Risks" value={data.open_risks ?? 0} color="text-yellow-400" isDemoData={isDemoData} />
          <MiniStat label="Overdue" value={data.overdue_reviews ?? 0} color="text-red-400" isDemoData={isDemoData} />
          <MiniStat label="Total" value={data.total_risks ?? 0} isDemoData={isDemoData} />
          <MiniStat label="Avg Score" value={Number(data.avg_risk_score ?? 0).toFixed(1)} color="text-orange-400" isDemoData={isDemoData} />
        </div>
      )}
    </CardShell>
  )
}

// ── Risk Appetite Card ───────────────────────────────────────────────────────────

export function RiskAppetiteCard() {
  const nav = useNavigate()
  const { data, isLoading, isRefreshing, isDemoFallback, isFailed, consecutiveFailures, error } = useSummaryData<Record<string, number>>('/api/v1/compliance/erm/risk-appetite/summary')
  const { showSkeleton, showEmptyState } = useCardLoadingState({
    isLoading: isLoading && !data,
    hasAnyData: data != null,
    isRefreshing,
    isDemoData: isDemoFallback,
    isFailed,
    consecutiveFailures,
  })
  const isDemoData = isDemoFallback
  return (
    <CardShell title="Risk Appetite" icon={Scale} onClick={() => nav('/enterprise/risk-appetite')} isDemoData={isDemoData}>
      {error ? (
        <p className="text-red-400 text-sm">{error}</p>
      ) : showSkeleton ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : showEmptyState || !data ? (
        <p className="text-muted-foreground text-sm">No data</p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <MiniStat label="Breaches" value={data.breaches ?? 0} color="text-red-400" isDemoData={isDemoData} />
          <MiniStat label="KRIs" value={data.total_kris ?? 0} isDemoData={isDemoData} />
          <MiniStat label="Within" value={data.within_appetite ?? 0} color="text-green-400" isDemoData={isDemoData} />
          <MiniStat label="KRI Breach" value={data.kri_breaches ?? 0} color="text-red-400" isDemoData={isDemoData} />
        </div>
      )}
    </CardShell>
  )
}

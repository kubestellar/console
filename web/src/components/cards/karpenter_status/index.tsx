import React from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, AlertTriangle, XCircle, Boxes, Server, Layers, ExternalLink } from 'lucide-react'
import { useCachedKarpenterStatus } from '../../../hooks/useCachedKarpenterStatus'
import { useCardLoadingState } from '../CardDataContext'
import { StatusBadge } from '../../ui/StatusBadge'
import { Skeleton } from '../../ui/Skeleton'
import { StatGrid } from '../../ui/StatGrid'
import { StatTile } from '../shared/StatTile'
import { cn } from '../../../lib/cn'
import { CardComponentProps } from '../cardRegistry.types'

const STATUS_CONFIG = {
  Healthy: { color: 'text-green-400', bg: 'bg-green-500/15' },
  Degraded: { color: 'text-yellow-400', bg: 'bg-yellow-500/15' },
  Unhealthy: { color: 'text-red-400', bg: 'bg-red-500/15' },
  NotInstalled: { color: 'text-muted-foreground', bg: 'bg-secondary/30' },
}

const CLAIM_STATUS_ICONS: Record<string, React.ReactNode> = {
  Launched: <CheckCircle className="w-3.5 h-3.5 text-green-400" />,
  Pending: <AlertTriangle className="w-3.5 h-3.5 text-yellow-400" />,
  Initialized: <Boxes className="w-3.5 h-3.5 text-blue-400" />,
  Terminating: <XCircle className="w-3.5 h-3.5 text-muted-foreground" />,
}

/**
 * KarpenterStatus — node autoscaling monitoring card (console#26707).
 * Shows NodePool readiness with disruption budgets and NodeClaims by
 * lifecycle phase, with the createCachedHook demo/live contract.
 */
export const KarpenterStatus: React.FC<CardComponentProps> = () => {
  const { t } = useTranslation('cards')
  const {
    data,
    isLoading,
    isRefreshing,
    isDemoFallback: isDemoData,
    isFailed,
    consecutiveFailures,
    lastRefresh,
  } = useCachedKarpenterStatus()

  const hasAnyData = data.nodePools.length > 0 || data.nodeClaims.length > 0

  const { showSkeleton } = useCardLoadingState({
    isLoading: isLoading && !hasAnyData,
    isRefreshing,
    hasAnyData,
    isFailed,
    consecutiveFailures,
    isDemoData: isDemoData && !isLoading,
    lastRefresh,
  })

  if (showSkeleton) {
    return (
      <div className="flex flex-col h-full gap-3 p-3">
        <Skeleton variant="rounded" height={28} />
        <Skeleton variant="rounded" height={72} />
        <Skeleton variant="rounded" height={120} />
      </div>
    )
  }

  // A live fetch that failed before returning any data must read as an
  // error, not "not detected": the hook's initial status is NotInstalled.
  if (isFailed && !isDemoData && !hasAnyData) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-muted-foreground gap-2 p-4" data-demo="false">
        <AlertTriangle className="w-6 h-6 text-red-400" />
        <p className="text-sm text-red-400">{t('karpenter.fetchError')}</p>
      </div>
    )
  }

  if (data.status === 'NotInstalled' && !isDemoData) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-muted-foreground gap-2 p-4" data-demo="false">
        <Server className="w-8 h-8 text-muted-foreground/40" />
        <p className="text-sm font-medium">{t('karpenter.notDetected')}</p>
        <p className="text-xs text-center max-w-xs">{t('karpenter.notDetectedHint')}</p>
      </div>
    )
  }

  const brandStatus = STATUS_CONFIG[data.status as keyof typeof STATUS_CONFIG] || STATUS_CONFIG.NotInstalled
  const isHealthy = data.status === 'Healthy'

  return (
    <div className="flex flex-col h-full overflow-hidden gap-3 p-3" data-demo={isDemoData ? 'true' : 'false'} data-refreshing={isRefreshing ? 'true' : 'false'}>
      {/* Health badge */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className={cn('flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium', brandStatus.bg, brandStatus.color)}>
          {isHealthy ? <CheckCircle className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          {t(`karpenter.status_${data.status}`, data.status)}
        </div>
        <div className="flex items-center gap-2">
          {isDemoData && <span className="demo-badge">{t('karpenter.demo')}</span>}
          <a
            href="https://karpenter.sh/docs"
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground hover:text-foreground"
            aria-label={t('karpenter.openDocs')}
          >
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>
      </div>

      {/* Metric tiles */}
      <StatGrid gap={3} className="shrink-0">
        <StatTile
          icon={<Layers className="w-4 h-4 text-blue-400" />}
          label={t('karpenter.nodePools')}
          value={data.nodePools.length}
          colorClass="text-blue-400"
          borderClass="border-blue-500/20"
        />
        <StatTile
          icon={<Server className="w-4 h-4 text-purple-400" />}
          label={t('karpenter.launched')}
          value={data.launchedCount}
          colorClass="text-purple-400"
          borderClass="border-purple-500/20"
        />
        <StatTile
          icon={<AlertTriangle className="w-4 h-4 text-yellow-400" />}
          label={t('karpenter.pending')}
          value={data.pendingCount}
          colorClass="text-yellow-400"
          borderClass="border-yellow-500/20"
        />
      </StatGrid>

      {/* Node pools */}
      <div className="flex-1 flex flex-col gap-1.5 overflow-hidden min-h-0">
        <p className="text-xs font-medium text-muted-foreground shrink-0">{t('karpenter.nodePools')}</p>
        <div className="flex-1 space-y-1.5 overflow-y-auto scrollbar-thin">
          {(data.nodePools || []).map((pool) => (
            <div key={`${pool.cluster || ''}/${pool.name}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 bg-secondary/30">
              <div className="flex items-center gap-2 min-w-0">
                <Layers className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="text-sm truncate">{pool.name}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-muted-foreground">{t('karpenter.claimsCount', { count: pool.nodeClaims })}</span>
                {pool.disruptionBudget && <StatusBadge color="gray" variant="outline">{pool.disruptionBudget}</StatusBadge>}
                <StatusBadge color={poolStatusColor(pool.status)} variant="outline">{pool.status}</StatusBadge>
              </div>
            </div>
          ))}
          {(data.nodePools || []).length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">{t('karpenter.noPools')}</p>
          )}
        </div>
      </div>

      {/* Node claims by lifecycle */}
      <div className="flex-1 flex flex-col gap-1.5 overflow-hidden min-h-0">
        <p className="text-xs font-medium text-muted-foreground shrink-0">{t('karpenter.nodeClaims')}</p>
        <div className="flex-1 space-y-1.5 overflow-y-auto scrollbar-thin">
          {(data.nodeClaims || []).map((claim) => (
            <div key={`${claim.cluster || ''}/${claim.name}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 bg-secondary/30">
              <div className="flex items-center gap-2 min-w-0">
                {CLAIM_STATUS_ICONS[claim.status] || <Server className="w-3.5 h-3.5 text-muted-foreground" />}
                <span className="text-sm truncate">{claim.name}</span>
                {claim.instanceType && <span className="text-xs text-muted-foreground truncate max-w-[90px]">{claim.instanceType}</span>}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {claim.zone && <span className="text-xs text-muted-foreground truncate max-w-[100px]">{claim.zone}</span>}
                <StatusBadge color={claimStatusColor(claim.status)} variant="outline">{claim.status}</StatusBadge>
              </div>
            </div>
          ))}
          {(data.nodeClaims || []).length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">{t('karpenter.noClaims')}</p>
          )}
        </div>
      </div>
    </div>
  )
}

function poolStatusColor(status: string): 'green' | 'red' | 'gray' {
  if (status === 'True') return 'green'
  if (status === 'False') return 'red'
  return 'gray'
}

function claimStatusColor(status: string): 'green' | 'red' | 'yellow' | 'gray' {
  if (status === 'Launched') return 'green'
  if (status === 'Pending') return 'yellow'
  if (status === 'Terminating') return 'gray'
  return 'gray'
}

export default KarpenterStatus

import React from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, AlertTriangle, XCircle, Database, Bell, Server, ExternalLink } from 'lucide-react'
import { useCachedVictoriaMetricsStatus } from '../../../hooks/useCachedVictoriaMetricsStatus'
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

/**
 * VictoriaMetricsStatus — metrics database monitoring card
 * (console#26707). Shows VMSingle, VMCluster (select/storage/insert
 * replica counts), and VMAlert CR status, with the createCachedHook
 * demo/live contract.
 */
export const VictoriaMetricsStatus: React.FC<CardComponentProps> = () => {
  const { t } = useTranslation('cards')
  const {
    data,
    isLoading,
    isRefreshing,
    isDemoFallback: isDemoData,
    isFailed,
    consecutiveFailures,
    lastRefresh,
  } = useCachedVictoriaMetricsStatus()

  const hasAnyData = data.singles.length > 0 || data.clusters.length > 0 || data.alerts.length > 0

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
        <p className="text-sm text-red-400">{t('victoriaMetrics.fetchError')}</p>
      </div>
    )
  }

  if (data.status === 'NotInstalled' && !isDemoData) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-muted-foreground gap-2 p-4" data-demo="false">
        <Database className="w-8 h-8 text-muted-foreground/40" />
        <p className="text-sm font-medium">{t('victoriaMetrics.notDetected')}</p>
        <p className="text-xs text-center max-w-xs">{t('victoriaMetrics.notDetectedHint')}</p>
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
          {t(`victoriaMetrics.status_${data.status}`, data.status)}
        </div>
        <div className="flex items-center gap-2">
          {isDemoData && <span className="demo-badge">{t('victoriaMetrics.demo')}</span>}
          <a
            href="https://docs.victoriametrics.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground hover:text-foreground"
            aria-label={t('victoriaMetrics.openDocs')}
          >
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>
      </div>

      {/* Metric tiles */}
      <StatGrid gap={3} className="shrink-0">
        <StatTile
          icon={<Database className="w-4 h-4 text-blue-400" />}
          label={t('victoriaMetrics.singles')}
          value={data.singles.length}
          colorClass="text-blue-400"
          borderClass="border-blue-500/20"
        />
        <StatTile
          icon={<Server className="w-4 h-4 text-purple-400" />}
          label={t('victoriaMetrics.clusters')}
          value={data.clusters.length}
          colorClass="text-purple-400"
          borderClass="border-purple-500/20"
        />
        <StatTile
          icon={<Bell className="w-4 h-4 text-cyan-400" />}
          label={t('victoriaMetrics.alerts')}
          value={data.alerts.length}
          colorClass="text-cyan-400"
          borderClass="border-cyan-500/20"
        />
      </StatGrid>

      {/* Singles and clusters */}
      <div className="flex-1 flex flex-col gap-1.5 overflow-hidden min-h-0">
        <p className="text-xs font-medium text-muted-foreground shrink-0">{t('victoriaMetrics.storage')}</p>
        <div className="flex-1 space-y-1.5 overflow-y-auto scrollbar-thin">
          {(data.singles || []).map((single) => (
            <div key={`${single.cluster || ''}/${single.namespace}/${single.name}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 bg-secondary/30">
              <div className="flex items-center gap-2 min-w-0">
                <Database className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="text-sm truncate">{single.name}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {single.storage && <span className="text-xs text-muted-foreground truncate max-w-[90px]">{single.storage}</span>}
                <StatusBadge color={vmStatusColor(single.status)} variant="outline">{single.status}</StatusBadge>
              </div>
            </div>
          ))}
          {(data.clusters || []).map((cluster) => (
            <div key={`${cluster.cluster || ''}/${cluster.namespace}/${cluster.name}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 bg-secondary/30">
              <div className="flex items-center gap-2 min-w-0">
                <Server className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="text-sm truncate">{cluster.name}</span>
                <span className="text-xs text-muted-foreground">{t('victoriaMetrics.replicaSplit', { selects: cluster.selects, storages: cluster.storages, inserts: cluster.inserts })}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <StatusBadge color={vmStatusColor(cluster.status)} variant="outline">{cluster.status}</StatusBadge>
              </div>
            </div>
          ))}
          {(data.singles || []).length === 0 && (data.clusters || []).length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">{t('victoriaMetrics.noStorage')}</p>
          )}
        </div>
      </div>

      {/* Alert components */}
      <div className="flex-1 flex flex-col gap-1.5 overflow-hidden min-h-0">
        <p className="text-xs font-medium text-muted-foreground shrink-0">{t('victoriaMetrics.alerts')}</p>
        <div className="flex-1 space-y-1.5 overflow-y-auto scrollbar-thin">
          {(data.alerts || []).map((alert) => (
            <div key={`${alert.cluster || ''}/${alert.namespace}/${alert.name}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 bg-secondary/30">
              <div className="flex items-center gap-2 min-w-0">
                <Bell className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="text-sm truncate">{alert.name}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-muted-foreground">{t('victoriaMetrics.replicasCount', { count: alert.replicas })}</span>
                <StatusBadge color={vmStatusColor(alert.status)} variant="outline">{alert.status}</StatusBadge>
              </div>
            </div>
          ))}
          {(data.alerts || []).length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">{t('victoriaMetrics.noAlerts')}</p>
          )}
        </div>
      </div>
    </div>
  )
}

function vmStatusColor(status: string): 'green' | 'red' | 'yellow' | 'gray' {
  if (status === 'operational' || status === 'available' || status === 'ready') return 'green'
  if (status === 'failed' || status === 'unavailable' || status === 'degraded') return 'red'
  if (status === 'expanding' || status === 'resizing' || status === 'Unknown') return 'yellow'
  return 'gray'
}

export default VictoriaMetricsStatus

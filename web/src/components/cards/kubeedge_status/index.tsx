import React from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, AlertTriangle, XCircle, Cloud, Server, Cpu, ExternalLink } from 'lucide-react'
import { useCachedKubeEdgeStatus } from '../../../hooks/useCachedKubeEdgeStatus'
import { useCardLoadingState } from '../CardDataContext'
import { StatusBadge } from '../../ui/StatusBadge'
import { Skeleton } from '../../ui/Skeleton'
import { StatGrid } from '../../ui/StatGrid'
import { StatTile } from '../shared/StatTile'
import { cn } from '../../../lib/cn'
import { CardComponentProps } from '../cardRegistry.types'
import type { KubeEdgeNode, KubeEdgeDevice } from '../../../types/kubeedge'

const STATUS_CONFIG = {
  Healthy: { color: 'text-green-400', bg: 'bg-green-500/15' },
  Degraded: { color: 'text-yellow-400', bg: 'bg-yellow-500/15' },
  Unhealthy: { color: 'text-red-400', bg: 'bg-red-500/15' },
  NotInstalled: { color: 'text-muted-foreground', bg: 'bg-secondary/30' },
}

/** Cap on the device chips rendered in the footer row. */
const MAX_VISIBLE_DEVICES = 4

const NODE_STATUS_ICONS: Record<string, React.ReactNode> = {
  Ready: <CheckCircle className="w-3.5 h-3.5 text-green-400" />,
  NotReady: <XCircle className="w-3.5 h-3.5 text-red-400" />,
}

/**
 * KubeEdgeStatus — edge computing monitoring card
 * (console-marketplace#1551). Shows cloudcore health, cloud/edge node
 * status, and device twin state with the createCachedHook demo/live
 * contract.
 */
export const KubeEdgeStatus: React.FC<CardComponentProps> = () => {
  const { t } = useTranslation('cards')
  const {
    data,
    isLoading,
    isRefreshing,
    isDemoFallback: isDemoData,
    isFailed,
    consecutiveFailures,
    lastRefresh,
  } = useCachedKubeEdgeStatus()

  const hasAnyData =
    data.cloudcorePods.length > 0 || data.nodes.length > 0 || data.devices.length > 0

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
        <p className="text-sm text-red-400">{t('kubeedge.fetchError')}</p>
      </div>
    )
  }

  if (data.status === 'NotInstalled' && !isDemoData) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-muted-foreground gap-2 p-4" data-demo="false">
        <Cloud className="w-8 h-8 text-muted-foreground/40" />
        <p className="text-sm font-medium">{t('kubeedge.notDetected')}</p>
        <p className="text-xs text-center max-w-xs">{t('kubeedge.notDetectedHint')}</p>
      </div>
    )
  }

  const brandStatus = STATUS_CONFIG[data.status as keyof typeof STATUS_CONFIG] || STATUS_CONFIG.NotInstalled
  const isHealthy = data.status === 'Healthy'
  const edgeNodes = (data.nodes || []).filter((node) => node.isEdge).length

  return (
    <div className="flex flex-col h-full overflow-hidden gap-3 p-3" data-demo={isDemoData ? 'true' : 'false'} data-refreshing={isRefreshing ? 'true' : 'false'}>
      {/* Health badge */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className={cn('flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium', brandStatus.bg, brandStatus.color)}>
          {isHealthy ? <CheckCircle className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          {t(`kubeedge.status_${data.status}`, data.status)}
        </div>
        <div className="flex items-center gap-2">
          {isDemoData && <span className="demo-badge">{t('kubeedge.demo')}</span>}
          <a
            href="https://kubeedge.io"
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground hover:text-foreground"
            aria-label={t('kubeedge.openDocs')}
          >
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>
      </div>

      {/* Metric tiles */}
      <StatGrid gap={3} className="shrink-0">
        <StatTile
          icon={<Server className="w-4 h-4 text-blue-400" />}
          label={t('kubeedge.edgeNodes')}
          value={edgeNodes}
          colorClass="text-blue-400"
          borderClass="border-blue-500/20"
        />
        <StatTile
          icon={<Cpu className="w-4 h-4 text-purple-400" />}
          label={t('kubeedge.devices')}
          value={data.devices.length}
          colorClass="text-purple-400"
          borderClass="border-purple-500/20"
        />
        <StatTile
          icon={<Cloud className="w-4 h-4 text-cyan-400" />}
          label={t('kubeedge.cloudcore')}
          value={`${data.cloudcorePods.filter((pod) => pod.status === 'Healthy').length}/${data.cloudcorePods.length}`}
          colorClass="text-cyan-400"
          borderClass="border-cyan-500/20"
        />
      </StatGrid>

      {/* Nodes list */}
      <div className="flex-1 flex flex-col gap-1.5 overflow-hidden min-h-0">
        <p className="text-xs font-medium text-muted-foreground shrink-0">{t('kubeedge.nodes')}</p>
        <div className="flex-1 space-y-1.5 overflow-y-auto scrollbar-thin">
          {(data.nodes || []).map((node: KubeEdgeNode) => (
            <div key={`${node.cluster || ''}/${node.name}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 bg-secondary/30">
              <div className="flex items-center gap-2 min-w-0">
                {NODE_STATUS_ICONS[node.status] || <Server className="w-3.5 h-3.5 text-muted-foreground" />}
                <span className="text-sm truncate">{node.name}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {node.isEdge && (
                  <span className="text-xs text-blue-400">{t('kubeedge.edgeLabel')}</span>
                )}
                <StatusBadge color={node.status === 'Ready' ? 'green' : 'red'} variant="outline">{node.status}</StatusBadge>
              </div>
            </div>
          ))}
          {(data.nodes || []).length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">{t('kubeedge.noNodes')}</p>
          )}
        </div>
      </div>

      {/* Devices summary */}
      {(data.devices || []).length > 0 && (
        <div className="shrink-0 pt-1 border-t border-border">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1.5">
            {(data.devices || []).slice(0, MAX_VISIBLE_DEVICES).map((device: KubeEdgeDevice) => (
              <div key={`${device.cluster || ''}/${device.namespace}/${device.name}`} className="flex items-center gap-1.5">
                <span className={cn('w-1.5 h-1.5 rounded-full', device.status === 'Online' ? 'bg-green-400' : 'bg-red-400')} />
                <span className="text-xs text-muted-foreground truncate max-w-[120px]">{device.name}</span>
              </div>
            ))}
            {(data.devices || []).length > MAX_VISIBLE_DEVICES && (
              <span className="text-xs text-muted-foreground">
                {t('kubeedge.moreDevices', { count: (data.devices || []).length - MAX_VISIBLE_DEVICES })}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default KubeEdgeStatus

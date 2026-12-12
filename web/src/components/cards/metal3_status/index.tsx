import React from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, AlertTriangle, XCircle, Server, HardDrive, Power, ExternalLink } from 'lucide-react'
import { useCachedMetal3Status } from '../../../hooks/useCachedMetal3Status'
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

const STATE_CONFIG: Record<string, { color: 'green' | 'red' | 'yellow' | 'gray'; label?: string }> = {
  provisioned: { color: 'green' },
  available: { color: 'gray' },
  provisioning: { color: 'yellow' },
  deprovisioning: { color: 'yellow' },
  inspecting: { color: 'yellow' },
  registering: { color: 'yellow' },
  error: { color: 'red' },
}

/**
 * Metal3Status — bare-metal host monitoring card (console-marketplace#1322).
 * Shows BareMetalHost provisioning state, BMC power, and pool health with
 * the createCachedHook demo/live contract.
 */
export const Metal3Status: React.FC<CardComponentProps> = () => {
  const { t } = useTranslation('cards')
  const {
    data,
    isLoading,
    isRefreshing,
    isDemoFallback: isDemoData,
    isFailed,
    consecutiveFailures,
    lastRefresh,
  } = useCachedMetal3Status()

  const hasAnyData = data.hosts.length > 0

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
        <p className="text-sm text-red-400">{t('metal3.fetchError')}</p>
      </div>
    )
  }

  if (data.status === 'NotInstalled' && !isDemoData) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-muted-foreground gap-2 p-4" data-demo="false">
        <Server className="w-8 h-8 text-muted-foreground/40" />
        <p className="text-sm font-medium">{t('metal3.notDetected')}</p>
        <p className="text-xs text-center max-w-xs">{t('metal3.notDetectedHint')}</p>
      </div>
    )
  }

  const brandStatus = STATUS_CONFIG[data.status as keyof typeof STATUS_CONFIG] || STATUS_CONFIG.NotInstalled
  const isHealthy = data.status === 'Healthy'

  const provisionedCount = data.hosts.filter(h => h.provisioningState === 'provisioned').length
  const errorCount = data.hosts.filter(h => h.provisioningState === 'error').length

  return (
    <div className="flex flex-col h-full overflow-hidden gap-3 p-3" data-demo={isDemoData ? 'true' : 'false'} data-refreshing={isRefreshing ? 'true' : 'false'}>
      {/* Health badge */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className={cn('flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium', brandStatus.bg, brandStatus.color)}>
          {isHealthy ? <CheckCircle className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          {t(`metal3.status_${data.status}`, data.status)}
        </div>
        <div className="flex items-center gap-2">
          {isDemoData && <span className="demo-badge">{t('metal3.demo')}</span>}
          <a
            href="https://metal3.io/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground hover:text-foreground"
            aria-label={t('metal3.openDocs')}
          >
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>
      </div>

      {/* Metric tiles */}
      <StatGrid gap={3} className="shrink-0">
        <StatTile
          icon={<Server className="w-4 h-4 text-blue-400" />}
          label={t('metal3.totalHosts')}
          value={data.hosts.length}
          colorClass="text-blue-400"
          borderClass="border-blue-500/20"
        />
        <StatTile
          icon={<HardDrive className="w-4 h-4 text-green-400" />}
          label={t('metal3.provisioned')}
          value={provisionedCount}
          colorClass="text-green-400"
          borderClass="border-green-500/20"
        />
        <StatTile
          icon={<XCircle className="w-4 h-4 text-red-400" />}
          label={t('metal3.errors')}
          value={errorCount}
          colorClass="text-red-400"
          borderClass="border-red-500/20"
        />
      </StatGrid>

      {/* Host list */}
      <div className="flex-1 flex flex-col gap-1.5 overflow-hidden min-h-0">
        <p className="text-xs font-medium text-muted-foreground shrink-0">{t('metal3.bareMetalHosts')}</p>
        <div className="flex-1 space-y-1.5 overflow-y-auto scrollbar-thin">
          {(data.hosts || []).map((host) => (
            <div key={`${host.cluster || ''}/${host.namespace}/${host.name}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 bg-secondary/30">
              <div className="flex items-center gap-2 min-w-0">
                <Power className={cn('w-3.5 h-3.5 shrink-0', host.online ? 'text-green-400' : 'text-muted-foreground/50')} />
                <span className="text-sm truncate">{host.name}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-muted-foreground">{t('metal3.bmc')}: {host.bmcPowered === 'true' ? t('metal3.on') : t('metal3.off')}</span>
                <StatusBadge color={hostStateColor(host.provisioningState)} variant="outline">
                  {t(`metal3.state_${host.provisioningState}`, host.provisioningState)}
                </StatusBadge>
              </div>
            </div>
          ))}
          {(data.hosts || []).length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">{t('metal3.noHosts')}</p>
          )}
        </div>
      </div>
    </div>
  )
}

function hostStateColor(state: string): 'green' | 'red' | 'yellow' | 'gray' {
  return (STATE_CONFIG[state] || { color: 'gray' }).color
}

export default Metal3Status

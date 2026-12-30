import React from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, AlertTriangle, XCircle, Database, Clock, ShieldCheck, ExternalLink } from 'lucide-react'
import { useCachedVeleroBackupStatus } from '../../../hooks/useCachedVeleroBackupStatus'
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

const PHASE_STATUS_ICONS: Record<string, React.ReactNode> = {
  Completed: <CheckCircle className="w-3.5 h-3.5 text-green-400" />,
  Failed: <XCircle className="w-3.5 h-3.5 text-red-400" />,
  PartiallyFailed: <AlertTriangle className="w-3.5 h-3.5 text-yellow-400" />,
  InProgress: <Clock className="w-3.5 h-3.5 text-blue-400" />,
}

/**
 * VeleroBackup — backup and disaster-recovery monitoring card
 * (console#26707). Shows Backup CR phases with completion timestamps and
 * failure counts, and BackupStorageLocation health, with the
 * createCachedHook demo/live contract.
 */
export const VeleroBackup: React.FC<CardComponentProps> = () => {
  const { t } = useTranslation('cards')
  const {
    data,
    isLoading,
    isRefreshing,
    isDemoFallback: isDemoData,
    isFailed,
    consecutiveFailures,
    lastRefresh,
  } = useCachedVeleroBackupStatus()

  const hasAnyData = data.backups.length > 0 || data.locations.length > 0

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
        <p className="text-sm text-red-400">{t('veleroBackup.fetchError')}</p>
      </div>
    )
  }

  if (data.status === 'NotInstalled' && !isDemoData) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-muted-foreground gap-2 p-4" data-demo="false">
        <ShieldCheck className="w-8 h-8 text-muted-foreground/40" />
        <p className="text-sm font-medium">{t('veleroBackup.notDetected')}</p>
        <p className="text-xs text-center max-w-xs">{t('veleroBackup.notDetectedHint')}</p>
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
          {t(`veleroBackup.status_${data.status}`, data.status)}
        </div>
        <div className="flex items-center gap-2">
          {isDemoData && <span className="demo-badge">{t('veleroBackup.demo')}</span>}
          <a
            href="https://velero.io/docs"
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground hover:text-foreground"
            aria-label={t('veleroBackup.openDocs')}
          >
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>
      </div>

      {/* Metric tiles */}
      <StatGrid gap={3} className="shrink-0">
        <StatTile
          icon={<ShieldCheck className="w-4 h-4 text-green-400" />}
          label={t('veleroBackup.completed')}
          value={data.completedCount}
          colorClass="text-green-400"
          borderClass="border-green-500/20"
        />
        <StatTile
          icon={<XCircle className="w-4 h-4 text-red-400" />}
          label={t('veleroBackup.failed')}
          value={data.failedCount}
          colorClass="text-red-400"
          borderClass="border-red-500/20"
        />
        <StatTile
          icon={<Database className="w-4 h-4 text-blue-400" />}
          label={t('veleroBackup.locations')}
          value={data.locations.length}
          colorClass="text-blue-400"
          borderClass="border-blue-500/20"
        />
      </StatGrid>

      {/* Backup storage locations */}
      <div className="flex-1 flex flex-col gap-1.5 overflow-hidden min-h-0">
        <p className="text-xs font-medium text-muted-foreground shrink-0">{t('veleroBackup.locations')}</p>
        <div className="flex-1 space-y-1.5 overflow-y-auto scrollbar-thin">
          {(data.locations || []).map((loc) => (
            <div key={`${loc.cluster || ''}/${loc.namespace}/${loc.name}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 bg-secondary/30">
              <div className="flex items-center gap-2 min-w-0">
                <Database className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="text-sm truncate">{loc.name}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {loc.lastSynced && <span className="text-xs text-muted-foreground">{new Date(loc.lastSynced).toLocaleString()}</span>}
                <StatusBadge color={locationStatusColor(loc.phase)} variant="outline">{loc.phase}</StatusBadge>
              </div>
            </div>
          ))}
          {(data.locations || []).length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">{t('veleroBackup.noLocations')}</p>
          )}
        </div>
      </div>

      {/* Recent backups */}
      <div className="flex-1 flex flex-col gap-1.5 overflow-hidden min-h-0">
        <p className="text-xs font-medium text-muted-foreground shrink-0">{t('veleroBackup.recentBackups')}</p>
        <div className="flex-1 space-y-1.5 overflow-y-auto scrollbar-thin">
          {(data.backups || []).map((backup) => (
            <div key={`${backup.cluster || ''}/${backup.namespace}/${backup.name}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 bg-secondary/30">
              <div className="flex items-center gap-2 min-w-0">
                {PHASE_STATUS_ICONS[backup.phase] || <Clock className="w-3.5 h-3.5 text-muted-foreground" />}
                <span className="text-sm truncate">{backup.name}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {backup.errors > 0 && <span className="text-xs text-red-400">{t('veleroBackup.errorsCount', { count: backup.errors })}</span>}
                {backup.completedAt && <span className="text-xs text-muted-foreground truncate max-w-[120px]">{new Date(backup.completedAt).toLocaleDateString()}</span>}
                <StatusBadge color={phaseStatusColor(backup.phase)} variant="outline">{backup.phase}</StatusBadge>
              </div>
            </div>
          ))}
          {(data.backups || []).length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">{t('veleroBackup.noBackups')}</p>
          )}
        </div>
      </div>
    </div>
  )
}

function phaseStatusColor(phase: string): 'green' | 'red' | 'yellow' | 'gray' {
  if (phase === 'Completed') return 'green'
  if (phase === 'Failed') return 'red'
  if (phase === 'PartiallyFailed' || phase === 'Deleting') return 'yellow'
  return 'gray'
}

function locationStatusColor(phase: string): 'green' | 'red' | 'yellow' | 'gray' {
  if (phase === 'Available') return 'green'
  if (phase === 'Unavailable') return 'red'
  return 'gray'
}

export default VeleroBackup

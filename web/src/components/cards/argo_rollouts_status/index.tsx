import React from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, AlertTriangle, XCircle, Rocket, FlaskConical, Layers, ExternalLink } from 'lucide-react'
import { useCachedArgoRolloutsStatus } from '../../../hooks/useCachedArgoRolloutsStatus'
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

const ANALYSIS_STATUS_ICONS: Record<string, React.ReactNode> = {
  Successful: <CheckCircle className="w-3.5 h-3.5 text-green-400" />,
  Failed: <XCircle className="w-3.5 h-3.5 text-red-400" />,
  Error: <XCircle className="w-3.5 h-3.5 text-red-400" />,
  False: <XCircle className="w-3.5 h-3.5 text-red-400" />,
}

/**
 * ArgoRolloutsStatus — progressive delivery monitoring card
 * (console-marketplace#1552). Shows rollout phases with strategy and step
 * progress, analysis run verdicts, and experiment counts with the
 * createCachedHook demo/live contract.
 */
export const ArgoRolloutsStatus: React.FC<CardComponentProps> = () => {
  const { t } = useTranslation('cards')
  const {
    data,
    isLoading,
    isRefreshing,
    isDemoFallback: isDemoData,
    isFailed,
    consecutiveFailures,
    lastRefresh,
  } = useCachedArgoRolloutsStatus()

  const hasAnyData =
    data.rollouts.length > 0 || data.analysisRuns.length > 0 || data.experiments > 0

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
        <p className="text-sm text-red-400">{t('argoRollouts.fetchError')}</p>
      </div>
    )
  }

  if (data.status === 'NotInstalled' && !isDemoData) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-muted-foreground gap-2 p-4" data-demo="false">
        <Rocket className="w-8 h-8 text-muted-foreground/40" />
        <p className="text-sm font-medium">{t('argoRollouts.notDetected')}</p>
        <p className="text-xs text-center max-w-xs">{t('argoRollouts.notDetectedHint')}</p>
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
          {t(`argoRollouts.status_${data.status}`, data.status)}
        </div>
        <div className="flex items-center gap-2">
          {isDemoData && <span className="demo-badge">{t('argoRollouts.demo')}</span>}
          <a
            href="https://argoproj.github.io/rollouts"
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground hover:text-foreground"
            aria-label={t('argoRollouts.openDocs')}
          >
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>
      </div>

      {/* Metric tiles */}
      <StatGrid gap={3} className="shrink-0">
        <StatTile
          icon={<Rocket className="w-4 h-4 text-blue-400" />}
          label={t('argoRollouts.rollouts')}
          value={data.rollouts.length}
          colorClass="text-blue-400"
          borderClass="border-blue-500/20"
        />
        <StatTile
          icon={<FlaskConical className="w-4 h-4 text-purple-400" />}
          label={t('argoRollouts.analysisRuns')}
          value={data.analysisRuns.length}
          colorClass="text-purple-400"
          borderClass="border-purple-500/20"
        />
        <StatTile
          icon={<Layers className="w-4 h-4 text-cyan-400" />}
          label={t('argoRollouts.experiments')}
          value={data.experiments}
          colorClass="text-cyan-400"
          borderClass="border-cyan-500/20"
        />
      </StatGrid>

      {/* Rollouts list */}
      <div className="flex-1 flex flex-col gap-1.5 overflow-hidden min-h-0">
        <p className="text-xs font-medium text-muted-foreground shrink-0">{t('argoRollouts.rollouts')}</p>
        <div className="flex-1 space-y-1.5 overflow-y-auto scrollbar-thin">
          {(data.rollouts || []).map((rollout) => (
            <div key={`${rollout.cluster || ''}/${rollout.namespace}/${rollout.name}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 bg-secondary/30">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm truncate">{rollout.name}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-muted-foreground">{rollout.strategy}</span>
                {rollout.totalSteps > 0 && (
                  <span className="text-xs text-muted-foreground">
                    {t('argoRollouts.stepProgress', { current: rollout.currentStep, total: rollout.totalSteps })}
                  </span>
                )}
                <StatusBadge color={rolloutStatusColor(rollout.status)} variant="outline">{rollout.status}</StatusBadge>
              </div>
            </div>
          ))}
          {(data.rollouts || []).length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">{t('argoRollouts.noRollouts')}</p>
          )}
        </div>
      </div>
    </div>
  )
}

function rolloutStatusColor(status: string): 'green' | 'red' | 'yellow' | 'gray' {
  if (status === 'True' || status === 'Healthy') return 'green'
  if (status === 'False' || status === 'Degraded' || status === 'Error') return 'red'
  if (status === 'Progressing' || status === 'Paused') return 'yellow'
  return 'gray'
}

export default ArgoRolloutsStatus

import { AlertCircle, Play, Clock } from 'lucide-react'
import { useMissions } from '../../../hooks/useMissions'
import { useClusters } from '../../../hooks/useMCP'
import { useCachedPodIssues, useCachedDeploymentIssues } from '../../../hooks/useCachedData'
import { useGlobalFilters } from '../../../hooks/useGlobalFilters'
import { useDrillDownActions } from '../../../hooks/useDrillDown'
import { cn } from '../../../lib/cn'
import { StatGrid } from '../../ui/StatGrid'
import { useApiKeyCheck, ApiKeyPromptModal } from './shared'
import type { ConsoleMissionCardProps } from './shared'
import { useCardLoadingState } from '../CardDataContext'
import { useTranslation } from 'react-i18next'
import { HorseshoeGauge } from '../llmd/shared/HorseshoeGauge'
import { getClusterHealthState, summarizeClusterHealth } from '../../clusters/utils'

// Card 3: Cluster Health Check - Overall health assessment
export function ConsoleHealthCheckCard(_props: ConsoleMissionCardProps) {
  const { t } = useTranslation()
  const { startMission, missions } = useMissions()
  const { deduplicatedClusters: allClusters, isLoading, isRefreshing } = useClusters()
  const {
    issues: allPodIssues,
    isRefreshing: podsRefreshing,
    isDemoFallback: podsDemoFallback,
    isFailed: podsFailed,
    consecutiveFailures: podsFailures,
    lastRefresh: podsLastRefresh,
  } = useCachedPodIssues()
  const {
    issues: allDeploymentIssues,
    isRefreshing: deploysRefreshing,
    isDemoFallback: deploysDemoFallback,
    isFailed: deploysFailed,
    consecutiveFailures: deploysFailures,
    lastRefresh: deploysLastRefresh,
  } = useCachedDeploymentIssues()
  const { selectedClusters, isAllClustersSelected, customFilter } = useGlobalFilters()
  const { drillToAllClusters, drillToCluster, drillToPod } = useDrillDownActions()
  const { showKeyPrompt, checkKeyAndRun, goToSettings, dismissPrompt } = useApiKeyCheck()

  // Report loading state to CardWrapper for skeleton/refresh behavior
  const hasData = allClusters.length > 0
  useCardLoadingState({
    isLoading: isLoading && !hasData,
    isRefreshing: isRefreshing || podsRefreshing || deploysRefreshing,
    hasAnyData: allClusters.length > 0,
    isDemoData: podsDemoFallback || deploysDemoFallback,
    isFailed: podsFailed || deploysFailed,
    consecutiveFailures: Math.max(podsFailures, deploysFailures),
    lastRefresh: Math.max(podsLastRefresh || 0, deploysLastRefresh || 0) || null })

  // Filter clusters by global filter
  const clusters = (() => {
    let result = allClusters

    // Apply global cluster filter
    if (!isAllClustersSelected) {
      result = result.filter(c => selectedClusters.includes(c.name))
    }

    // Apply global custom text filter
    if (customFilter.trim()) {
      const query = customFilter.toLowerCase()
      result = result.filter(c => c.name.toLowerCase().includes(query))
    }

    return result
  })()

  // Filter issues by global filter
  const podIssues = (() => {
    let result = allPodIssues

    if (!isAllClustersSelected) {
      result = result.filter(p => !p.cluster || selectedClusters.includes(p.cluster))
    }

    return result
  })()

  const deploymentIssues = (() => {
    let result = allDeploymentIssues

    if (!isAllClustersSelected) {
      result = result.filter(d => !d.cluster || selectedClusters.includes(d.cluster))
    }

    return result
  })()

  const clusterSummary = summarizeClusterHealth(clusters)
  const healthyClusters = clusterSummary.healthy
  const unhealthyClusters = clusterSummary.unhealthy
  const unreachableClusters = clusterSummary.unreachable

  const totalNodes = clusters.reduce((sum, c) => sum + (c.nodeCount || 0), 0)
  const totalPods = clusters.reduce((sum, c) => sum + (c.podCount || 0), 0)
  const totalIssues = podIssues.length + deploymentIssues.length

  const runningHealthMission = missions.find(m => m.type === 'troubleshoot' && m.status === 'running')

  const doStartHealthCheck = () => {
    startMission({
      title: t('healthCheck.missionTitle'),
      description: t('healthCheck.missionDescription'),
      type: 'troubleshoot',
      initialPrompt: `Please perform a comprehensive health check of my Kubernetes infrastructure.

Cluster Overview:
- Total clusters: ${clusters.length}
- Healthy: ${healthyClusters}
- Unhealthy: ${unhealthyClusters}
- Offline: ${unreachableClusters}

Resource Summary:
- Total nodes: ${totalNodes}
- Total pods: ${totalPods}
- Known issues: ${totalIssues}

Clusters by status:
${clusters.map(c => {
  const state = getClusterHealthState(c)
  const statusLabel = state === 'unreachable' ? '✗ offline' : state === 'healthy' ? '✓ healthy' : state === 'unhealthy' ? '⚠ unhealthy' : `… ${state}`
  return `- ${c.name}: ${statusLabel} (${c.nodeCount || 0} nodes, ${c.podCount || 0} pods)`
}).join('\n')}

Please provide:
1. Overall infrastructure health score (1-10)
2. Critical issues requiring immediate attention
3. Resource utilization analysis
4. Recommendations for improving reliability
5. Cost optimization opportunities
6. Security posture assessment`,
      context: {
        clusters: clusters.map(c => ({
          name: c.name,
          healthy: c.healthy,
          reachable: c.reachable,
          nodeCount: c.nodeCount,
          podCount: c.podCount,
          cpuCores: c.cpuCores,
          memoryGB: c.memoryGB })),
        totalIssues } })
  }

  const handleStartHealthCheck = () => checkKeyAndRun(doStartHealthCheck)

  // Health percentage mirrors the visible healthy/total cluster counts.
  const healthScore = clusters.length > 0
    ? Math.round((healthyClusters / clusters.length) * 100)
    : 0

  // Gauge size tuned so the card + stats + issues + button all fit the
  // standard card height (see #6461). Previously size=120 plus mb-4 spacing
  // on every row pushed the action button off the bottom of the card.
  const HEALTH_GAUGE_SIZE_PX = 100

  return (
    <div className="h-full flex flex-col relative">
      {/* API Key Prompt Modal */}
      <ApiKeyPromptModal
        isOpen={showKeyPrompt}
        onDismiss={dismissPrompt}
        onGoToSettings={goToSettings}
      />

      {/* Health Score — horseshoe gauge.
          semantic="health" inverts the threshold colors so 100% is green,
          not red (#6461). Utilization gauges still use the default. */}
      <div className="flex items-center justify-center mb-2">
        <HorseshoeGauge
          value={healthScore}
          maxValue={100}
          label={t('healthCheck.health')}
          size={HEALTH_GAUGE_SIZE_PX}
          semantic="health"
        />
      </div>

      {/* Quick Stats */}
      <StatGrid cols={3} gap={2} className="mb-2 text-center">
        <div
          role={healthyClusters > 0 ? 'button' : undefined}
          tabIndex={healthyClusters > 0 ? 0 : undefined}
          onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }}
          className={cn(
            "p-2 rounded bg-green-500/10",
            healthyClusters > 0 && "cursor-pointer hover:bg-green-500/20 transition-colors"
          )}
          onClick={() => healthyClusters > 0 && drillToAllClusters('healthy')}
          title={t('healthCheck.healthyClusterTooltip', { count: healthyClusters })}
        >
          <div className="text-lg font-bold text-status-success">{healthyClusters}</div>
          <div className="text-2xs text-muted-foreground">{t('common.healthy')}</div>
        </div>
        <div
          role={unhealthyClusters > 0 ? 'button' : undefined}
          tabIndex={unhealthyClusters > 0 ? 0 : undefined}
          onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }}
          className={cn(
            "p-2 rounded bg-red-500/10",
            unhealthyClusters > 0 && "cursor-pointer hover:bg-red-500/20 transition-colors"
          )}
          onClick={() => unhealthyClusters > 0 && drillToAllClusters('unhealthy')}
          title={t('healthCheck.unhealthyClusterTooltip', { count: unhealthyClusters })}
        >
          <div className="text-lg font-bold text-status-error">{unhealthyClusters}</div>
          <div className="text-2xs text-muted-foreground">{t('common.unhealthy')}</div>
        </div>
        <div
          role={unreachableClusters > 0 ? 'button' : undefined}
          tabIndex={unreachableClusters > 0 ? 0 : undefined}
          onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }}
          className={cn(
            "p-2 rounded bg-yellow-500/10",
            unreachableClusters > 0 && "cursor-pointer hover:bg-yellow-500/20 transition-colors"
          )}
          onClick={() => {
            const unreachableCluster = clusters.find(c => getClusterHealthState(c) === 'unreachable')
            if (unreachableCluster) drillToCluster(unreachableCluster.name)
          }}
          title={t('healthCheck.offlineClusterTooltip', { count: unreachableClusters })}
        >
          <div className="text-lg font-bold text-yellow-400">{unreachableClusters}</div>
          <div className="text-2xs text-muted-foreground">{t('common.offline')}</div>
        </div>
      </StatGrid>

      {/* Issues Summary */}
      {totalIssues > 0 && (
        <div
          role={podIssues[0]?.cluster ? 'button' : undefined}
          tabIndex={podIssues[0]?.cluster ? 0 : undefined}
          onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }}
          className={cn("mb-2 p-2 rounded bg-red-500/10 border border-red-500/20", podIssues[0]?.cluster && "cursor-pointer hover:bg-red-500/20 transition-colors")}
          onClick={() => {
            if (podIssues.length > 0 && podIssues[0]?.cluster) {
              drillToPod(podIssues[0].cluster, podIssues[0].namespace, podIssues[0].name)
            }
          }}
          title={t('healthCheck.issuesTooltip', { count: totalIssues })}
        >
          <div className="flex items-center gap-2 text-xs text-status-error">
            <AlertCircle className="w-3 h-3" />
            {t('healthCheck.issuesDetected', { count: totalIssues })}
          </div>
        </div>
      )}

      {/* Action Button */}
      <button
        onClick={handleStartHealthCheck}
        disabled={!!runningHealthMission}
        className={cn(
          'w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg font-medium text-sm transition-all mt-auto',
          runningHealthMission
            ? 'bg-green-500/20 text-status-success cursor-wait'
            : 'bg-green-500/20 hover:bg-green-500/30 text-status-success'
        )}
      >
        {runningHealthMission ? (
          <>
            <Clock className="w-4 h-4 animate-pulse" />
            {t('healthCheck.analyzing')}
          </>
        ) : (
          <>
            <Play className="w-4 h-4" />
            {t('healthCheck.fullHealthCheck')}
          </>
        )}
      </button>
    </div>
  )
}
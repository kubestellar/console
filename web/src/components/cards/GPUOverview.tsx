import { useState, useMemo } from 'react'
import { useClusters } from '../../hooks/useMCP'
import { useCachedGPUNodes } from '../../hooks/useCachedData'
import { useGlobalFilters } from '../../hooks/useGlobalFilters'
import { useDrillDownActions } from '../../hooks/useDrillDown'
import { Skeleton } from '../ui/Skeleton'
import { StatGrid } from '../ui/StatGrid'
import { useCardData, commonComparators } from '../../lib/cards/cardHooks'
import { CardControlsRow, CardSearchInput } from '../../lib/cards/CardComponents'
import { useCardLoadingState } from './CardDataContext'
import { Activity } from 'lucide-react'
import { ClusterStatusDot } from '../ui/ClusterStatusBadge'
import { useTranslation } from 'react-i18next'
import { useDemoMode } from '../../hooks/useDemoMode'

interface GPUOverviewProps {
  config?: Record<string, unknown>
}

type SortByOption = 'count' | 'name'

const SORT_OPTIONS = [
  { value: 'count' as const, label: 'Count' },
  { value: 'name' as const, label: 'Name' },
]

export function GPUOverview({ config: _config }: GPUOverviewProps) {
  const { t } = useTranslation(['cards', 'common'])
  const {
    nodes: rawNodes,
    isLoading: hookLoading,
    isRefreshing,
    isDemoFallback,
    isFailed,
    consecutiveFailures,
    lastRefresh } = useCachedGPUNodes()
  const { deduplicatedClusters: clusters } = useClusters()
  const { isDemoMode } = useDemoMode()

  const { selectedClusters, isAllClustersSelected } = useGlobalFilters()

  // Report state to CardWrapper for refresh animation
  const hasData = rawNodes.length > 0
  const { showSkeleton } = useCardLoadingState({
    isLoading: hookLoading && !hasData,
    isRefreshing,
    hasAnyData: hasData,
    isDemoData: isDemoMode || isDemoFallback,
    isFailed,
    consecutiveFailures,
    lastRefresh })
  const isLoading = showSkeleton
  const { drillToResources } = useDrillDownActions()

  const [selectedGpuType, setSelectedGpuType] = useState<string>('all')

  // Use useCardData for filtering and sort state management
  const {
    items: filteredNodes,
    filters,
    sorting,
    containerRef,
    containerStyle } = useCardData(rawNodes, {
    filter: {
      searchFields: ['gpuType' as keyof typeof rawNodes[number]],
      clusterField: 'cluster' as keyof typeof rawNodes[number],
      storageKey: 'gpu-overview' },
    sort: {
      defaultField: 'count' as SortByOption,
      defaultDirection: 'desc',
      comparators: {
        count: commonComparators.number('gpuCount' as keyof typeof rawNodes[number]),
        name: commonComparators.string('gpuType' as keyof typeof rawNodes[number]) } as Record<SortByOption, (a: typeof rawNodes[number], b: typeof rawNodes[number]) => number> },
    defaultLimit: 'unlimited' })

  // Get all unique GPU types for filter dropdown (from raw data)
  const allGpuTypes = useMemo(() => {
    const types = new Set<string>()
    rawNodes.forEach(n => types.add(n.gpuType))
    return Array.from(types).sort()
  }, [rawNodes])

  // Check if any selected clusters are reachable
  const filteredClusters = useMemo(() => {
    if (isAllClustersSelected) return clusters
    return clusters.filter(c => selectedClusters.includes(c.name))
  }, [clusters, isAllClustersSelected, selectedClusters])

  const hasReachableClusters = filteredClusters.some(c => c.reachable !== false) || (isDemoMode || isDemoFallback)

  // Apply GPU type filter on top of useCardData filtered nodes
  // Also filter out nodes from unreachable clusters
  const nodes = useMemo(() => {
    const unreachableClusterNames = new Set(
      filteredClusters
        .filter(c => c.reachable === false || (c.nodeCount === undefined && c.reachable !== true))
        .map(c => c.name),
    )

    let result = filteredNodes.filter(n => !unreachableClusterNames.has(n.cluster))
    if (selectedGpuType !== 'all') {
      result = result.filter(n => n.gpuType === selectedGpuType)
    }
    return result
  }, [filteredClusters, filteredNodes, selectedGpuType])

  if (isLoading && hasReachableClusters) {
    return (
      <div className="h-full flex flex-col min-h-card">
        <div className="flex flex-wrap items-center justify-between gap-y-2 mb-4">
          <Skeleton variant="text" width={100} height={16} />
          <Skeleton variant="rounded" width={80} height={28} />
        </div>
        <div className="flex justify-center mb-4">
          <Skeleton variant="circular" width={128} height={128} />
        </div>
        <StatGrid cols={3} gap={2} className="mb-4">
          {[1, 2, 3].map(i => (
            <Skeleton key={i} variant="rounded" height={50} />
          ))}
        </StatGrid>
      </div>
    )
  }

  // No reachable clusters
  if (!hasReachableClusters) {
    return (
      <div className="h-full flex flex-col">
        <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
          {t('gpuOverview.noReachableClusters')}
        </div>
      </div>
    )
  }

  const totalGPUs = (nodes || []).reduce((sum, n) => sum + (n.gpuCount || 0), 0)

  // The card's own filters can hide every GPU. Keep the controls then, so they can be cleared.
  const hasActiveFilter = !!filters.search || filters.localClusterFilter.length > 0 || selectedGpuType !== 'all'
  const isFilteredEmpty = totalGPUs === 0 && hasActiveFilter && rawNodes.some(n => n.gpuCount > 0)

  // Empty state when clusters are reachable but have no GPU resources
  if (!isLoading && totalGPUs === 0 && !isFilteredEmpty) {
    return (
      <div className="h-full flex flex-col content-loaded">
        <div className="flex items-center justify-end mb-3">
        </div>
        <div className="flex-1 flex flex-col items-center justify-center text-center">
          <div className="w-12 h-12 rounded-full bg-secondary flex items-center justify-center mb-3">
            <Activity className="w-6 h-6 text-muted-foreground" />
          </div>
          <p className="text-foreground font-medium">{t('gpuOverview.noGPUData')}</p>
          <p className="text-sm text-muted-foreground">{t('gpuOverview.gpuMetricsNotAvailable')}</p>
        </div>
      </div>
    )
  }
  const allocatedGPUs = (nodes || []).reduce((sum, n) => sum + Math.max(n.gpuAllocated || 0, 0), 0)
  const gpuUtilization = totalGPUs > 0 ? (allocatedGPUs / totalGPUs) * 100 : 0

  // Group by type and sort
  const gpuTypesMap = nodes.reduce((acc, n) => {
    if (!acc[n.gpuType]) acc[n.gpuType] = 0
    acc[n.gpuType] += n.gpuCount
    return acc
  }, {} as Record<string, number>)

  const sortedGpuTypes = Object.entries(gpuTypesMap).sort((a, b) => {
    const compare = sorting.sortBy === 'count'
      ? a[1] - b[1]
      : a[0].localeCompare(b[0])
    return sorting.sortDirection === 'asc' ? compare : -compare
  })

  const clusterCount = new Set(nodes.map(n => n.cluster)).size

  // Calculate cluster health stats
  const healthyClusters = filteredClusters.filter(c => c.healthy && c.reachable !== false).length
  const degradedClusters = filteredClusters.filter(c => !c.healthy && c.reachable !== false).length
  const offlineClusters = filteredClusters.filter(c => c.reachable === false).length

  return (
    <div className="h-full flex flex-col content-loaded">
      {/* Health Indicator */}
      {filteredClusters.length > 0 && (
        <div className="flex items-center gap-2 mb-3 px-2 py-1.5 bg-secondary/30 rounded-lg">
          <Activity className="w-3 h-3 text-muted-foreground" />
          <span className="text-xs text-muted-foreground">{t('gpuOverview.clusterHealth')}:</span>
          {healthyClusters > 0 && (
            <span className="flex items-center gap-1 text-xs">
              <ClusterStatusDot state="healthy" size="sm" />
              <span className="text-green-400">{t('gpuOverview.healthyCount', { count: healthyClusters })}</span>
            </span>
          )}
          {degradedClusters > 0 && (
            <span className="flex items-center gap-1 text-xs">
              <ClusterStatusDot state="degraded" size="sm" />
              <span className="text-orange-400">{t('gpuOverview.degradedCount', { count: degradedClusters })}</span>
            </span>
          )}
          {offlineClusters > 0 && (
            <span className="flex items-center gap-1 text-xs">
              <ClusterStatusDot state="unreachable-timeout" size="sm" />
              <span className="text-yellow-400">{t('gpuOverview.offlineCount', { count: offlineClusters })}</span>
            </span>
          )}
        </div>
      )}
      {/* Header */}
      <div className="flex items-center justify-end mb-3">
        <CardControlsRow
          clusterIndicator={
            filters.localClusterFilter.length > 0
              ? { selectedCount: filters.localClusterFilter.length, totalCount: filters.availableClusters.length }
              : undefined
          }
          clusterFilter={
            filters.availableClusters.length >= 1
              ? {
                  availableClusters: filters.availableClusters,
                  selectedClusters: filters.localClusterFilter,
                  onToggle: filters.toggleClusterFilter,
                  onClear: filters.clearClusterFilter,
                  isOpen: filters.showClusterFilter,
                  setIsOpen: filters.setShowClusterFilter,
                  containerRef: filters.clusterFilterRef,
                  minClusters: 1 }
              : undefined
          }
          cardControls={{
            limit: 'unlimited',
            onLimitChange: () => {},
            sortBy: sorting.sortBy,
            sortOptions: SORT_OPTIONS,
            onSortChange: (v) => sorting.setSortBy(v as SortByOption),
            sortDirection: sorting.sortDirection,
            onSortDirectionChange: sorting.setSortDirection }}
          className="mb-0"
        />
      </div>

      {/* Search */}
      <CardSearchInput
        value={filters.search}
        onChange={filters.setSearch}
        placeholder={t('common:common.searchGPUTypes')}
        className="mb-3"
      />

      {/* GPU Type Filter */}
      {allGpuTypes.length > 1 && (
        <select
          value={selectedGpuType}
          onChange={(e) => setSelectedGpuType(e.target.value)}
          className="w-full px-3 py-1.5 rounded-lg bg-secondary border border-border text-sm text-foreground mb-3"
        >
          <option value="all">{t('gpuOverview.allGPUTypes')}</option>
          {allGpuTypes.map(type => (
            <option key={type} value={type}>{type}</option>
          ))}
        </select>
      )}

      {isFilteredEmpty ? (
        <div className="flex-1 flex items-center justify-center text-center text-sm text-muted-foreground">
          {t('gpuOverview.noMatchingGPUs')}
        </div>
      ) : (
      <>
      {/* Main gauge */}
      <div className="flex justify-center mb-4" title={t('gpuOverview.gaugeTooltip', { allocated: allocatedGPUs, total: totalGPUs, percent: gpuUtilization.toFixed(0) })}>
        <div className="relative w-32 h-32 cursor-default">
          <svg className="w-32 h-32 transform -rotate-90">
            <circle
              cx="64"
              cy="64"
              r="56"
              fill="none"
              stroke="currentColor"
              strokeWidth="8"
              className="text-secondary"
            />
            <circle
              cx="64"
              cy="64"
              r="56"
              fill="none"
              stroke="currentColor"
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={`${gpuUtilization * 3.52} 352`}
              className={`${
                gpuUtilization > 80 ? 'text-red-500' :
                gpuUtilization > 50 ? 'text-yellow-500' :
                'text-green-500'
              }`}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-2xl font-bold text-foreground">{gpuUtilization.toFixed(0)}%</span>
            <span className="text-xs text-muted-foreground">{t('gpuOverview.utilized')}</span>
          </div>
        </div>
      </div>

      {/* Stats */}
      <StatGrid cols={3} gap={2} className="mb-4">
        <button
          type="button"
          className={`text-center ${totalGPUs > 0 ? 'cursor-pointer hover:bg-secondary/50 rounded-lg' : 'cursor-default'} transition-colors p-1`}
          onClick={() => totalGPUs > 0 && drillToResources()}
          disabled={totalGPUs === 0}
          title={totalGPUs > 0 ? t('gpuOverview.totalGPUsTitle', { count: totalGPUs }) : t('gpuOverview.noGPUsAvailable')}
        >
          <p className="text-lg font-bold text-foreground">{totalGPUs}</p>
          <p className="text-xs text-muted-foreground">{t('gpuOverview.totalGPUs')}</p>
        </button>
        <button
          type="button"
          className={`text-center ${allocatedGPUs > 0 ? 'cursor-pointer hover:bg-secondary/50 rounded-lg' : 'cursor-default'} transition-colors p-1`}
          onClick={() => allocatedGPUs > 0 && drillToResources()}
          disabled={allocatedGPUs === 0}
          title={allocatedGPUs > 0 ? t('gpuOverview.allocatedGPUsTitle', { count: allocatedGPUs }) : t('gpuOverview.noGPUsAllocated')}
        >
          <p className="text-lg font-bold text-purple-400">{allocatedGPUs}</p>
          <p className="text-xs text-muted-foreground">{t('common:common.allocated')}</p>
        </button>
        <button
          type="button"
          className={`text-center ${clusterCount > 0 ? 'cursor-pointer hover:bg-secondary/50 rounded-lg' : 'cursor-default'} transition-colors p-1`}
          onClick={() => clusterCount > 0 && drillToResources()}
          disabled={clusterCount === 0}
          title={clusterCount > 0 ? t('gpuOverview.clustersWithGPUsTitle', { count: clusterCount }) : t('gpuOverview.noClustersWithGPUs')}
        >
          <p className="text-lg font-bold text-green-400">{clusterCount}</p>
          <p className="text-xs text-muted-foreground">{t('common:common.clusters')}</p>
        </button>
      </StatGrid>

      {/* GPU Types */}
      {sortedGpuTypes.length > 0 && (
        <div className="flex-1">
          <p className="text-xs text-muted-foreground mb-2">{t('gpuOverview.gpuTypes')}</p>
          <div ref={containerRef} className="space-y-1" style={containerStyle}>
            {sortedGpuTypes.map(([type, count]) => (
              <button
                key={type}
                type="button"
                className="flex w-full flex-wrap items-center justify-between gap-y-2 text-sm cursor-pointer hover:bg-secondary/50 rounded px-1 transition-colors"
                onClick={() => drillToResources()}
                title={t('gpuOverview.gpuTypeRowTitle', { count, type })}
              >
                <span className="text-foreground">{type}</span>
                <span className="text-muted-foreground">{count}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      </>
      )}
    </div>
  )
}

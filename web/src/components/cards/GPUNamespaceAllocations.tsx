import { useMemo } from 'react'
import { Box, ChevronRight, Server } from 'lucide-react'
import { useCachedGPUNodes, useCachedAllPods } from '../../hooks/useCachedData'
import { useDrillDownActions } from '../../hooks/useDrillDown'
import { ClusterBadge } from '../ui/ClusterBadge'
import { StatusBadge } from '../ui/StatusBadge'
import { CardClusterFilter, CardSearchInput } from '../../lib/cards/CardComponents'
import { useLocalClusterFilter } from '../../lib/cards/cardFilters'
import { useGlobalFilters } from '../../hooks/useGlobalFilters'
import { useClusters } from '../../hooks/mcp/clusters'
import { RefreshIndicator } from '../ui/RefreshIndicator'
import { CardControls } from '../ui/CardControls'
import { Pagination } from '../ui/Pagination'
import { Skeleton } from '../ui/Skeleton'
import { useCardData, commonComparators } from '../../lib/cards/cardHooks'
import { useCardLoadingState } from './CardDataContext'
import { DynamicCardErrorBoundary } from './DynamicCardErrorBoundary'
import { useTranslation } from 'react-i18next'
import { hasGPUResourceRequest, normalizeClusterName } from '../../lib/gpu'

interface GPUNamespaceAllocationsProps {
  config?: Record<string, unknown>
}

type SortByOption = 'gpuCount' | 'namespace' | 'podCount'

const SORT_OPTIONS = [
  { value: 'gpuCount' as const, label: 'GPUs' },
  { value: 'namespace' as const, label: 'Namespace' },
  { value: 'podCount' as const, label: 'Pods' },
]

interface NamespaceGPUAllocation {
  namespace: string
  gpuRequested: number
  podCount: number
  clusters: string[]
}

const NAMESPACE_SORT_COMPARATORS: Record<SortByOption, (a: NamespaceGPUAllocation, b: NamespaceGPUAllocation) => number> = {
  gpuCount: (a, b) => a.gpuRequested - b.gpuRequested,
  namespace: commonComparators.string<NamespaceGPUAllocation>('namespace'),
  podCount: (a, b) => a.podCount - b.podCount }

// #6216: wrapped at the bottom of the file in DynamicCardErrorBoundary so
// a runtime error in the 274-line component doesn't crash the dashboard.
function GPUNamespaceAllocationsInternal({ config: _config }: GPUNamespaceAllocationsProps) {
  const { t } = useTranslation(['cards', 'common'])
  // #6217: destructure lastRefresh from both hooks to power a freshness
  // indicator. Use the OLDER of the two timestamps so the indicator
  // reflects the staler half of the data the user is looking at.
  const { nodes: gpuNodes, isLoading: gpuLoading, isRefreshing: gpuRefreshing, isDemoFallback: gpuNodesDemoFallback, isFailed: gpuFailed, consecutiveFailures: gpuFailures, lastRefresh: gpuLastRefresh } = useCachedGPUNodes()
  const { pods: allPods, isLoading: podsLoading, isRefreshing: podsRefreshing, isDemoFallback: podsDemoFallback, isFailed: podsFailed, consecutiveFailures: podsFailures, lastRefresh: podsLastRefresh } = useCachedAllPods()
  const { drillToGPUNamespace } = useDrillDownActions()
  const { filterByCluster, selectedClusters, isAllClustersSelected } = useGlobalFilters()
  const { deduplicatedClusters } = useClusters()
  // Card-local cluster selection. It must live here, before the allocation memo,
  // because the memo groups pods and the selection has to narrow them first.
  const {
    localClusterFilter,
    toggleClusterFilter,
    clearClusterFilter,
    showClusterFilter,
    setShowClusterFilter,
    clusterFilterRef } = useLocalClusterFilter({ storageKey: 'gpu-namespace-allocations' })

  // Cluster choices for the card's dropdown, limited to the global cluster scope
  const availableClusters = useMemo(() => {
    const clusters = deduplicatedClusters || []
    if (isAllClustersSelected) return clusters
    return clusters.filter(c => selectedClusters.includes(c.name))
  }, [isAllClustersSelected, deduplicatedClusters, selectedClusters])

  // Combine all isDemoFallback values from cached hooks
  const isDemoData = gpuNodesDemoFallback || podsDemoFallback

  const isLoading = (gpuLoading && gpuNodes.length === 0) || (podsLoading && allPods.length === 0)

  const hasData = gpuNodes.length > 0 || allPods.length > 0
  useCardLoadingState({
    isLoading: (gpuLoading || podsLoading) && !hasData,
    isRefreshing: gpuRefreshing || podsRefreshing,
    hasAnyData: hasData,
    isDemoData,
    isFailed: gpuFailed || podsFailed,
    consecutiveFailures: Math.max(gpuFailures, podsFailures) })

  // Compute per-namespace GPU allocations
  const namespaceAllocations = useMemo(() => {
    const gpuNodeKeys = new Set(
      gpuNodes.map(node => `${normalizeClusterName(node.cluster || '')}:${node.name}`)
    )

    // Narrow the pods to the global cluster scope and the card-local selection
    // BEFORE grouping, so gpuRequested, podCount and clusters all reflect it.
    const scopedPods = filterByCluster(allPods).filter(pod =>
      localClusterFilter.length === 0 || (!!pod.cluster && localClusterFilter.includes(pod.cluster))
    )

    // Filter to GPU pods
    const gpuPods = scopedPods.filter(pod => {
      if (!pod.cluster) return false
      if (hasGPUResourceRequest(pod.containers)) return true
      if (pod.node) {
        const podKey = `${normalizeClusterName(pod.cluster)}:${pod.node}`
        if (gpuNodeKeys.has(podKey)) return true
      }
      return false
    })

    // Group by namespace
    const nsMap = new Map<string, { gpuRequested: number; podCount: number; clusters: Set<string> }>()
    for (const pod of gpuPods) {
      const ns = pod.namespace || 'default'
      const existing = nsMap.get(ns) || { gpuRequested: 0, podCount: 0, clusters: new Set<string>() }

      const podGPUs = pod.containers?.reduce((sum, c) => sum + (c.gpuRequested ?? 0), 0) ?? 0
      existing.gpuRequested += podGPUs
      existing.podCount += 1
      if (pod.cluster) existing.clusters.add(pod.cluster)

      nsMap.set(ns, existing)
    }

    return Array.from(nsMap.entries()).map(([namespace, data]) => ({
      namespace,
      gpuRequested: data.gpuRequested,
      podCount: data.podCount,
      clusters: Array.from(data.clusters) }))
  }, [allPods, gpuNodes, filterByCluster, localClusterFilter])

  const {
    items: displayItems,
    totalItems,
    currentPage,
    totalPages,
    goToPage,
    needsPagination,
    itemsPerPage,
    setItemsPerPage,
    filters,
    sorting,
    containerRef,
    containerStyle } = useCardData<NamespaceGPUAllocation, SortByOption>(namespaceAllocations, {
    filter: {
      searchFields: ['namespace'] as (keyof NamespaceGPUAllocation)[],
      storageKey: 'gpu-namespace-allocations' },
    sort: {
      defaultField: 'gpuCount',
      defaultDirection: 'desc',
      comparators: NAMESPACE_SORT_COMPARATORS },
    defaultLimit: 5 })

  const totalGPUs = namespaceAllocations.reduce((sum, ns) => sum + ns.gpuRequested, 0)

  if (isLoading) {
    return (
      <div className="h-full flex flex-col min-h-card">
        <div className="flex flex-wrap items-center justify-between gap-y-2 mb-3">
          <Skeleton variant="text" width={120} height={16} />
          <Skeleton variant="rounded" width={80} height={28} />
        </div>
        <div className="space-y-2">
          {[1, 2, 3, 4].map(i => (
            <Skeleton key={i} variant="rounded" height={60} />
          ))}
        </div>
      </div>
    )
  }

  // A cluster selected in this card can have no GPU pods. Keep the header then,
  // because it holds the control that clears the selection.
  if (namespaceAllocations.length === 0 && localClusterFilter.length === 0) {
    return (
      <div className="h-full flex flex-col content-loaded">
        <div className="flex-1 flex flex-col items-center justify-center text-center">
          <div className="w-12 h-12 rounded-full bg-secondary flex items-center justify-center mb-3">
            <Box className="w-6 h-6 text-muted-foreground" />
          </div>
          <p className="text-foreground font-medium">{t('gpuNamespaceAllocations.noGPUWorkloads')}</p>
          <p className="text-sm text-muted-foreground">{t('gpuNamespaceAllocations.noNamespacesWithGPU')}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col content-loaded overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-y-2 mb-3">
        <div className="flex items-center gap-2">
          <StatusBadge color="purple">
            {t('gpuNamespaceAllocations.gpusAcrossNamespaces', { gpus: totalGPUs, count: namespaceAllocations.length })}
          </StatusBadge>
          {/* #6217: freshness indicator. Use the OLDER of the two cache
              timestamps so the user sees the staler half of the data.
              #6244: explicit `typeof === 'number'` checks (truthy comparisons
              would treat a `0` epoch timestamp as missing). */}
          <RefreshIndicator
            isRefreshing={gpuRefreshing || podsRefreshing}
            lastUpdated={(() => {
              const gp = typeof gpuLastRefresh === 'number' ? gpuLastRefresh : null
              const po = typeof podsLastRefresh === 'number' ? podsLastRefresh : null
              if (gp !== null && po !== null) return new Date(Math.min(gp, po))
              if (gp !== null) return new Date(gp)
              if (po !== null) return new Date(po)
              return null
            })()}
            size="sm"
            showLabel={true}
            staleThresholdMinutes={5}
          />
        </div>
        <div className="flex items-center gap-2">
          {localClusterFilter.length > 0 && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground bg-secondary/50 px-1.5 py-0.5 rounded">
              <Server className="w-3 h-3" />
              {localClusterFilter.length}/{availableClusters.length}
            </span>
          )}

          {availableClusters.length > 0 && (
            <CardClusterFilter
              availableClusters={availableClusters}
              selectedClusters={localClusterFilter}
              onToggle={toggleClusterFilter}
              onClear={clearClusterFilter}
              isOpen={showClusterFilter}
              setIsOpen={setShowClusterFilter}
              containerRef={clusterFilterRef}
              minClusters={1}
            />
          )}

          <CardControls
            limit={itemsPerPage}
            onLimitChange={setItemsPerPage}
            sortBy={sorting.sortBy}
            sortOptions={SORT_OPTIONS}
            onSortChange={sorting.setSortBy}
            sortDirection={sorting.sortDirection}
            onSortDirectionChange={sorting.setSortDirection}
          />
        </div>
      </div>

      {/* Search */}
      <CardSearchInput
        value={filters.search}
        onChange={filters.setSearch}
        placeholder={t('common:common.searchNamespaces')}
        className="mb-4"
      />

      {/* Namespace list */}
      <div ref={containerRef} className="flex-1 space-y-2 overflow-y-auto" style={containerStyle}>
        {displayItems.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('common:common.noMatchingItems')}</p>
        )}
        {displayItems.map((ns) => (
          <div
            key={ns.namespace}
            role="button"
            tabIndex={0}
            onClick={() => drillToGPUNamespace(ns.namespace, {
              gpuRequested: ns.gpuRequested,
              podCount: ns.podCount,
              clusters: ns.clusters })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                drillToGPUNamespace(ns.namespace, {
                  gpuRequested: ns.gpuRequested,
                  podCount: ns.podCount,
                  clusters: ns.clusters })
              }
            }}
            className="p-3 rounded-lg bg-secondary/30 hover:bg-secondary/50 transition-colors cursor-pointer group focus:outline-hidden focus-visible:ring-2 focus-visible:ring-purple-400"
            aria-label={t('cards:gpuNamespaceAllocations.viewNamespaceAria', { namespace: ns.namespace })}
          >
            <div className="flex items-center gap-2 mb-2 min-w-0">
              <Box className="w-4 h-4 text-purple-400 shrink-0" />
              <span className="text-sm font-medium text-foreground truncate min-w-0 flex-1 group-hover:text-purple-400">
                {ns.namespace}
              </span>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-y-2 text-xs gap-2">
              <div className="flex items-center gap-2">
                {ns.clusters.slice(0, 2).map(c => (
                  <ClusterBadge key={c} cluster={c} size="sm" />
                ))}
                {ns.clusters.length > 2 && (
                  <span className="text-muted-foreground">+{ns.clusters.length - 2}</span>
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-muted-foreground">{t('gpuNamespaceAllocations.podCount', { count: ns.podCount })}</span>
                <span className="font-mono text-purple-400 font-medium">{t('gpuNamespaceAllocations.gpuCountLabel', { count: ns.gpuRequested })}</span>
              </div>
            </div>
            {/* Proportion bar */}
            {totalGPUs > 0 && (
              <div className="mt-2 h-1.5 bg-secondary rounded-full overflow-hidden">
                <div
                  className="h-full bg-purple-500 transition-all"
                  style={{ width: `${(ns.gpuRequested / totalGPUs) * 100}%` }}
                />
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Pagination */}
      {needsPagination && itemsPerPage !== 'unlimited' && (
        <div className="pt-2 border-t border-border/50 mt-2">
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={totalItems}
            itemsPerPage={typeof itemsPerPage === 'number' ? itemsPerPage : totalItems}
            onPageChange={goToPage}
            showItemsPerPage={false}
          />
        </div>
      )}
    </div>
  )
}

export function GPUNamespaceAllocations(props: GPUNamespaceAllocationsProps) {
  return (
    <DynamicCardErrorBoundary cardId="GPUNamespaceAllocations">
      <GPUNamespaceAllocationsInternal {...props} />
    </DynamicCardErrorBoundary>
  )
}

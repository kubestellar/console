import { useMemo, useRef, useState } from 'react'
import { Cpu, Server, ChevronRight } from 'lucide-react'
import { useCachedGPUNodes } from '../../hooks/useCachedData'
import { useGPUTaintFilter, GPUTaintFilterControl } from './GPUTaintFilter'
import { useDrillDownActions } from '../../hooks/useDrillDown'
import { ClusterBadge } from '../ui/ClusterBadge'
import { CardClusterFilter } from '../../lib/cards/CardComponents'
import { CardControls } from '../ui/CardControls'
import { Pagination } from '../ui/Pagination'
import { StatGrid } from '../ui/StatGrid'
import { Skeleton } from '../ui/Skeleton'
import { useCardData, commonComparators } from '../../lib/cards/cardHooks'
import { CardSearchInput } from '../../lib/cards/CardComponents'
import { StatusBadge } from '../ui/StatusBadge'
import { useCardLoadingState } from './CardDataContext'
import { useTranslation } from 'react-i18next'

interface GPUInventoryProps {
  config?: Record<string, unknown>
}

type SortByOption = 'utilization' | 'name' | 'cluster' | 'gpuType'

const SORT_OPTIONS = [
  { value: 'utilization' as const, label: 'Utilization' },
  { value: 'name' as const, label: 'Name' },
  { value: 'cluster' as const, label: 'Cluster' },
  { value: 'gpuType' as const, label: 'GPU Type' },
]

type GPUNode = ReturnType<typeof useCachedGPUNodes>['nodes'][number]

/** Safe GPU utilization ratio — returns 0 when gpuCount is zero to avoid NaN. */
const safeGpuUtilization = (node: GPUNode): number =>
  node.gpuCount > 0 ? (node.gpuAllocated / node.gpuCount) * 100 : 0

const GPU_SORT_COMPARATORS: Record<SortByOption, (a: GPUNode, b: GPUNode) => number> = {
  utilization: (a, b) => safeGpuUtilization(a) - safeGpuUtilization(b),
  name: commonComparators.string<GPUNode>('name'),
  cluster: commonComparators.string<GPUNode>('cluster'),
  gpuType: commonComparators.string<GPUNode>('gpuType'),
}

export function GPUInventory({ config }: GPUInventoryProps) {
  const { t } = useTranslation(['cards', 'common'])
  const cluster = config?.cluster as string | undefined
  const {
    nodes: rawNodes,
    isLoading: hookLoading,
    isRefreshing,
    error,
    isDemoFallback,
    isFailed,
    consecutiveFailures,
    lastRefresh,
  } = useCachedGPUNodes(cluster)
  const { drillToGPUNode } = useDrillDownActions()

  const hasData = rawNodes.length > 0

  // Report state to CardWrapper and get coordinated loading states (#5770)
  const { showSkeleton } = useCardLoadingState({
    isLoading: hookLoading && !hasData,
    isRefreshing,
    hasAnyData: hasData,
    isFailed,
    consecutiveFailures,
    isDemoData: isDemoFallback,
    lastRefresh,
  })

  // Taint-aware filtering (taint-filter). Derived from the full raw list so the
  // set of distinct taints shown in the UI is stable and the user can drill
  // down/up through search/cluster filters without tainted nodes vanishing
  // from the toleration picker.
  const {
    distinctTaints,
    toleratedKeys: toleratedTaintKeys,
    toggle: toggleTaintTolerance,
    clear: clearTaintTolerance,
    visibleNodes: taintFilteredRawNodes,
  } = useGPUTaintFilter(rawNodes)
  const [showTaintFilter, setShowTaintFilter] = useState(false)
  const taintFilterRef = useRef<HTMLDivElement>(null)

  // Use unified card data hook for filtering, sorting, and pagination
  const {
    items: nodes,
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
    containerStyle,
  } = useCardData<GPUNode, SortByOption>(taintFilteredRawNodes, {
    filter: {
      searchFields: ['name', 'cluster', 'gpuType'] as (keyof GPUNode)[],
      clusterField: 'cluster' as keyof GPUNode,
      storageKey: 'gpu-inventory',
    },
    sort: {
      defaultField: 'utilization',
      defaultDirection: 'desc',
      comparators: GPU_SORT_COMPARATORS,
    },
    defaultLimit: 5,
  })

  // Compute stats from totalItems (the filtered, pre-pagination count)
  // We need the actual filtered data for stats, so recompute from rawNodes
  // using the same filter criteria that useCardData applies internally.
  // Since useCardData returns totalItems = filtered+sorted count, we can
  // use a lightweight useMemo that mirrors the filter logic for aggregation.
  // Stats must reflect the taint-filtered view so the "Available" number on
  // the card matches what's actually schedulable under the current toleration
  // set (taint-filter). Using `taintFilteredRawNodes` rather than `rawNodes` makes
  // toggling a tolerance checkbox visibly recompute the totals.
  const stats = useMemo(() => {
    const totalGPUs = taintFilteredRawNodes.reduce((sum, n) => sum + n.gpuCount, 0)
    const allocatedGPUs = taintFilteredRawNodes.reduce((sum, n) => sum + n.gpuAllocated, 0)
    const availableGPUs = totalGPUs - allocatedGPUs
    return { totalGPUs, allocatedGPUs, availableGPUs }
  }, [taintFilteredRawNodes])

  if (showSkeleton) {
    return (
      <div className="h-full flex flex-col min-h-card">
        <div className="flex flex-wrap items-center justify-between gap-y-2 mb-3">
          <Skeleton variant="text" width={100} height={16} />
          <Skeleton variant="rounded" width={80} height={28} />
        </div>
        <StatGrid cols={3} gap={2} className="mb-4">
          {[1, 2, 3].map(i => (
            <Skeleton key={i} variant="rounded" height={50} />
          ))}
        </StatGrid>
        <div className="space-y-2">
          {[1, 2, 3].map(i => (
            <Skeleton key={i} variant="rounded" height={70} />
          ))}
        </div>
      </div>
    )
  }

  if (totalItems === 0 && rawNodes.length === 0) {
    return (
      <div className="h-full flex flex-col content-loaded">
        <div className="flex items-center justify-end mb-3">
        </div>
        <div className="flex-1 flex flex-col items-center justify-center text-center">
          <div className="w-12 h-12 rounded-full bg-secondary flex items-center justify-center mb-3">
            <Cpu className="w-6 h-6 text-muted-foreground" />
          </div>
          <p className="text-foreground font-medium">{t('gpuInventory.noGPUNodes')}</p>
          <p className="text-sm text-muted-foreground">{t('gpuInventory.noGPUResourcesDetected')}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col content-loaded overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-y-2 mb-3">
        <div className="flex items-center gap-2">
          <StatusBadge color="green">
            {t('gpuInventory.gpuCount', { count: stats.totalGPUs })}
          </StatusBadge>
        </div>
        <div className="flex items-center gap-2">
          {/* Cluster count indicator */}
          {filters.localClusterFilter.length > 0 && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground bg-secondary/50 px-1.5 py-0.5 rounded">
              <Server className="w-3 h-3" />
              {filters.localClusterFilter.length}/{filters.availableClusters.length}
            </span>
          )}

          {/* Cluster filter dropdown */}
          <CardClusterFilter
            availableClusters={filters.availableClusters}
            selectedClusters={filters.localClusterFilter}
            onToggle={filters.toggleClusterFilter}
            onClear={filters.clearClusterFilter}
            isOpen={filters.showClusterFilter}
            setIsOpen={filters.setShowClusterFilter}
            containerRef={filters.clusterFilterRef}
            minClusters={1}
          />

          {/* Taint toleration picker (taint-filter) */}
          <GPUTaintFilterControl
            distinctTaints={distinctTaints}
            toleratedKeys={toleratedTaintKeys}
            onToggle={toggleTaintTolerance}
            onClear={clearTaintTolerance}
            isOpen={showTaintFilter}
            setIsOpen={setShowTaintFilter}
            containerRef={taintFilterRef}
          />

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

      {/* Local Search */}
      <CardSearchInput
        value={filters.search}
        onChange={filters.setSearch}
        placeholder={t('gpuInventory.searchPlaceholder')}
        className="mb-4"
      />

      {/* Summary */}
      <StatGrid cols={3} gap={2} className="mb-4">
        <div className="p-2 rounded-lg bg-secondary/30 text-center">
          <p className="text-lg font-bold text-foreground">{stats.totalGPUs}</p>
          <p className="text-xs text-muted-foreground">{t('common:common.total')}</p>
        </div>
        <div className="p-2 rounded-lg bg-secondary/30 text-center">
          <p className="text-lg font-bold text-purple-400">{stats.allocatedGPUs}</p>
          <p className="text-xs text-muted-foreground">{t('gpuInventory.inUse')}</p>
        </div>
        <div className="p-2 rounded-lg bg-secondary/30 text-center">
          <p className="text-lg font-bold text-green-400">{stats.availableGPUs}</p>
          <p className="text-xs text-muted-foreground">{t('common:common.available')}</p>
        </div>
      </StatGrid>

      {/* Node list */}
      <div ref={containerRef} className="flex-1 space-y-2 overflow-y-auto" style={containerStyle}>
        {nodes.map((node) => (
          <div
            key={`${node.cluster}-${node.name}`}
            role="button"
            tabIndex={0}
            aria-label={t('cards:gpuInventory.viewNodeDetailsAria', { node: node.name })}
            onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }}
            onClick={() => drillToGPUNode(node.cluster, node.name, {
              gpuType: node.gpuType,
              gpuCount: node.gpuCount,
              gpuAllocated: node.gpuAllocated,
              utilization: safeGpuUtilization(node),
            })}
            className="p-3 rounded-lg bg-secondary/30 hover:bg-secondary/50 transition-colors cursor-pointer group"
          >
            <div className="flex items-center gap-2 mb-2 min-w-0">
              <Server className="w-4 h-4 text-muted-foreground shrink-0" />
              <span className="text-sm font-medium text-foreground truncate min-w-0 flex-1 group-hover:text-purple-400">{node.name}</span>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-y-2 text-xs gap-2 min-w-0">
              <div className="min-w-0 flex-1">
                <ClusterBadge cluster={node.cluster} size="sm" />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-purple-400 truncate max-w-[80px]">{node.gpuType}</span>
                <span className="font-mono shrink-0 whitespace-nowrap">
                  {node.gpuAllocated}/{node.gpuCount}
                </span>
              </div>
            </div>
            {node.gpuCount > 0 ? (
              <div className="mt-2 h-1.5 bg-secondary rounded-full overflow-hidden">
                <div
                  className="h-full bg-purple-500 transition-all"
                  style={{ width: `${safeGpuUtilization(node)}%` }}
                />
              </div>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground italic">
                {t('gpuInventory.noGPUsAvailable')}
              </p>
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

      {error && (
        <div className="mt-2 text-xs text-yellow-400">{t('gpuInventory.usingSimulatedData')}</div>
      )}
    </div>
  )
}

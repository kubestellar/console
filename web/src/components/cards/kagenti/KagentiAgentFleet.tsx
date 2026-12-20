import { Bot, ChevronRight, Server } from 'lucide-react'
import { useKagentiAgents } from '../../../hooks/useMCP'
import { useCardLoadingState } from '../CardDataContext'
import { CardSearchInput, CardControlsRow, CardPaginationFooter } from '../../../lib/cards/CardComponents'
import { useCardData, commonComparators } from '../../../lib/cards/cardHooks'
import { Skeleton } from '../../ui/Skeleton'
import { NoMatchingItems } from '../../../lib/cards/NoMatchingItems'

interface KagentiAgentFleetProps {
  config?: { cluster?: string }
}

function StatusBadge({ status }: { status: string }) {
  const classes =
    status === 'Running' || status === 'Ready'
      ? 'bg-green-500/15 text-green-400 border-green-500/20'
      : status === 'Pending'
        ? 'bg-yellow-500/15 text-yellow-400 border-yellow-500/20'
        : status === 'Failed'
          ? 'bg-red-500/15 text-red-400 border-red-500/20'
          // Issue 9071: default/unknown uses semantic tokens so it adapts to light/dark.
          : 'bg-muted text-muted-foreground border-border'
  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 text-2xs font-medium rounded border ${classes}`}>
      {status}
    </span>
  )
}

type SortField = 'name' | 'status' | 'framework' | 'cluster'

const SORT_OPTIONS: { value: SortField; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'status', label: 'Status' },
  { value: 'framework', label: 'Framework' },
  { value: 'cluster', label: 'Cluster' },
]

export function KagentiAgentFleet({ config }: KagentiAgentFleetProps) {
  const {
    data: agents,
    isLoading,
    isRefreshing,
    isDemoFallback,
    consecutiveFailures,
  } = useKagentiAgents({ cluster: config?.cluster })

  const hasAnyData = agents.length > 0
  const { showSkeleton, showEmptyState } = useCardLoadingState({
    isLoading: isLoading && !hasAnyData,
    isRefreshing,
    hasAnyData,
    isFailed: consecutiveFailures >= 3,
    consecutiveFailures,
    isDemoData: isDemoFallback,
  })

  const {
    items: paginatedItems,
    filters,
    sorting,
    currentPage,
    totalPages,
    totalItems,
    goToPage,
    needsPagination,
    itemsPerPage,
    setItemsPerPage,
    containerRef,
    containerStyle,
  } = useCardData(agents, {
    filter: {
      searchFields: ['name', 'namespace', 'framework', 'cluster', 'status'],
      clusterField: 'cluster',
    },
    sort: {
      defaultField: 'status' as SortField,
      defaultDirection: 'asc',
      comparators: {
        name: commonComparators.string('name'),
        status: (a, b) => {
          const order: Record<string, number> = { Failed: 0, Pending: 1, Running: 2, Ready: 3 }
          return (order[a.status] ?? 99) - (order[b.status] ?? 99)
        },
        framework: commonComparators.string('framework'),
        cluster: commonComparators.string('cluster'),
      } as Record<SortField, (a: typeof agents[number], b: typeof agents[number]) => number>,
    },
    defaultLimit: 8,
  })

  if (showSkeleton) {
    return (
      <div className="space-y-2 p-1">
        {[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-12 rounded-lg" />)}
      </div>
    )
  }

  if (showEmptyState) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-center">
        <Bot className="w-10 h-10 text-muted-foreground/30 mb-3" />
        <div className="text-sm font-medium text-muted-foreground">No Agents Deployed</div>
        <div className="text-xs text-muted-foreground mt-1">Deploy kagenti agents to see them here</div>
      </div>
    )
  }

  return (
    <div className="space-y-2 p-1">
      <CardControlsRow
        clusterIndicator={{
          selectedCount: filters.localClusterFilter.length,
          totalCount: filters.availableClusters.length,
        }}
        clusterFilter={{
          availableClusters: filters.availableClusters,
          selectedClusters: filters.localClusterFilter,
          onToggle: filters.toggleClusterFilter,
          onClear: filters.clearClusterFilter,
          isOpen: filters.showClusterFilter,
          setIsOpen: filters.setShowClusterFilter,
          containerRef: filters.clusterFilterRef,
          minClusters: 1,
        }}
        cardControls={{
          limit: itemsPerPage,
          onLimitChange: setItemsPerPage,
          sortBy: sorting.sortBy,
          sortOptions: SORT_OPTIONS,
          onSortChange: (v) => sorting.setSortBy(v as SortField),
          sortDirection: sorting.sortDirection,
          onSortDirectionChange: sorting.setSortDirection,
        }}
        extra={
          <CardSearchInput value={filters.search} onChange={filters.setSearch} placeholder="Search agents..." />
        }
      />

      <div ref={containerRef} className="space-y-1" style={containerStyle}>
        {paginatedItems.length === 0 && agents.length > 0 && <NoMatchingItems />}
        {paginatedItems.map(agent => (
          <div
            key={`${agent.cluster}-${agent.namespace}-${agent.name}`}
            className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-secondary transition-colors group"
          >
            <Bot className="w-3.5 h-3.5 text-purple-400 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium truncate">{agent.name}</div>
              <div className="text-xs text-muted-foreground flex items-center gap-1">
                <Server className="w-2.5 h-2.5" />
                {agent.cluster}
                {agent.framework && <span className="text-purple-400/60">/ {agent.framework}</span>}
              </div>
            </div>
            <div className="text-xs text-muted-foreground">
              {agent.replicas != null && agent.readyReplicas != null
                ? `${agent.readyReplicas}/${agent.replicas}`
                : 'N/A'}
            </div>
            <StatusBadge status={agent.status} />
            <ChevronRight className="w-3 h-3 text-muted-foreground/20 group-hover:text-muted-foreground" />
          </div>
        ))}
      </div>

      <CardPaginationFooter
        currentPage={currentPage}
        totalPages={totalPages}
        totalItems={totalItems}
        itemsPerPage={typeof itemsPerPage === 'number' ? itemsPerPage : totalItems}
        onPageChange={goToPage}
        needsPagination={needsPagination}
      />
    </div>
  )
}

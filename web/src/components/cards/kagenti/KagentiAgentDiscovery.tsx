import { useMemo } from 'react'
import { Radar, Shield, Tag, Server } from 'lucide-react'
import { useKagentiCards } from '../../../hooks/useMCP'
import { useCardLoadingState } from '../CardDataContext'
import { CardSearchInput, CardControlsRow, CardPaginationFooter } from '../../../lib/cards/CardComponents'
import { useCardData, commonComparators } from '../../../lib/cards/cardHooks'
import { Skeleton } from '../../ui/Skeleton'
import { NoMatchingItems } from '../../../lib/cards/NoMatchingItems'

interface KagentiAgentDiscoveryProps {
  config?: { cluster?: string }
}

type SortField = 'name' | 'cluster'

const SORT_OPTIONS: { value: SortField; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'cluster', label: 'Cluster' },
]

export function KagentiAgentDiscovery({ config }: KagentiAgentDiscoveryProps) {
  const {
    data: cards,
    isLoading,
    isRefreshing,
    isDemoFallback,
    consecutiveFailures,
  } = useKagentiCards({ cluster: config?.cluster })

  const hasData = cards.length > 0
  const { showSkeleton, showEmptyState } = useCardLoadingState({
    isLoading: isLoading && !hasData,
    isRefreshing,
    hasAnyData: hasData,
    isFailed: consecutiveFailures >= 3,
    consecutiveFailures,
    isDemoData: isDemoFallback,
  })

  // Aggregate skill counts
  const skillSummary = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const card of cards) {
      for (const skill of card.skills || []) {
        counts[skill] = (counts[skill] || 0) + 1
      }
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8)
  }, [cards])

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
  } = useCardData(cards, {
    filter: {
      searchFields: ['name', 'agentName', 'namespace', 'cluster'],
      clusterField: 'cluster',
    },
    sort: {
      defaultField: 'name' as SortField,
      defaultDirection: 'asc',
      comparators: {
        name: commonComparators.string('name'),
        cluster: commonComparators.string('cluster'),
      } as Record<SortField, (a: typeof cards[number], b: typeof cards[number]) => number>,
    },
    defaultLimit: 8,
  })

  if (showSkeleton) {
    return (
      <div className="space-y-2 p-1">
        <Skeleton className="h-16 rounded-lg" />
        {[1, 2, 3].map(i => <Skeleton key={i} className="h-10 rounded-lg" />)}
      </div>
    )
  }

  if (showEmptyState) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-center">
        <Radar className="w-10 h-10 text-muted-foreground/30 mb-3" />
        <div className="text-sm font-medium text-muted-foreground">No Agent Cards</div>
        <div className="text-xs text-muted-foreground/60 mt-1">AgentCards cache agent metadata from /.well-known/agent.json</div>
      </div>
    )
  }

  return (
    <div className="space-y-2 p-1">
      {/* Skill tags summary */}
      {skillSummary.length > 0 && (
        <div className="px-1">
          <div className="text-xs uppercase tracking-wider text-muted-foreground/60 mb-1">Top Skills</div>
          <div className="flex flex-wrap gap-1">
            {skillSummary.map(([skill, count]) => (
              <span
                key={skill}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-2xs rounded bg-purple-500/10 text-purple-400 border border-purple-500/20"
              >
                <Tag className="w-2.5 h-2.5" />
                {skill}
                {count > 1 && <span className="text-purple-400/60">({count})</span>}
              </span>
            ))}
          </div>
        </div>
      )}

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
          <CardSearchInput value={filters.search} onChange={filters.setSearch} placeholder="Search cards..." />
        }
      />

      <div ref={containerRef} className="space-y-1" style={containerStyle}>
        {paginatedItems.length === 0 && cards.length > 0 && <NoMatchingItems />}
        {paginatedItems.map(card => (
          <div
            key={`${card.cluster}-${card.namespace}-${card.name}`}
            className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-secondary transition-colors"
          >
            <Radar className="w-3.5 h-3.5 text-purple-400 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium truncate">{card.name}</div>
              <div className="text-xs text-muted-foreground/60 flex items-center gap-1">
                <Server className="w-2.5 h-2.5" />
                {card.cluster}
                {card.agentName && <span>/ {card.agentName}</span>}
              </div>
            </div>
            {card.identityBinding ? (
              <Shield className="w-3 h-3 text-green-400" />
            ) : (
              <span className="text-xs text-muted-foreground">No ID</span>
            )}
            {(card.skills || []).length > 0 && (
              <span className="text-xs text-muted-foreground/40">
                {card.skills.length} skill{card.skills.length !== 1 ? 's' : ''}
              </span>
            )}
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

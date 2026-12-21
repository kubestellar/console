import { useMemo, useCallback, memo } from 'react'
import { Clock, AlertTriangle, CheckCircle2, Activity, AlertCircle } from 'lucide-react'
import { useCachedEvents } from '../../hooks/useCachedData'
import { useGlobalFilters } from '../../hooks/useGlobalFilters'
import { ClusterBadge } from '../ui/ClusterBadge'
import { RefreshButton } from '../ui/RefreshIndicator'
import { useTranslation } from 'react-i18next'
import { useCardLoadingState } from './CardDataContext'
import { useDemoMode } from '../../hooks/useDemoMode'
import { useCardData, commonComparators } from '../../lib/cards/cardHooks'
import { CardControlsRow, CardPaginationFooter, CardSearchInput, CardSkeleton } from '../../lib/cards/CardComponents'
import type { ClusterEvent } from '../../hooks/useMCP'
import { MS_PER_MINUTE, MS_PER_HOUR } from '../../lib/constants/time'

const EVENT_CUTOFF_MS = MS_PER_HOUR

type SortByOption = 'time' | 'reason' | 'object'

function getMinutesAgo(timestamp: string | undefined): string {
  if (!timestamp) return 'Unknown'
  const diffMs = Date.now() - new Date(timestamp).getTime()
  const diffMins = Math.floor(diffMs / MS_PER_MINUTE)
  if (diffMins < 1) return 'Just now'
  if (diffMins < 60) return `${diffMins}m ago`
  return `${Math.floor(diffMins / 60)}h ago`
}

interface EventRowProps {
  event: ClusterEvent
}

const EventRow = memo(function EventRow({ event }: EventRowProps) {
  return (
    <div
      className={`p-2 rounded-lg border ${
        event.type === 'Warning'
          ? 'bg-yellow-500/5 border-yellow-500/20'
          : 'bg-green-500/5 border-green-500/20'
      }`}
    >
      <div className="flex items-start gap-2">
        {event.type === 'Warning' ? (
          <AlertTriangle className="w-3.5 h-3.5 text-yellow-400 mt-0.5 shrink-0" />
        ) : (
          <CheckCircle2 className="w-3.5 h-3.5 text-green-400 mt-0.5 shrink-0" />
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${
              event.type === 'Warning'
                ? 'bg-yellow-500/20 text-yellow-400'
                : 'bg-green-500/20 text-green-400'
            }`}>
              {event.reason}
            </span>
            <span className="text-xs text-foreground truncate">{event.object}</span>
            {event.count > 1 && (
              <span className="text-xs px-1 py-0.5 rounded bg-card text-muted-foreground">
                x{event.count}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground truncate mt-0.5">{event.message}</p>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-xs text-muted-foreground">{event.namespace}</span>
            {event.cluster && (
              <ClusterBadge cluster={event.cluster.split('/').pop() || event.cluster} size="sm" />
            )}
            <span className="text-xs text-muted-foreground ml-auto">{getMinutesAgo(event.lastSeen)}</span>
          </div>
        </div>
      </div>
    </div>
  )
})

export function RecentEvents() {
  const { t } = useTranslation('cards')
  const { isDemoMode } = useDemoMode()
  const {
    events,
    isLoading,
    isRefreshing,
    isDemoFallback,
    refetch,
    isFailed,
    consecutiveFailures,
    lastRefresh } = useCachedEvents(undefined, undefined, { limit: 100, category: 'realtime' })
  const { filterByCluster } = useGlobalFilters()

  // Report data state to CardWrapper for failure badge rendering
  const hasData = events.length > 0
  const { showSkeleton, showEmptyState } = useCardLoadingState({
    isLoading: isLoading && !hasData,
    isRefreshing,
    isDemoData: isDemoMode || isDemoFallback,
    hasAnyData: hasData,
    isFailed,
    consecutiveFailures })

  // Pre-filter to events within the last hour (before handing to useCardData)
  const recentEventsCandidates = useMemo(() => {
    const cutoff = Date.now() - EVENT_CUTOFF_MS
    return filterByCluster(events).filter(e => {
      if (!e.lastSeen) return false
      return new Date(e.lastSeen).getTime() >= cutoff
    })
  }, [events, filterByCluster])

  const {
    items: paginatedItems,
    totalItems,
    currentPage,
    totalPages,
    itemsPerPage,
    goToPage,
    needsPagination,
    setItemsPerPage,
    filters,
    sorting,
    containerRef,
    containerStyle } = useCardData<ClusterEvent, SortByOption>(recentEventsCandidates, {
    filter: {
      searchFields: ['reason', 'object', 'message', 'namespace'],
      clusterField: 'cluster',
      storageKey: 'recent-events' },
    sort: {
      defaultField: 'time',
      defaultDirection: 'desc',
      comparators: {
        time: commonComparators.date<ClusterEvent>('lastSeen'),
        reason: commonComparators.string<ClusterEvent>('reason'),
        object: commonComparators.string<ClusterEvent>('object') } },
    defaultLimit: 5 })

  const clusterFilter = useMemo(() => ({
    availableClusters: filters.availableClusters,
    selectedClusters: filters.localClusterFilter,
    onToggle: filters.toggleClusterFilter,
    onClear: filters.clearClusterFilter,
    isOpen: filters.showClusterFilter,
    setIsOpen: filters.setShowClusterFilter,
    containerRef: filters.clusterFilterRef,
  }), [
    filters.availableClusters,
    filters.localClusterFilter,
    filters.toggleClusterFilter,
    filters.clearClusterFilter,
    filters.showClusterFilter,
    filters.setShowClusterFilter,
    filters.clusterFilterRef,
  ])

  const sortOptions = useMemo(() => [
    { value: 'time' as const, label: 'Time' },
    { value: 'reason' as const, label: 'Reason' },
    { value: 'object' as const, label: 'Object' },
  ], [])

  const onSortChange = useCallback((v: string) => sorting.setSortBy(v as SortByOption), [sorting.setSortBy])

  const cardControls = useMemo(() => ({
    limit: itemsPerPage,
    onLimitChange: setItemsPerPage,
    sortBy: sorting.sortBy,
    sortOptions,
    onSortChange,
    sortDirection: sorting.sortDirection,
    onSortDirectionChange: sorting.setSortDirection,
  }), [
    itemsPerPage,
    setItemsPerPage,
    sorting.sortBy,
    sortOptions,
    onSortChange,
    sorting.sortDirection,
    sorting.setSortDirection,
  ])

  if (showSkeleton) {
    return <CardSkeleton rows={3} type="list" showHeader={false} />
  }

  if (showEmptyState) {
    return (
      <div className="h-full flex flex-col items-center justify-center min-h-card text-muted-foreground">
        <p className="text-sm">No events</p>
        <p className="text-xs mt-1">Recent events will appear here</p>
      </div>
    )
  }

  const warningCount = recentEventsCandidates.filter(e => e.type === 'Warning').length

  return (
    <div className="space-y-3">
      {/* Header controls */}
      <div className="flex flex-wrap items-center justify-between gap-y-2">
        <div className="flex items-center gap-2">
          <Clock className="w-3.5 h-3.5 text-blue-400" />
          <span className="text-xs text-muted-foreground">
            {recentEventsCandidates.length} event{recentEventsCandidates.length !== 1 ? 's' : ''} in last hour
            {warningCount > 0 && (
              <span className="text-yellow-400 ml-1">({warningCount} warning{warningCount !== 1 ? 's' : ''})</span>
            )}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        {/* Search */}
        <CardSearchInput
          value={filters.search}
          onChange={filters.setSearch}
          placeholder="Search events..."
          className="mb-0 w-full min-w-0 sm:flex-1"
        />
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">
          <CardControlsRow
            clusterFilter={clusterFilter}
            cardControls={cardControls}
            className="mb-0 flex-1"
          />
          <RefreshButton
            isRefreshing={isRefreshing}
            onRefresh={refetch}
            lastRefresh={lastRefresh ?? undefined}
            isFailed={isFailed}
            consecutiveFailures={consecutiveFailures}
          />
        </div>
      </div>

      {/* Error Display */}
      {isFailed && (
        <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 flex items-start gap-2 mb-3">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-xs font-medium text-red-400">Error loading events</p>
            <p className="text-2xs text-muted-foreground mt-0.5">Failed to fetch event data ({consecutiveFailures} attempts)</p>
          </div>
        </div>
      )}

      {/* Recent events list */}
      {totalItems === 0 ? (
        <div className="text-center py-6">
          <Activity className="w-8 h-8 mx-auto mb-2 text-muted-foreground opacity-50" />
          <p className="text-sm text-muted-foreground">
            {recentEventsCandidates.length > 0 ? t('recentEvents.noMatchingEvents') : 'No events in the last hour'}
          </p>
        </div>
      ) : (
        <div ref={containerRef} className="space-y-2" style={containerStyle}>
          {paginatedItems.map((event) => (
            <EventRow
              key={`${event.cluster}-${event.namespace}-${event.object}-${event.reason}-${event.lastSeen}`}
              event={event}
            />
          ))}
        </div>
      )}

      {/* Pagination */}
      <CardPaginationFooter
        currentPage={currentPage}
        totalPages={totalPages}
        totalItems={totalItems}
        itemsPerPage={typeof itemsPerPage === 'number' ? itemsPerPage : 5}
        onPageChange={goToPage}
        needsPagination={needsPagination}
      />
    </div>
  )
}

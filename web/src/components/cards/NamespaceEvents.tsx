import { useEffect } from 'react'
import { AlertTriangle, Info, AlertCircle, Clock, ChevronRight } from 'lucide-react'
import { useClusters, type ClusterEvent } from '../../hooks/useMCP'
import { useCachedWarningEvents, useCachedNamespaces } from '../../hooks/useCachedData'
import { useDrillDownActions } from '../../hooks/useDrillDown'
import { ClusterBadge } from '../ui/ClusterBadge'
import { StatusBadge } from '../ui/StatusBadge'
import { CardSkeleton, CardSearchInput, CardControlsRow, CardPaginationFooter } from '../../lib/cards/CardComponents'
import { useCardData, useCascadingSelection, commonComparators } from '../../lib/cards/cardHooks'
import { useCardLoadingState } from './CardDataContext'
import { useTranslation } from 'react-i18next'
import { useDemoMode } from '../../hooks/useDemoMode'
import { MS_PER_MINUTE, MS_PER_HOUR, MS_PER_DAY } from '../../lib/constants/time'

interface NamespaceEventsProps {
  config?: {
    cluster?: string
    namespace?: string
  }
}

type SortByOption = 'time' | 'type' | 'object' | 'count'
type SortTranslationKey = 'cards:namespaceEvents.time' | 'cards:namespaceEvents.type' | 'cards:namespaceEvents.object' | 'cards:namespaceEvents.count'

const SORT_OPTIONS_KEYS: ReadonlyArray<{ value: SortByOption; labelKey: SortTranslationKey }> = [
  { value: 'time' as const, labelKey: 'cards:namespaceEvents.time' },
  { value: 'type' as const, labelKey: 'cards:namespaceEvents.type' },
  { value: 'object' as const, labelKey: 'cards:namespaceEvents.object' },
  { value: 'count' as const, labelKey: 'cards:namespaceEvents.count' },
]

const EVENT_SORT_COMPARATORS: Record<SortByOption, (a: ClusterEvent, b: ClusterEvent) => number> = {
  time: (a, b) => {
    const timeA = a.lastSeen ? new Date(a.lastSeen).getTime() : 0
    const timeB = b.lastSeen ? new Date(b.lastSeen).getTime() : 0
    return timeA - timeB
  },
  type: commonComparators.string('type'),
  object: commonComparators.string('object'),
  count: (a, b) => a.count - b.count }

export function NamespaceEvents({ config }: NamespaceEventsProps) {
  const { t } = useTranslation(['cards', 'common'])
  const SORT_OPTIONS = SORT_OPTIONS_KEYS.map(opt => ({ value: opt.value, label: String(t(opt.labelKey)) }))
  const { isLoading: clustersLoading, isRefreshing: clustersRefreshing, isFailed: clustersFailed, consecutiveFailures: clustersFailures } = useClusters()
  const { events: allEvents, isLoading: eventsLoading, isRefreshing: eventsRefreshing, isDemoFallback: eventsDemoFallback, isFailed: eventsFailed, consecutiveFailures: eventsFailures } = useCachedWarningEvents()
  const { drillToEvents } = useDrillDownActions()
  const { isDemoMode } = useDemoMode()

  const isLoading = clustersLoading || eventsLoading

  // Report state to CardWrapper for refresh animation
  const hasData = allEvents.length > 0
  const { showSkeleton, showEmptyState } = useCardLoadingState({
    isLoading: isLoading && !hasData,
    isRefreshing: clustersRefreshing || eventsRefreshing,
    hasAnyData: hasData,
    isDemoData: eventsDemoFallback || isDemoMode,
    isFailed: clustersFailed || eventsFailed,
    consecutiveFailures: Math.max(clustersFailures, eventsFailures) })

  // Use cascading selection hook for cluster -> namespace
  const {
    selectedFirst: selectedCluster,
    setSelectedFirst: setSelectedCluster,
    selectedSecond: selectedNamespace,
    setSelectedSecond: setSelectedNamespace,
    availableFirstLevel: clusters } = useCascadingSelection({
    storageKey: 'namespace-events' })

  // Apply config overrides (e.g., from drill-down navigation)
  // Re-apply when config props change so that navigating to a different
  // drilldown target actually updates the selection.
  useEffect(() => {
    if (config?.cluster && config.cluster !== selectedCluster) {
      setSelectedCluster(config.cluster)
    }
    if (config?.namespace && config.namespace !== selectedNamespace) {
      setSelectedNamespace(config.namespace)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config?.cluster, config?.namespace])

  // Fetch namespaces for the selected cluster
  const { namespaces } = useCachedNamespaces(selectedCluster || undefined)

  // Pre-filter by selected cluster/namespace (card-specific cascading selection)
  const preFilteredEvents = (() => {
    let events = allEvents
    if (selectedCluster) {
      events = events.filter(e => e.cluster === selectedCluster)
    }
    if (selectedNamespace) {
      events = events.filter(e => e.namespace === selectedNamespace)
    }
    return events
  })()

  // useCardData for search/cluster filter/sort/pagination
  const {
    items: filteredEvents,
    totalItems,
    currentPage,
    totalPages,
    itemsPerPage,
    goToPage,
    needsPagination,
    setItemsPerPage,
    filters: {
      search: localSearch,
      setSearch: setLocalSearch,
      localClusterFilter,
      toggleClusterFilter,
      clearClusterFilter,
      availableClusters: availableClustersForFilter,
      showClusterFilter,
      setShowClusterFilter,
      clusterFilterRef },
    sorting: {
      sortBy,
      setSortBy,
      sortDirection,
      setSortDirection },
    containerRef,
    containerStyle } = useCardData<ClusterEvent, SortByOption>(preFilteredEvents, {
    filter: {
      searchFields: ['message', 'object', 'namespace', 'type', 'reason'],
      clusterField: 'cluster',
      storageKey: 'namespace-events' },
    sort: {
      defaultField: 'time',
      defaultDirection: 'desc',
      comparators: EVENT_SORT_COMPARATORS },
    defaultLimit: 5 })

  const getEventIcon = (type: string) => {
    if (type === 'Warning') return AlertTriangle
    if (type === 'Error') return AlertCircle
    return Info
  }

  /** Static Tailwind class maps — dynamic interpolation doesn't work with JIT (#5715) */
  const EVENT_CARD_CLASSES: Record<string, string> = {
    orange: 'bg-orange-500/10 border-orange-500/20 hover:bg-orange-500/20',
    red: 'bg-red-500/10 border-red-500/20 hover:bg-red-500/20',
    blue: 'bg-blue-500/10 border-blue-500/20 hover:bg-blue-500/20',
  }
  const EVENT_ICON_CLASSES: Record<string, string> = {
    orange: 'text-orange-400',
    red: 'text-red-400',
    blue: 'text-blue-400',
  }

  const getEventColor = (type: string) => {
    if (type === 'Warning') return 'orange'
    if (type === 'Error') return 'red'
    return 'blue'
  }

  const formatTime = (timestamp: string) => {
    const date = new Date(timestamp)
    const now = new Date()
    const diff = now.getTime() - date.getTime()

    if (diff < MS_PER_MINUTE) return t('namespaceEvents.justNow')
    if (diff < MS_PER_HOUR) return t('namespaceEvents.minutesAgo', { count: Math.floor(diff / MS_PER_MINUTE) })
    if (diff < MS_PER_DAY) return t('namespaceEvents.hoursAgo', { count: Math.floor(diff / MS_PER_HOUR) })
    return t('namespaceEvents.daysAgo', { count: Math.floor(diff / MS_PER_DAY) })
  }

  if (showSkeleton) {
    return <CardSkeleton type="list" rows={3} showHeader showSearch rowHeight={60} />
  }

  if (showEmptyState) {
    return (
      <div className="h-full flex flex-col items-center justify-center min-h-card text-muted-foreground">
        <p className="text-sm">{t('namespaceEvents.noEvents')}</p>
        <p className="text-xs mt-1">{t('namespaceEvents.noEventsHint')}</p>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col min-h-card content-loaded overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-y-2 mb-4">
        <div className="flex items-center gap-2">
          {totalItems > 0 && (
            <StatusBadge color="orange">
              {t('namespaceEvents.nEvents', { count: totalItems })}
            </StatusBadge>
          )}
        </div>
        <CardControlsRow
          clusterIndicator={{
            selectedCount: localClusterFilter.length,
            totalCount: availableClustersForFilter.length }}
          clusterFilter={{
            availableClusters: availableClustersForFilter,
            selectedClusters: localClusterFilter,
            onToggle: toggleClusterFilter,
            onClear: clearClusterFilter,
            isOpen: showClusterFilter,
            setIsOpen: setShowClusterFilter,
            containerRef: clusterFilterRef,
            minClusters: 1 }}
          cardControls={{
            limit: itemsPerPage,
            onLimitChange: setItemsPerPage,
            sortBy,
            sortOptions: SORT_OPTIONS,
            onSortChange: (v) => setSortBy(v as SortByOption),
            sortDirection,
            onSortDirectionChange: setSortDirection }}
        />
      </div>

      {/* Selectors */}
      <div className="flex gap-2 mb-4">
        <select
          value={selectedCluster}
          onChange={(e) => setSelectedCluster(e.target.value)}
          className="flex-1 px-3 py-1.5 rounded-lg bg-secondary border border-border text-sm text-foreground"
        >
          <option value="">{t('common:common.allClusters')}</option>
          {clusters.map(c => (
            <option key={c.name} value={c.name}>{c.name}</option>
          ))}
        </select>
        <select
          value={selectedNamespace}
          onChange={(e) => setSelectedNamespace(e.target.value)}
          className="flex-1 px-3 py-1.5 rounded-lg bg-secondary border border-border text-sm text-foreground"
        >
          <option value="">{t('common:common.allNamespaces')}</option>
          {namespaces.map(ns => (
            <option key={ns} value={ns}>{ns}</option>
          ))}
        </select>
      </div>

      {/* Scope badge (if selected) */}
      {selectedCluster && (
        <div className="flex items-center gap-2 mb-4 min-w-0 overflow-hidden">
          <div className="shrink-0"><ClusterBadge cluster={selectedCluster} /></div>
          {selectedNamespace && (
            <>
              <span className="text-muted-foreground shrink-0">/</span>
              <span className="text-sm text-foreground truncate min-w-0">{selectedNamespace}</span>
            </>
          )}
        </div>
      )}

      {/* Local Search */}
      <CardSearchInput
        value={localSearch}
        onChange={setLocalSearch}
        placeholder={t('common:common.searchEvents')}
        className="mb-4"
      />

      {/* Events list */}
      <div ref={containerRef} className="flex-1 space-y-2 overflow-y-auto" style={containerStyle}>
        {filteredEvents.length === 0 && preFilteredEvents.length > 0 ? (
          <div className="flex items-center justify-center h-full text-center text-sm text-muted-foreground">
            {t('namespaceEvents.noMatchingEvents')}
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <div className="w-10 h-10 rounded-full bg-green-500/10 flex items-center justify-center mb-2">
              <svg className="w-5 h-5 text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <p className="text-sm text-foreground">{t('namespaceEvents.noWarningEvents')}</p>
            <p className="text-xs text-muted-foreground">{t('namespaceEvents.allNormal')}</p>
          </div>
        ) : (
          filteredEvents.map((event, idx) => {
            const Icon = getEventIcon(event.type)
            const color = getEventColor(event.type)

            return (
              <div
                role="button"
                tabIndex={0}
                aria-label={t('cards:namespaceEvents.viewEventDetailsAria', { object: event.object })}
                onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }}
                key={`${event.cluster}-${event.namespace}-${event.object}-${idx}`}
                onClick={() => drillToEvents(event.cluster || '', event.namespace, event.object)}
                className={`p-3 rounded-lg border cursor-pointer transition-colors group overflow-hidden ${EVENT_CARD_CLASSES[color]}`}
              >
                <div className="flex items-start gap-2 min-w-0">
                  <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${EVENT_ICON_CLASSES[color]}`} />
                  <div className="flex-1 min-w-0 overflow-hidden">
                    <div className="flex items-center gap-2 mb-1 min-w-0">
                      {event.cluster && (
                        <div className="shrink-0"><ClusterBadge cluster={event.cluster} size="sm" /></div>
                      )}
                      <span className="text-xs text-muted-foreground shrink-0">{event.namespace}</span>
                      <span className="text-xs text-muted-foreground shrink-0">/</span>
                      <span className="text-sm text-foreground truncate min-w-0 flex-1 group-hover:text-orange-400">{event.object}</span>
                      <ChevronRight className="w-4 h-4 text-muted-foreground ml-auto shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                    <p className="text-xs text-muted-foreground line-clamp-2">{event.message}</p>
                    <div className="flex items-center gap-1 mt-2 text-xs text-muted-foreground">
                      <Clock className="w-3 h-3" />
                      <span>{event.lastSeen ? formatTime(event.lastSeen) : t('common:common.unknown')}</span>
                      {event.count > 1 && (
                        <span className="ml-2">({event.count}x)</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Pagination */}
      <CardPaginationFooter
        currentPage={currentPage}
        totalPages={totalPages}
        totalItems={totalItems}
        itemsPerPage={typeof itemsPerPage === 'number' ? itemsPerPage : 5}
        onPageChange={goToPage}
        needsPagination={needsPagination && itemsPerPage !== 'unlimited'}
      />

      {/* Footer */}
      <div className="mt-4 pt-3 border-t border-border/50 text-xs text-muted-foreground">
        {t('namespaceEvents.footer', { count: totalItems, namespace: selectedNamespace || '' })}
      </div>
    </div>
  )
}

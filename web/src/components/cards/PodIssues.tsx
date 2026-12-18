import { MemoryStick, ImageOff, Clock, RefreshCw, CheckCircle, AlertTriangle } from 'lucide-react'
import { useCachedPodIssues } from '../../hooks/useCachedData/coreIssueHooks'
import { useClusters, type PodIssue } from '../../hooks/useMCP'
import { useDrillDownActions } from '../../hooks/useDrillDown'
import { ClusterBadge } from '../ui/ClusterBadge'
import { LimitedAccessWarning } from '../ui/LimitedAccessWarning'
import { RefreshIndicator } from '../ui/RefreshIndicator'
import { StatusBadge } from '../ui/StatusBadge'
import { useCardLoadingState } from './CardDataContext'
import { useCardData, commonComparators } from '../../lib/cards/cardHooks'
import { getStatusColors } from '../../lib/cards/statusColors'
import {
  CardSkeleton, CardEmptyState, CardSearchInput,
  CardControlsRow, CardListItem, CardPaginationFooter,
  CardAIActions,
} from '../../lib/cards/CardComponents'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/cn'

type SortByOption = 'status' | 'name' | 'restarts' | 'cluster'

const SORT_OPTIONS = [
  { value: 'status' as const, label: 'Status' },
  { value: 'name' as const, label: 'Name' },
  { value: 'restarts' as const, label: 'Restarts' },
  { value: 'cluster' as const, label: 'Cluster' },
]

const getIssueIcon = (status: string | undefined): { icon: typeof MemoryStick; shouldSpin: boolean; tooltip: string } => {
  if (!status) return { icon: RefreshCw, shouldSpin: true, tooltip: 'Unknown status' }
  if (status.includes('OOM')) return { icon: MemoryStick, shouldSpin: false, tooltip: 'Out of Memory - Pod exceeded memory limits' }
  if (status.includes('Image')) return { icon: ImageOff, shouldSpin: false, tooltip: 'Image Pull Error - Failed to pull container image' }
  if (status.includes('Pending')) return { icon: Clock, shouldSpin: false, tooltip: 'Pending - Pod is waiting to be scheduled' }
  return { icon: RefreshCw, shouldSpin: true, tooltip: 'Restart Loop - Pod is repeatedly crashing' }
}

export function PodIssues() {
  const { t } = useTranslation(['cards', 'common'])
  const { deduplicatedClusters } = useClusters()
  const {
    issues: rawIssues,
    isLoading: hookLoading,
    isRefreshing,
    isDemoFallback,
    isFailed,
    consecutiveFailures,
    lastRefresh,
    error
  } = useCachedPodIssues()

  const hasClusters = deduplicatedClusters.length > 0

  // Report loading state to CardWrapper for skeleton/refresh behavior
  const hasData = rawIssues.length > 0
  const { showSkeleton, showEmptyState } = useCardLoadingState({
    isLoading: hookLoading && !hasData,
    isRefreshing,
    isDemoData: isDemoFallback,
    hasAnyData: hasData,
    isFailed,
    consecutiveFailures,
    lastRefresh,
  })
  const { drillToPod } = useDrillDownActions()

  // Use shared card data hook for filtering, sorting, and pagination
  const {
    items: issues,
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
      clusterFilterRef,
    },
    sorting: {
      sortBy,
      setSortBy,
      sortDirection,
      setSortDirection,
    },
    containerRef,
    containerStyle,
  } = useCardData<PodIssue, SortByOption>(rawIssues, {
    filter: {
      searchFields: ['name', 'namespace', 'cluster', 'status'],
      clusterField: 'cluster',
      statusField: 'status',
      customPredicate: (issue, query) => (issue.issues || []).some(i => i.toLowerCase().includes(query)),
      storageKey: 'pod-issues',
    },
    sort: {
      defaultField: 'status',
      defaultDirection: 'asc',
      comparators: {
        status: commonComparators.string('status'),
        name: commonComparators.string('name'),
        restarts: (a, b) => b.restarts - a.restarts, // Higher restarts first
        cluster: (a, b) => (a.cluster || '').localeCompare(b.cluster || ''),
      },
    },
    defaultLimit: 5,
  })

  if (showSkeleton) {
    return <CardSkeleton type="list" rows={3} showHeader rowHeight={80} />
  }

  if (isFailed && !hookLoading && rawIssues.length === 0) {
    return (
      <CardEmptyState
        icon={AlertTriangle}
        title={t('podIssues.failedLoadTitle', 'Failed to load pod data')}
        message={error || t('podIssues.apiUnavailable', 'Pod API is unavailable')}
        variant="error"
      />
    )
  }

  if (issues.length === 0 && rawIssues.length === 0) {
    return hasClusters ? (
      <CardEmptyState
        icon={CheckCircle}
        title={t('podIssues.allHealthy', 'All pods healthy')}
        message={t('podIssues.noIssuesDetected', 'No issues detected')}
        variant="success"
      />
    ) : (
      <CardEmptyState
        title={t('clusterHealth.noClustersConfigured')}
        message={t('clusterHealth.addClustersPrompt')}
      />
    )
  }

  if (showEmptyState) {
    return (
      <div className="h-full flex flex-col items-center justify-center min-h-card text-muted-foreground">
        <p className="text-sm">No pod issues</p>
        <p className="text-xs mt-1">All pods are healthy</p>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col content-loaded">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <StatusBadge color="red" title={`${rawIssues.length} pods with issues`}>
            {rawIssues.length} issues
          </StatusBadge>
        </div>
        <RefreshIndicator
          isRefreshing={isRefreshing}
          lastUpdated={lastRefresh ? new Date(lastRefresh) : null}
          size="xs"
        />
      </div>

      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        {/* Search */}
        <CardSearchInput
          value={localSearch}
          onChange={setLocalSearch}
          placeholder={t('common:common.searchIssues')}
          className="mb-0 w-full min-w-0 sm:flex-1"
        />
        <CardControlsRow
          clusterIndicator={{
            selectedCount: localClusterFilter.length,
            totalCount: availableClustersForFilter.length,
          }}
          clusterFilter={{
            availableClusters: availableClustersForFilter,
            selectedClusters: localClusterFilter,
            onToggle: toggleClusterFilter,
            onClear: clearClusterFilter,
            isOpen: showClusterFilter,
            setIsOpen: setShowClusterFilter,
            containerRef: clusterFilterRef,
            minClusters: 1,
          }}
          cardControls={{
            limit: itemsPerPage,
            onLimitChange: setItemsPerPage,
            sortBy,
            sortOptions: SORT_OPTIONS,
            onSortChange: (v) => setSortBy(v as SortByOption),
            sortDirection,
            onSortDirectionChange: setSortDirection,
          }}
          className="mb-0 w-full justify-start sm:w-auto sm:shrink-0"
        />
      </div>

      {/* Issues list */}
      <div ref={containerRef} className="flex-1 space-y-2 overflow-y-auto min-h-card-content" style={containerStyle}>
        {issues.length === 0 && (
          <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
            {t('podIssues.noMatchingIssues', 'No pod issues match the current filters')}
          </div>
        )}
        {issues.map((issue: PodIssue, idx: number) => {
          const { icon: Icon, shouldSpin, tooltip: iconTooltip } = getIssueIcon(issue.status)
          const colors = getStatusColors(issue.status)
          return (
            <CardListItem
              key={`${issue.name}-${idx}`}
              dataTour={idx === 0 ? 'drilldown' : undefined}
              onClick={() => issue.cluster && drillToPod(issue.cluster, issue.namespace, issue.name, {
                status: issue.status,
                reason: issue.reason,
                restarts: issue.restarts,
                issues: issue.issues,
              })}
              bgClass={colors.bg}
              borderClass={colors.border}
              title={`Click to view details for ${issue.name}`}
            >
              <div className="flex items-start gap-3 group">
                <div className={`p-2 rounded-lg ${colors.iconBg} shrink-0`} title={iconTooltip}>
                  <Icon className={cn('w-4 h-4', colors.text, shouldSpin && isRefreshing && 'animate-spin')} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 min-w-0">
                    <ClusterBadge cluster={issue.cluster || 'unknown'} className="shrink min-w-0" />
                    <span className="text-xs text-muted-foreground truncate" title={`Namespace: ${issue.namespace}`}>{issue.namespace}</span>
                  </div>
                  <p className="text-sm font-medium text-foreground truncate" title={issue.name}>{issue.name}</p>
                  <div className="flex items-center gap-2 mt-2 flex-wrap">
                    <span className={`text-xs px-2 py-0.5 rounded ${colors.bg} ${colors.text}`} title={`Status: ${issue.status}`}>
                      {issue.status}
                    </span>
                    {issue.restarts > 0 && (
                      <span className="text-xs text-muted-foreground" title={`Pod has restarted ${issue.restarts} times`}>
                        {issue.restarts} restarts
                      </span>
                    )}
                  </div>
                  {(issue.issues || []).length > 0 && (
                    <p className="text-xs text-muted-foreground mt-1 truncate" title={(issue.issues || []).join(', ')}>
                      {(issue.issues || []).join(', ')}
                    </p>
                  )}
                </div>
                {/* AI Diagnose, Repair & Ask actions */}
                <CardAIActions
                  resource={{
                    kind: 'Pod',
                    name: issue.name,
                    namespace: issue.namespace,
                    cluster: issue.cluster || 'default',
                    status: issue.status,
                  }}
                  issues={(issue.issues || []).map(msg => ({ name: issue.status, message: msg }))}
                  additionalContext={{ restarts: issue.restarts }}
                />
              </div>
            </CardListItem>
          )
        })}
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

      <LimitedAccessWarning hasError={!!error} className="mt-2" />
    </div>
  )
}

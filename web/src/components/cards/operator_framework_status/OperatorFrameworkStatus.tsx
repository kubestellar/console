import { AlertTriangle, CheckCircle, Clock, Layers, Package, RefreshCw } from 'lucide-react'
import { cn } from '../../../lib/cn'
import { OperatorFrameworkResource } from '../../../hooks/useMCP'
import { useCachedOperatorFramework } from '../../../hooks/useCachedData'
import { Skeleton } from '../../ui/Skeleton'
import { ClusterBadge } from '../../ui/ClusterBadge'
import { StatusBadge } from '../../ui/StatusBadge'
import { useCardLoadingState } from '../CardDataContext'
import { useCardData, useCardFilters, commonComparators, type SortDirection } from '../../../lib/cards/cardHooks'
import {
  CardSearchInput,
  CardControlsRow,
  CardPaginationFooter } from '../../../lib/cards/CardComponents'
import { useTranslation } from 'react-i18next'

interface OperatorFrameworkStatusProps {
  config?: {
    cluster?: string
  }
}

type SortByOption = 'kind' | 'name' | 'phase' | 'namespace'

const SORT_OPTIONS_KEYS = [
  { value: 'kind' as const, labelKey: 'operatorFramework.kind' as const },
  { value: 'name' as const, labelKey: 'common:common.name' as const },
  { value: 'phase' as const, labelKey: 'operatorFramework.phase' as const },
  { value: 'namespace' as const, labelKey: 'operatorFramework.namespace' as const },
]

const SORT_COMPARATORS = {
  kind: commonComparators.string<OperatorFrameworkResource>('kind'),
  name: commonComparators.string<OperatorFrameworkResource>('name'),
  phase: commonComparators.string<OperatorFrameworkResource>('phase'),
  namespace: commonComparators.string<OperatorFrameworkResource>('namespace') }

// Shared filter config for counting and display
const FILTER_CONFIG = {
  searchFields: ['name', 'namespace', 'kind', 'phase', 'source'] as (keyof OperatorFrameworkResource)[],
  clusterField: 'cluster' as keyof OperatorFrameworkResource,
  storageKey: 'operator-framework-status' }

// Phases that need operator attention: an install plan waiting for approval
// or failed, or a catalog source not in a READY connection state.
const ATTENTION_PHASES = new Set([
  'RequiresApproval',
  'Failed',
  'Installing',
  'Connecting',
])

function phaseNeedsAttention(phase: string): boolean {
  if (ATTENTION_PHASES.has(phase)) return true
  // Catalog source connection states arrive in various shapes; anything
  // that is not an explicit READY/Complete when it carries an error marker
  // counts. A straightforward uppercase READY check covers the common path.
  return phase !== '' && !['READY', 'Complete', 'Succeeded'].includes(phase) && /fail|error|timeout/i.test(phase)
}

export function OperatorFrameworkStatus({ config: _config }: OperatorFrameworkStatusProps) {
  const { t } = useTranslation(['cards', 'common'])
  const SORT_OPTIONS = SORT_OPTIONS_KEYS.map(opt => ({ value: opt.value, label: String(t(opt.labelKey)) }))

  // Fetch install plans + catalog sources across all clusters
  const { operatorFramework: rawResources, isLoading, isRefreshing, consecutiveFailures, isFailed, isDemoFallback: isDemoData, retryFetch, lastRefresh } = useCachedOperatorFramework(undefined)

  const rawResourcesArray = rawResources || []

  // Report loading state to CardWrapper for skeleton/refresh behavior
  const hasData = rawResourcesArray.length > 0
  const { showSkeleton, showEmptyState, loadingTimedOut } = useCardLoadingState({
    isLoading: isLoading && !hasData,
    isRefreshing,
    hasAnyData: hasData,
    isFailed: isFailed && !hasData,
    consecutiveFailures,
    isDemoData,
    lastRefresh })

  // Use useCardFilters for summary counts (globally filtered, before local search/pagination)
  const { filtered: globalFilteredResources } = useCardFilters(rawResourcesArray, FILTER_CONFIG)

  const {
    items: resources,
    totalItems,
    currentPage,
    totalPages,
    itemsPerPage,
    goToPage,
    needsPagination,
    setItemsPerPage,
    filters: {
      search: searchQuery,
      setSearch: setSearchQuery,
      localClusterFilter,
      toggleClusterFilter,
      clearClusterFilter,
      availableClusters,
      showClusterFilter,
      setShowClusterFilter,
      clusterFilterRef },
    sorting: {
      sortBy,
      setSortBy,
      sortDirection,
      setSortDirection },
    containerRef,
    containerStyle } = useCardData<OperatorFrameworkResource, SortByOption>(rawResourcesArray, {
    filter: {
      searchFields: ['name', 'namespace', 'kind', 'phase', 'source'] as (keyof OperatorFrameworkResource)[],
      clusterField: 'cluster',
      storageKey: 'operator-framework-status' },
    sort: {
      defaultField: 'kind',
      defaultDirection: 'asc' as SortDirection,
      comparators: SORT_COMPARATORS },
    defaultLimit: 5 })

  // Summary counts from globally filtered data (before local search/pagination)
  const { installPlanCount, catalogSourceCount, attentionCount } = {
    installPlanCount: globalFilteredResources.filter(r => r.kind === 'InstallPlan').length,
    catalogSourceCount: globalFilteredResources.filter(r => r.kind === 'CatalogSource').length,
    attentionCount: globalFilteredResources.filter(r => phaseNeedsAttention(r.phase)).length }

  if (showSkeleton) {
    return (
      <div className="h-full flex flex-col min-h-card">
        <div className="flex flex-wrap items-center justify-between gap-y-2 mb-4">
          <Skeleton variant="text" width={150} height={20} />
          <Skeleton variant="rounded" width={120} height={32} />
        </div>
        <div className="space-y-2">
          <Skeleton variant="rounded" height={60} />
          <Skeleton variant="rounded" height={60} />
          <Skeleton variant="rounded" height={60} />
        </div>
      </div>
    )
  }

  if (showEmptyState) {
    if (isFailed || loadingTimedOut) {
      return (
        <div className="h-full flex flex-col items-center justify-center min-h-card text-muted-foreground gap-3">
          <AlertTriangle className="w-8 h-8 text-red-400" />
          <p className="text-sm">{t('operatorFramework.errorLoading', 'Unable to load Operator Framework resources')}</p>
          <p className="text-xs">{t('operatorFramework.errorLoadingHint', 'Failed after {{count}} attempts', { count: consecutiveFailures })}</p>
          <button
            onClick={() => retryFetch()}
            disabled={isRefreshing}
            className="mt-1 flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-purple-500/20 text-purple-400 hover:bg-purple-500/30 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RefreshCw className={cn('w-3 h-3', isRefreshing && 'animate-spin')} />
            {t('common:common.retry', 'Retry')}
          </button>
        </div>
      )
    }
    return (
      <div className="h-full flex flex-col items-center justify-center min-h-card text-muted-foreground">
        <p className="text-sm">{t('operatorFramework.noResources')}</p>
        <p className="text-xs mt-1">{t('operatorFramework.noResourcesHint')}</p>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col min-h-card content-loaded">
      {/* Controls - single row */}
      <div className="flex flex-wrap items-center justify-between gap-y-2 mb-4">
        <div className="flex items-center gap-2">
          {attentionCount > 0 && (
            <StatusBadge color="orange">
              {t('operatorFramework.nNeedsAttention', { count: attentionCount })}
            </StatusBadge>
          )}
        </div>
        <CardControlsRow
          clusterIndicator={localClusterFilter.length > 0 ? {
            selectedCount: localClusterFilter.length,
            totalCount: availableClusters.length } : undefined}
          clusterFilter={{
            availableClusters,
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

      {availableClusters.length > 0 && (
        <>
          {/* Scope badge */}
          <div className="flex items-center gap-2 mb-4">
            {localClusterFilter.length === 1 ? (
              <ClusterBadge cluster={localClusterFilter[0]} />
            ) : localClusterFilter.length > 1 ? (
              <StatusBadge color="blue" size="md" rounded="full">
                {t('operatorFramework.nClustersSelected', { count: localClusterFilter.length })}
              </StatusBadge>
            ) : (
              <StatusBadge color="blue" size="md" rounded="full">
                {t('operatorFramework.allClusters', { count: availableClusters.length })}
              </StatusBadge>
            )}
          </div>

          {/* Local Search */}
          <CardSearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder={t('operatorFramework.searchResources')}
            className="mb-4"
          />

          {/* Summary badges */}
          <div className="flex gap-2 mb-4 text-xs">
            <div className="flex items-center gap-1 px-2 py-1 rounded-full bg-blue-500/10 text-blue-400">
              <Package className="w-3 h-3" />
              <span>{t('operatorFramework.nInstallPlans', { count: installPlanCount })}</span>
            </div>
            <div className="flex items-center gap-1 px-2 py-1 rounded-full bg-cyan-500/10 text-cyan-400">
              <Layers className="w-3 h-3" />
              <span>{t('operatorFramework.nCatalogSources', { count: catalogSourceCount })}</span>
            </div>
            {attentionCount > 0 && (
              <div className="flex items-center gap-1 px-2 py-1 rounded-full bg-orange-500/10 text-orange-400">
                <Clock className="w-3 h-3" />
                <span>{t('operatorFramework.nNeedsAttention', { count: attentionCount })}</span>
              </div>
            )}
          </div>

          {/* Resource list */}
          <div ref={containerRef} className="flex-1 space-y-2 overflow-y-auto" style={containerStyle}>
            {resources.map((resource) => {
              const needsAttention = phaseNeedsAttention(resource.phase)
              return (
                <div
                  key={`${resource.cluster || 'unknown'}-${resource.namespace}-${resource.kind}-${resource.name}`}
                  className={`p-3 rounded-lg transition-colors ${needsAttention ? 'bg-orange-500/10 border border-orange-500/20' : 'bg-secondary/30'}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-y-2 mb-1">
                    <div className="flex items-center gap-2">
                      {resource.cluster && (
                        <ClusterBadge cluster={resource.cluster} size="sm" />
                      )}
                      <span className="text-sm text-foreground font-medium">{resource.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {needsAttention ? (
                        <Clock className="w-3 h-3 text-orange-400" />
                      ) : (
                        <CheckCircle className="w-3 h-3 text-green-400" />
                      )}
                      <span className={`text-xs px-1.5 py-0.5 rounded ${
                        needsAttention
                          ? 'bg-orange-500/20 text-orange-400'
                          : 'bg-green-500/20 text-green-400'
                      }`}>
                        {resource.phase}
                      </span>
                    </div>
                  </div>
                  <div className="text-xs text-muted-foreground space-y-0.5">
                    <div className="flex flex-wrap items-center justify-between gap-y-2">
                      <span>{t('operatorFramework.kindLabel')}: {resource.kind}</span>
                      <span>{resource.namespace}</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-y-2">
                      <span className="truncate">{t('operatorFramework.sourceLabel')}: {resource.source || '-'}</span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Pagination */}
          <CardPaginationFooter
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={totalItems}
            itemsPerPage={typeof itemsPerPage === 'number' ? itemsPerPage : totalItems}
            onPageChange={goToPage}
            needsPagination={needsPagination && itemsPerPage !== 'unlimited'}
          />

          {/* Footer */}
          <div className="mt-4 pt-3 border-t border-border/50 text-xs text-muted-foreground">
            {t('operatorFramework.footer', { count: totalItems, scope: localClusterFilter.length === 1 ? localClusterFilter[0] : t('operatorFramework.nClustersScope', { count: availableClusters.length }) })}
          </div>
        </>
      )}
    </div>
  )
}

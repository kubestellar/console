import { Package } from 'lucide-react'
import { useClusters } from '../../hooks/useMCP'
import { useCachedHelmReleases } from '../../hooks/useCachedData'
import { ClusterBadge } from '../ui/ClusterBadge'
import { RefreshIndicator } from '../ui/RefreshIndicator'
import { CardSkeleton, CardSearchInput, CardControlsRow, CardPaginationFooter } from '../../lib/cards/CardComponents'
import { useCardData, commonComparators } from '../../lib/cards/cardHooks'
import { useCardLoadingState } from './CardDataContext'
import { useTranslation } from 'react-i18next'

interface ChartVersionsProps {
  config?: {
    cluster?: string
  }
}

interface ChartInfo {
  name: string
  chart: string
  version: string
  namespace: string
  cluster?: string
}

type SortByOption = 'name' | 'chart' | 'namespace'

const SORT_OPTIONS = [
  { value: 'name' as const, label: 'Name' },
  { value: 'chart' as const, label: 'Chart' },
  { value: 'namespace' as const, label: 'Namespace' },
]

export function ChartVersions({ config: _config }: ChartVersionsProps) {
  const { t } = useTranslation()
  const { isLoading: clustersLoading } = useClusters()

  // Fetch ALL Helm releases once - filter locally
  const {
    releases: allHelmReleases,
    isLoading: releasesLoading,
    isFailed,
    consecutiveFailures,
    isDemoFallback: isDemoData,
    isRefreshing,
    lastRefresh } = useCachedHelmReleases()

  // Report loading state to CardWrapper for skeleton/refresh behavior
  const { showSkeleton, showEmptyState } = useCardLoadingState({
    isLoading: clustersLoading || releasesLoading,
    isRefreshing,
    hasAnyData: allHelmReleases.length > 0,
    isFailed,
    consecutiveFailures,
    isDemoData,
    lastRefresh })

  // Transform Helm releases to chart info
  const allCharts: ChartInfo[] = allHelmReleases.map(r => {
      // Parse chart name and version (e.g., "prometheus-25.8.0" -> chart: "prometheus", version: "25.8.0")
      const chartParts = r.chart.match(/^(.+)-(\d+\.\d+\.\d+.*)$/)
      const chartName = chartParts ? chartParts[1] : r.chart
      const chartVersion = chartParts ? chartParts[2] : ''

      return {
        name: r.name,
        chart: chartName,
        version: chartVersion,
        namespace: r.namespace,
        cluster: r.cluster }
    })

  // Use shared card data hook for filtering, sorting, and pagination
  const {
    items: charts,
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
    containerStyle } = useCardData<ChartInfo, SortByOption>(allCharts, {
    filter: {
      searchFields: ['name', 'chart', 'namespace', 'version'],
      clusterField: 'cluster',
      storageKey: 'chart-versions' },
    sort: {
      defaultField: 'name',
      defaultDirection: 'asc',
      comparators: {
        name: commonComparators.string('name'),
        chart: commonComparators.string('chart'),
        namespace: commonComparators.string('namespace') } },
    defaultLimit: 5 })

  // Count unique charts
  const uniqueCharts = new Set(allCharts.map(c => c.chart)).size

  if (showSkeleton) {
    return <CardSkeleton type="list" rows={3} showHeader rowHeight={50} />
  }

  if (showEmptyState) {
    return (
      <div className="h-full flex flex-col items-center justify-center min-h-card text-muted-foreground">
        <p className="text-sm">{t('chartVersions.noCharts', 'No Helm charts')}</p>
        <p className="text-xs mt-1">{t('chartVersions.installCharts', 'Install Helm charts to track versions')}</p>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col min-h-card content-loaded">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-y-2 mb-4">
        <RefreshIndicator
          isRefreshing={isRefreshing}
          lastUpdated={lastRefresh ? new Date(lastRefresh) : null}
          size="sm"
          showLabel={true}
        />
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

      {availableClustersForFilter.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
          No clusters available
        </div>
      ) : (
        <>
          {/* Local Search */}
          <CardSearchInput
            value={localSearch}
            onChange={setLocalSearch}
            placeholder={t('common.searchCharts')}
            className="mb-4"
          />

          {/* Summary */}
          <div className="flex gap-2 mb-4">
            <div className="flex-1 p-2 rounded-lg bg-green-500/10 text-center">
              <span className="text-lg font-bold text-green-400">{allCharts.length}</span>
              <p className="text-xs text-muted-foreground">Releases</p>
            </div>
            <div className="flex-1 p-2 rounded-lg bg-blue-500/10 text-center">
              <span className="text-lg font-bold text-blue-400">{uniqueCharts}</span>
              <p className="text-xs text-muted-foreground">Unique Charts</p>
            </div>
          </div>

          {/* Charts list */}
          <div ref={containerRef} className="flex-1 space-y-2 overflow-y-auto" style={containerStyle}>
            {charts.length === 0 ? (
              <div className="flex items-center justify-center text-muted-foreground text-sm py-4">
                {allCharts.length > 0 ? t('cards:chartVersions.noMatchingReleases') : 'No Helm releases found'}
              </div>
            ) : (
              charts.map((chart, idx) => (
                <div
                  key={`${chart.cluster}-${chart.namespace}-${chart.name}-${idx}`}
                  className="p-3 rounded-lg bg-secondary/30 hover:bg-secondary/50 transition-colors"
                >
                  <div className="flex flex-wrap items-center justify-between gap-y-2 mb-1 gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <Package className="w-4 h-4 text-green-400 shrink-0" />
                      <span className="text-sm text-foreground font-medium truncate">{chart.name}</span>
                    </div>
                    {chart.cluster && <ClusterBadge cluster={chart.cluster} size="sm" />}
                  </div>
                  <div className="flex items-center gap-4 ml-6 text-xs text-muted-foreground min-w-0 overflow-hidden">
                    <span className="truncate" title={`Chart: ${chart.chart}`}>{chart.chart}</span>
                    {chart.version && <span className="shrink-0" title={`Version: ${chart.version}`}>v{chart.version}</span>}
                    <span className="truncate" title={`Namespace: ${chart.namespace}`}>{chart.namespace}</span>
                  </div>
                </div>
              ))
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
            {localClusterFilter.length > 0
              ? t('chartVersions.releasesInClusters', '{{count}} releases in {{clusters}} cluster(s)', { count: totalItems, clusters: localClusterFilter.length })
              : t('chartVersions.releasesAllClusters', '{{count}} releases across all clusters', { count: allCharts.length })}
          </div>
        </>
      )}
    </div>
  )
}

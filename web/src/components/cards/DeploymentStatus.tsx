import { useMemo } from 'react'
import { CheckCircle, Clock, XCircle, ChevronRight, Filter, Server, Layers } from 'lucide-react'
import { ClusterBadge } from '../ui/ClusterBadge'
import { useDrillDownActions } from '../../hooks/useDrillDown'
import { useCachedDeployments } from '../../hooks/useCachedData/coreResourceHooks'
import { Pagination } from '../ui/Pagination'
import { CardControls } from '../ui/CardControls'
import { Skeleton } from '../ui/Skeleton'
import type { Deployment } from '../../hooks/useMCP'
import { useCardLoadingState } from './CardDataContext'
import { CardClusterFilter, CardSearchInput, CardAIActions, CardEmptyState } from '../../lib/cards/CardComponents'
import { useCardData, useCardFilters, useStatusFilter, commonComparators, type SortDirection } from '../../lib/cards/cardHooks'
import { useTranslation } from 'react-i18next'
import { extractImageTag } from '../../lib/gpu'

type StatusFilter = 'all' | 'running' | 'deploying' | 'failed'
type SortByOption = 'status' | 'name' | 'cluster'

const SORT_OPTIONS = [
  { value: 'status' as const, label: 'Status' },
  { value: 'name' as const, label: 'Name' },
  { value: 'cluster' as const, label: 'Cluster' },
]

const statusOrder: Record<string, number> = { failed: 0, deploying: 1, running: 2 }

const statusConfig = {
  running: {
    icon: CheckCircle,
    color: 'text-green-400',
    bg: 'bg-green-500/20',
    barColor: 'bg-green-500',
    label: 'Running' },
  deploying: {
    icon: Clock,
    color: 'text-yellow-400',
    bg: 'bg-yellow-500/20',
    barColor: 'bg-yellow-500',
    label: 'Deploying' },
  failed: {
    icon: XCircle,
    color: 'text-red-400',
    bg: 'bg-red-500/20',
    barColor: 'bg-red-500',
    label: 'Failed' } }

// Shared filter config for counting and display
const FILTER_CONFIG = {
  searchFields: ['name', 'namespace', 'cluster', 'image'] as (keyof Deployment)[],
  clusterField: 'cluster' as keyof Deployment,
  statusField: 'status' as keyof Deployment,
  storageKey: 'deployment-status' }

// Hoisted to module scope so the object reference is stable across renders.
// Passing an inline object into useCardData invalidates its internal useMemo
// deps every render and caused "Maximum update depth exceeded" on the home
// dashboard default-6 card.
const CARD_DATA_FILTER_CONFIG = {
  searchFields: ['name', 'namespace', 'cluster'] as (keyof Deployment)[],
  clusterField: 'cluster' as keyof Deployment,
  statusField: 'status' as keyof Deployment,
  storageKey: 'deployment-status' } as const

const CARD_DATA_SORT_CONFIG = {
  defaultField: 'status' as const,
  defaultDirection: 'asc' as SortDirection,
  comparators: {
    status: commonComparators.statusOrder<Deployment>('status', statusOrder),
    name: commonComparators.string<Deployment>('name'),
    cluster: commonComparators.string<Deployment>('cluster') } } as const

// Default rows per page before pagination kicks in
const DEFAULT_PAGE_LIMIT = 5

export function DeploymentStatus() {
  const { t } = useTranslation()
  const { drillToDeployment } = useDrillDownActions()
  const {
    deployments: allDeployments,
    isLoading: hookLoading,
    isRefreshing,
    isDemoFallback,
    isFailed,
    consecutiveFailures,
    lastRefresh } = useCachedDeployments()

  // Report data state to CardWrapper for failure badge rendering
  const hasData = allDeployments.length > 0
  const { showSkeleton, showEmptyState } = useCardLoadingState({
    isLoading: hookLoading && !hasData,
    isRefreshing,
    isDemoData: isDemoFallback,
    hasAnyData: hasData,
    isFailed: isFailed && !hasData,
    consecutiveFailures,
    lastRefresh })
  const isLoading = showSkeleton

  // Card-specific status filter (kept as separate hook)
  const { statusFilter, setStatusFilter } = useStatusFilter({
    statuses: ['all', 'running', 'deploying', 'failed'] as const,
    defaultStatus: 'all',
    storageKey: 'deployment-status' })

  // Use useCardFilters for status counts (globally filtered, before status chip/search)
  const { filtered: globalFilteredDeployments } = useCardFilters(allDeployments, FILTER_CONFIG)

  // Status counts (from globally filtered data, before status chip)
  const statusCounts = {
    all: globalFilteredDeployments.length,
    running: globalFilteredDeployments.filter((d) => d.status === 'running').length,
    deploying: globalFilteredDeployments.filter((d) => d.status === 'deploying').length,
    failed: globalFilteredDeployments.filter((d) => d.status === 'failed').length }

  // Pre-filter by status chip before passing to useCardData.
  // Memoized so the array reference stays stable across renders when the
  // source data and status filter are unchanged — otherwise downstream
  // useMemo dependencies in useCardData invalidate every render.
  const statusPreFiltered = useMemo(() => {
    if (statusFilter === 'all') return allDeployments
    return allDeployments.filter((d) => d.status === statusFilter)
  }, [allDeployments, statusFilter])

  const cardDataConfig = useMemo(
    () => ({
      filter: CARD_DATA_FILTER_CONFIG,
      sort: CARD_DATA_SORT_CONFIG,
      defaultLimit: DEFAULT_PAGE_LIMIT }),
    []
  )

  // Use shared card data hook for filtering, sorting, and pagination
  const {
    items: paginatedDeployments,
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
    containerStyle } = useCardData<Deployment, SortByOption>(statusPreFiltered, cardDataConfig)

  // Handle filter changes (reset page)
  const handleFilterChange = (newFilter: StatusFilter) => {
    setStatusFilter(newFilter)
    goToPage(1)
  }

  const handleSearchChange = (query: string) => {
    setSearchQuery(query)
  }

  const handleDeploymentClick = (deployment: Deployment) => {
    const clusterName = deployment.cluster || 'unknown'
    drillToDeployment(clusterName, deployment.namespace, deployment.name, {
      status: deployment.status,
      version: extractImageTag(deployment.image),
      replicas: deployment.replicas,
      readyReplicas: deployment.readyReplicas,
      progress: deployment.progress })
  }

  if (isLoading) {
    return (
      <div className="h-full flex flex-col min-h-card">
        <div className="flex flex-wrap items-center justify-between gap-y-2 mb-2">
          <Skeleton variant="text" width={100} height={16} />
          <Skeleton variant="rounded" width={80} height={28} />
        </div>
        <Skeleton variant="rounded" height={32} className="mb-2" />
        <div className="space-y-2">
          <Skeleton variant="rounded" height={70} />
          <Skeleton variant="rounded" height={70} />
          <Skeleton variant="rounded" height={70} />
        </div>
      </div>
    )
  }

  if (showEmptyState && globalFilteredDeployments.length === 0) {
    return (
      <CardEmptyState
        icon={Layers}
        title="No deployments found"
        message="Deploy workloads to your clusters to see their status here."
      />
    )
  }

  return (
    <div className="h-full flex flex-col min-h-0 content-loaded">
      {/* Header with controls */}
      <div className="flex flex-wrap items-center justify-between gap-y-2 mb-2 shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-muted-foreground">
            {statusCounts.all} deployments
          </span>
        </div>
        <div className="flex items-center gap-2">
          {/* Cluster count indicator */}
          {localClusterFilter.length > 0 && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground bg-secondary/50 px-1.5 py-0.5 rounded">
              <Server className="w-3 h-3" />
              {localClusterFilter.length}/{availableClusters.length}
            </span>
          )}

          {/* Cluster filter dropdown */}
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

          <CardControls
            limit={itemsPerPage}
            onLimitChange={setItemsPerPage}
            sortBy={sortBy}
            sortOptions={SORT_OPTIONS}
            onSortChange={setSortBy}
            sortDirection={sortDirection}
            onSortDirectionChange={setSortDirection}
          />
        </div>
      </div>

      {/* Search and Status Filter Pills */}
      <div className="flex flex-col gap-2 mb-3 shrink-0">
        <CardSearchInput
          value={searchQuery}
          onChange={handleSearchChange}
          placeholder={t('common.searchDeployments')}
        />

        <div className="flex items-center gap-1 flex-wrap">
          <Filter className="w-3.5 h-3.5 text-muted-foreground mr-1" />
          {(['all', 'running', 'deploying', 'failed'] as StatusFilter[]).map((status) => {
            const count = statusCounts[status]
            const isActive = statusFilter === status
            const statusStyle = status === 'all' ? null : statusConfig[status]

            return (
              <button
                key={status}
                onClick={() => handleFilterChange(status)}
                className={`flex items-center gap-1 px-2 py-1 text-xs rounded-md border transition-colors ${
                  isActive
                    ? 'bg-purple-500/20 border-purple-500/30 text-purple-400'
                    : 'bg-secondary/50 border-border text-muted-foreground hover:text-foreground hover:bg-secondary'
                }`}
              >
                {statusStyle && <statusStyle.icon className={`w-3 h-3 ${isActive ? statusStyle.color : ''}`} />}
                <span className="capitalize">{status}</span>
                <span className={`px-1 rounded text-2xs ${isActive ? 'bg-purple-500/30' : 'bg-secondary'}`}>
                  {count}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Deployments list */}
      <div ref={containerRef} className="flex-1 space-y-1.5 overflow-y-auto min-h-card-content" style={containerStyle}>
        {paginatedDeployments.length === 0 ? (
          <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
            No deployments match the current filters
          </div>
        ) : (
          paginatedDeployments.map((deployment, idx) => {
            const config = statusConfig[deployment.status as keyof typeof statusConfig] || statusConfig.running
            const StatusIcon = config.icon
            const clusterName = deployment.cluster || 'unknown'
            const version = extractImageTag(deployment.image)

            return (
              <div
                key={`${deployment.cluster}-${deployment.namespace}-${deployment.name}`}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }}
                onClick={() => handleDeploymentClick(deployment)}
                className={`p-3 rounded-lg border border-border/50 cursor-pointer hover:bg-secondary/50 hover:border-border transition-colors group ${idx % 2 === 0 ? 'bg-secondary/20' : 'bg-secondary/40'}`}
                title={`Click to view details for ${deployment.name}`}
              >
                <div className="flex items-start justify-between mb-1.5 gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 mb-0.5 min-w-0">
                      <ClusterBadge cluster={clusterName} />
                      <span className="text-xs text-muted-foreground truncate">{deployment.namespace}</span>
                      <StatusIcon className={`w-3.5 h-3.5 shrink-0 ${config.color}`} />
                    </div>
                    <span className="text-sm font-medium text-foreground truncate block">
                      {deployment.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="text-right">
                      <div className="flex items-center gap-1 text-xs">
                        <span className="text-foreground">{version}</span>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {deployment.readyReplicas}/{deployment.replicas} ready
                      </span>
                    </div>
                    {/* AI Diagnose, Repair & Ask for failed deployments */}
                    {deployment.status === 'failed' && (
                      <CardAIActions
                        resource={{
                          kind: 'Deployment',
                          name: deployment.name,
                          namespace: deployment.namespace,
                          cluster: clusterName,
                          status: deployment.status }}
                        issues={[{ name: 'Failed', message: `${deployment.readyReplicas}/${deployment.replicas} replicas ready` }]}
                        additionalContext={{ image: deployment.image, progress: deployment.progress }}
                      />
                    )}
                    <ChevronRight className="w-4 h-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                </div>

                {/* Progress bar */}
                <div className="h-1 bg-secondary rounded-full overflow-hidden">
                  <div
                    className={`h-full ${config.barColor} transition-all duration-500`}
                    style={{ width: `${deployment.progress}%` }}
                  />
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Pagination */}
      {needsPagination && itemsPerPage !== 'unlimited' && (
        <div className="pt-2 border-t border-border/50 mt-2 shrink-0">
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

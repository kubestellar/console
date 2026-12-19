import { useMemo } from 'react'
import { CheckCircle, AlertTriangle, Clock } from 'lucide-react'
import type { PVC } from '../../hooks/useMCP'
import { useCachedPVCs } from '../../hooks/useCachedData'
import { useGlobalFilters } from '../../hooks/useGlobalFilters'
import { useDemoMode } from '../../hooks/useDemoMode'
import { useCardLoadingState } from './CardDataContext'
import { useCardData, commonComparators } from '../../lib/cards/cardHooks'
import { compareDurations } from '../../lib/cards/valueComparators'
import { CardSearchInput, CardControlsRow, CardPaginationFooter, CardAIActions } from '../../lib/cards/CardComponents'
import { ClusterBadge } from '../ui/ClusterBadge'
import { RefreshIndicator } from '../ui/RefreshIndicator'
import { useTranslation } from 'react-i18next'
import { DynamicCardErrorBoundary } from './DynamicCardErrorBoundary'

type SortByOption = 'status' | 'name' | 'capacity' | 'age'

const SORT_OPTIONS = [
  { value: 'status' as const, label: 'Status' },
  { value: 'name' as const, label: 'Name' },
  { value: 'capacity' as const, label: 'Capacity' },
  { value: 'age' as const, label: 'Age' },
]

const STATUS_ORDER: Record<string, number> = { failed: 0, lost: 0, pending: 1, bound: 2 }

// Parse capacity string to bytes for sorting
function parseCapacity(capacity?: string): number {
  if (!capacity) return 0
  const match = capacity.match(/^(\d+(?:\.\d+)?)\s*(Ki|Mi|Gi|Ti|Pi)?$/i)
  if (!match) return 0
  const value = parseFloat(match[1])
  const unit = (match[2] || '').toLowerCase()
  const multipliers: Record<string, number> = {
    '': 1,
    'ki': 1024,
    'mi': 1024 * 1024,
    'gi': 1024 * 1024 * 1024,
    'ti': 1024 * 1024 * 1024 * 1024,
    'pi': 1024 * 1024 * 1024 * 1024 * 1024,
  }
  return value * (multipliers[unit] || 1)
}

const PVC_SORT_COMPARATORS = {
  status: (a: PVC, b: PVC) => (STATUS_ORDER[(a.status ?? '').toLowerCase()] ?? 1) - (STATUS_ORDER[(b.status ?? '').toLowerCase()] ?? 1),
  name: commonComparators.string<PVC>('name'),
  capacity: (a: PVC, b: PVC) => parseCapacity(b.capacity) - parseCapacity(a.capacity),
  age: (a: PVC, b: PVC) => compareDurations(a.age, b.age),
}

function getStatusIcon(status: string) {
  switch ((status ?? '').toLowerCase()) {
    case 'bound':
      return <CheckCircle className="w-3 h-3 text-green-400" />
    case 'pending':
      return <Clock className="w-3 h-3 text-yellow-400" />
    default:
      return <AlertTriangle className="w-3 h-3 text-red-400" />
  }
}

function getStatusColor(status: string) {
  switch ((status ?? '').toLowerCase()) {
    case 'bound':
      return 'text-green-400'
    case 'pending':
      return 'text-yellow-400'
    default:
      return 'text-red-400'
  }
}

function PVCStatusInternal() {
  const { t } = useTranslation(['common', 'cards'])
  const { pvcs: allPVCs, isLoading, isRefreshing, error, consecutiveFailures, isFailed, isDemoFallback, lastRefresh } = useCachedPVCs()
  const { selectedClusters, isAllClustersSelected } = useGlobalFilters()
  const { isDemoMode: demoMode } = useDemoMode()

  // Apply global cluster filters so PVC counts match the StorageOverview card (#7457).
  // Previously this card ignored global filters, causing count discrepancies.
  const pvcs = useMemo(() => {
    if (isAllClustersSelected) return allPVCs
    return allPVCs.filter(p => p.cluster && selectedClusters.includes(p.cluster))
  }, [allPVCs, selectedClusters, isAllClustersSelected])

  // Report card data state (lastRefresh flows to CardWrapper header "Updated Xm ago")
  const hasData = pvcs.length > 0
  const { showSkeleton, showEmptyState } = useCardLoadingState({
    isLoading: isLoading && !hasData,
    isRefreshing,
    hasAnyData: hasData,
    isFailed,
    consecutiveFailures,
    isDemoData: isDemoFallback || demoMode,
    lastRefresh,
  })

  const {
    items: displayPVCs,
    totalItems,
    currentPage,
    totalPages,
    itemsPerPage,
    goToPage,
    needsPagination,
    setItemsPerPage,
    filters: {
      search,
      setSearch,
      localClusterFilter,
      toggleClusterFilter,
      clearClusterFilter,
      availableClusters,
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
  } = useCardData<PVC, SortByOption>(pvcs, {
    filter: {
      searchFields: ['name', 'namespace', 'cluster', 'storageClass'],
      clusterField: 'cluster',
      storageKey: 'pvc-status',
    },
    sort: {
      defaultField: 'status',
      defaultDirection: 'asc',
      comparators: PVC_SORT_COMPARATORS,
    },
    defaultLimit: 10,
  })

  // Stats based on filtered data (approximate: apply local cluster filter + search to pvcs)
  const stats = useMemo(() => {
    let result = pvcs

    // Apply local cluster filter
    if (localClusterFilter.length > 0) {
      result = result.filter(pvc => {
        const clusterName = pvc.cluster || ''
        return localClusterFilter.includes(clusterName)
      })
    }

    // Apply search filter
    if (search.trim()) {
      const query = search.toLowerCase()
      result = result.filter(pvc =>
        pvc.name.toLowerCase().includes(query) ||
        pvc.namespace.toLowerCase().includes(query) ||
        (pvc.cluster?.toLowerCase() || '').includes(query) ||
        (pvc.storageClass?.toLowerCase() || '').includes(query)
      )
    }

    const bound = result.filter(p => p.status === 'Bound').length
    const pending = result.filter(p => p.status === 'Pending').length
    return {
      total: result.length,
      bound,
      pending,
      // Count all PVCs that are neither Bound nor Pending as failed (#7464).
      // Previously only 'Lost' was counted, missing 'Failed' and other error states.
      failed: result.length - bound - pending,
    }
  }, [pvcs, localClusterFilter, search])

  if (showSkeleton) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="animate-pulse text-muted-foreground">Loading PVCs...</div>
      </div>
    )
  }

  if (showEmptyState) {
    // Distinguish between "no data exists" and "failed to fetch data"
    if (isFailed || error) {
      return (
        <div className="h-full flex flex-col items-center justify-center min-h-card text-muted-foreground">
          <AlertTriangle className="w-8 h-8 mb-2 text-red-400 opacity-70" />
          <p className="text-sm text-red-400">Failed to load PVC data</p>
          <p className="text-xs mt-1">{error || 'Check cluster connectivity and try again'}</p>
        </div>
      )
    }
    return (
      <div className="h-full flex flex-col items-center justify-center min-h-card text-muted-foreground">
        <p className="text-sm">No PVCs</p>
        <p className="text-xs mt-1">Persistent Volume Claims will appear here</p>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col">
      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-y-2 mb-4">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-muted-foreground">{totalItems} PVCs</span>
          <RefreshIndicator
            isRefreshing={isRefreshing}
            lastUpdated={lastRefresh ? new Date(lastRefresh) : null}
            size="sm"
            showLabel={false}
          />
        </div>
        <CardControlsRow
          clusterIndicator={localClusterFilter.length > 0 ? {
            selectedCount: localClusterFilter.length,
            totalCount: availableClusters.length,
          } : undefined}
          clusterFilter={{
            availableClusters,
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
            onSortChange: (value: string) => setSortBy(value as SortByOption),
            sortDirection,
            onSortDirectionChange: setSortDirection,
          }}
        />
      </div>

      {/* Local Search */}
      <CardSearchInput
        value={search}
        onChange={setSearch}
        placeholder={t('cards:pvcStatus.searchPlaceholder')}
        className="mb-4"
      />

      {/* Stats row */}
      <div className="grid grid-cols-2 @md:grid-cols-4 gap-2 mb-4">
        <div className="p-2 rounded-lg bg-secondary/50 text-center">
          <div className="text-lg font-bold text-foreground">{stats.total}</div>
          <div className="text-xs text-muted-foreground">{t('common.total')}</div>
        </div>
        <div className="p-2 rounded-lg bg-green-500/10 text-center">
          <div className="text-lg font-bold text-green-400">{stats.bound}</div>
          <div className="text-xs text-muted-foreground">Bound</div>
        </div>
        <div className="p-2 rounded-lg bg-yellow-500/10 text-center">
          <div className="text-lg font-bold text-yellow-400">{stats.pending}</div>
          <div className="text-xs text-muted-foreground">{t('common.pending')}</div>
        </div>
        <div className="p-2 rounded-lg bg-red-500/10 text-center">
          <div className="text-lg font-bold text-red-400">{stats.failed}</div>
          <div className="text-xs text-muted-foreground">{t('common.failed')}</div>
        </div>
      </div>

      {/* PVC List */}
      <div ref={containerRef} className="flex-1 space-y-1.5 overflow-y-auto" style={containerStyle}>
        {displayPVCs.length === 0 ? (
          <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
            {error ? 'Failed to load PVCs' : 'No PVCs found'}
          </div>
        ) : (
          displayPVCs.map(pvc => (
            <div
              key={`${pvc.cluster}-${pvc.namespace}-${pvc.name}`}
              className="flex flex-wrap items-center justify-between gap-y-2 p-2 rounded-lg bg-secondary/30 transition-colors"
              title="PVC drilldown not available"
            >
              <div className="flex items-center gap-2 min-w-0">
                {getStatusIcon(pvc.status)}
                {pvc.cluster && <ClusterBadge cluster={pvc.cluster} size="sm" />}
                <div className="min-w-0">
                  <div className="text-sm text-foreground truncate">{pvc.name}</div>
                  <div className="text-xs text-muted-foreground truncate">
                    {pvc.namespace}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                {pvc.capacity && <span>{pvc.capacity}</span>}
                {pvc.storageClass && (
                  <span className="px-1.5 py-0.5 rounded bg-secondary text-foreground">
                    {pvc.storageClass}
                  </span>
                )}
                <span className={getStatusColor(pvc.status)}>{pvc.status}</span>
                {pvc.status !== 'Bound' && (
                  <CardAIActions
                    resource={{ kind: 'PersistentVolumeClaim', name: pvc.name, namespace: pvc.namespace, cluster: pvc.cluster, status: pvc.status }}
                    issues={[{ name: `PVC ${pvc.status}`, message: `PersistentVolumeClaim is in ${pvc.status} state${pvc.storageClass ? ` (storageClass: ${pvc.storageClass})` : ''}` }]}
                  />
                )}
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
        itemsPerPage={typeof itemsPerPage === 'number' ? itemsPerPage : totalItems}
        onPageChange={goToPage}
        needsPagination={needsPagination}
      />
    </div>
  )
}

export function PVCStatus() {
  return (
    <DynamicCardErrorBoundary cardId="PVCStatus">
      <PVCStatusInternal />
    </DynamicCardErrorBoundary>
  )
}

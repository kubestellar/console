import { useMemo } from 'react'
import { AlertTriangle, AlertCircle, Clock, Scale, CheckCircle } from 'lucide-react'
import type { TFunction } from 'i18next'
import { useCachedDeploymentIssues } from '../../hooks/useCachedData'
import type { DeploymentIssue } from '../../hooks/useMCP'
import { useDrillDownActions } from '../../hooks/useDrillDown'
import { ClusterBadge } from '../ui/ClusterBadge'
import { LimitedAccessWarning } from '../ui/LimitedAccessWarning'
import { StatusBadge } from '../ui/StatusBadge'
import { RefreshIndicator } from '../ui/RefreshIndicator'
import { useCardLoadingState } from './CardDataContext'
import { DynamicCardErrorBoundary } from './DynamicCardErrorBoundary'
import { useCardData, commonComparators } from '../../lib/cards/cardHooks'
import {
  CardSkeleton, CardEmptyState, CardSearchInput,
  CardControlsRow, CardListItem, CardPaginationFooter,
  CardAIActions } from '../../lib/cards/CardComponents'
import { cn } from '../../lib/cn'
import { useTranslation } from 'react-i18next'

type SortByOption = 'status' | 'name' | 'cluster'
type SortTranslationKey = 'common:common.status' | 'common:common.name' | 'common:common.cluster'

const SORT_OPTIONS_KEYS: ReadonlyArray<{ value: SortByOption; labelKey: SortTranslationKey }> = [
  { value: 'status' as const, labelKey: 'common:common.status' },
  { value: 'name' as const, labelKey: 'common:common.name' },
  { value: 'cluster' as const, labelKey: 'common:common.cluster' },
]

interface DeploymentIssuesProps {
  config?: Record<string, unknown>
}

// #6119: hoist to module scope so the reference is stable across renders.
// Passing an inline filter/sort object into useCardData invalidates its
// internal useMemo deps every render and caused "Maximum update depth
// exceeded" on the deployments card. Same pattern as #6232's
// DeploymentStatus fix.
const CARD_DATA_FILTER_CONFIG = {
  searchFields: ['name', 'namespace', 'cluster', 'reason', 'message'] as (keyof DeploymentIssue)[],
  clusterField: 'cluster' as keyof DeploymentIssue,
  storageKey: 'deployment-issues',
} as const

const CARD_DATA_SORT_CONFIG = {
  defaultField: 'status' as const,
  defaultDirection: 'asc' as const,
  comparators: {
    status: (a: DeploymentIssue, b: DeploymentIssue) =>
      (a.reason || '').localeCompare(b.reason || ''),
    name: commonComparators.string<DeploymentIssue>('name'),
    cluster: (a: DeploymentIssue, b: DeploymentIssue) =>
      (a.cluster || '').localeCompare(b.cluster || ''),
  },
} as const

const DEFAULT_PAGE_LIMIT = 5
const CARD_SKELETON_ROWS = 3
const CARD_SKELETON_ROW_HEIGHT = 100
const REFRESH_STALE_THRESHOLD_MINUTES = 5

const getIssueIcon = (status: string, t: TFunction<['cards', 'common']>): { icon: typeof AlertCircle; tooltip: string } => {
  if (status.includes('Unavailable')) return { icon: AlertCircle, tooltip: t('deploymentIssues.tooltipUnavailable') }
  if (status.includes('Progressing')) return { icon: Clock, tooltip: t('deploymentIssues.tooltipProgressing') }
  if (status.includes('ReplicaFailure')) return { icon: Scale, tooltip: t('deploymentIssues.tooltipReplicaFailure') }
  return { icon: AlertTriangle, tooltip: t('deploymentIssues.tooltipGeneric') }
}

/** A rollout that is under way is not a failure, so its row is blue, like progressing apps in other cards. */
const PROGRESSING_REASON = 'Progressing'
const ROW_STYLES = {
  issue: { badge: 'red', row: 'bg-red-500/10', border: 'border-red-500/20', chip: 'bg-red-500/20', icon: 'text-badge-error' },
  progressing: { badge: 'blue', row: 'bg-blue-500/10', border: 'border-blue-500/20', chip: 'bg-blue-500/20', icon: 'text-badge-info' },
} as const

function DeploymentIssuesInternal({ config }: DeploymentIssuesProps) {
  const { t } = useTranslation(['cards', 'common'])
  const SORT_OPTIONS = SORT_OPTIONS_KEYS.map(opt => ({ value: opt.value, label: String(t(opt.labelKey)) }))
  const clusterConfig = config?.cluster as string | undefined
  const namespaceConfig = config?.namespace as string | undefined
  const {
    issues: rawIssues,
    isLoading: hookLoading,
    isRefreshing,
    isDemoFallback,
    isFailed,
    consecutiveFailures,
    error,
    lastRefresh: issuesLastRefresh
  } = useCachedDeploymentIssues(clusterConfig, namespaceConfig)

  const safeRawIssues = rawIssues || []
  const { drillToDeployment } = useDrillDownActions()

  // Report loading state to CardWrapper for skeleton/refresh behavior
  const hasData = safeRawIssues.length > 0
  const { showSkeleton, showEmptyState } = useCardLoadingState({
    isLoading: hookLoading && !hasData,
    isRefreshing,
    isDemoData: isDemoFallback,
    hasAnyData: hasData,
    isFailed,
    consecutiveFailures })

  // #6119: memoized empty deps — the filter/sort config is hoisted to
  // module scope, so the outer object is stable across renders. Matches
  // the #6232 DeploymentStatus fix.
  const cardDataConfig = useMemo(
    () => ({
      filter: CARD_DATA_FILTER_CONFIG,
      sort: CARD_DATA_SORT_CONFIG,
      defaultLimit: DEFAULT_PAGE_LIMIT,
    }),
    [],
  )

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
      clusterFilterRef },
    sorting: {
      sortBy,
      setSortBy,
      sortDirection,
      setSortDirection },
    containerRef,
    containerStyle } = useCardData<DeploymentIssue, SortByOption>(safeRawIssues, cardDataConfig)

  const safeIssues = issues || []
  const safeLocalClusterFilter = localClusterFilter || []
  const safeAvailableClustersForFilter = availableClustersForFilter || []

  const handleDeploymentClick = (issue: DeploymentIssue) => {
    if (!issue.cluster) {
      // Can't drill down without a cluster
      return
    }
    drillToDeployment(issue.cluster, issue.namespace, issue.name, {
      replicas: issue.replicas,
      readyReplicas: issue.readyReplicas,
      reason: issue.reason,
      message: issue.message })
  }

  if (showSkeleton) {
    return <CardSkeleton type="list" rows={CARD_SKELETON_ROWS} showHeader rowHeight={CARD_SKELETON_ROW_HEIGHT} />
  }

  if (isFailed && !hookLoading && safeRawIssues.length === 0) {
    return (
      <CardEmptyState
        icon={AlertTriangle}
        title={t('deploymentIssues.failedToLoad', 'Failed to load deployment data')}
        message={error || t('deploymentIssues.apiUnavailable', 'Deployment API is unavailable')}
        variant="error"
      />
    )
  }

  if (safeIssues.length === 0 && safeRawIssues.length === 0) {
    return (
      <CardEmptyState
        icon={CheckCircle}
        title={t('deploymentIssues.allHealthy')}
        message={t('deploymentIssues.noIssuesDetected')}
        variant="success"
      />
    )
  }

  if (showEmptyState) {
    return (
      <div className="h-full flex flex-col items-center justify-center min-h-card text-muted-foreground">
        <p className="text-sm">{t('deploymentIssues.noIssues')}</p>
        <p className="text-xs mt-1">{t('deploymentIssues.allHealthy')}</p>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col min-h-card content-loaded">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-y-2 mb-3">
        <div className="flex items-center gap-2">
          <StatusBadge color="red" title={t('deploymentIssues.issuesTitle', { count: safeRawIssues.length })}>
            {t('deploymentIssues.nIssues', { count: safeRawIssues.length })}
          </StatusBadge>
          {/* #6217 part 3: freshness indicator. */}
          <RefreshIndicator
            isRefreshing={isRefreshing}
            lastUpdated={typeof issuesLastRefresh === 'number' ? new Date(issuesLastRefresh) : null}
            size="sm"
            showLabel={true}
            staleThresholdMinutes={REFRESH_STALE_THRESHOLD_MINUTES}
          />
        </div>
        <CardControlsRow
          clusterIndicator={{
            selectedCount: safeLocalClusterFilter.length,
            totalCount: safeAvailableClustersForFilter.length }}
          clusterFilter={{
            availableClusters: safeAvailableClustersForFilter,
            selectedClusters: safeLocalClusterFilter,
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

      {/* Search */}
      <CardSearchInput
        value={localSearch}
        onChange={setLocalSearch}
        placeholder={t('common:common.searchIssues')}
        className={cn('mb-3 px-2')}
      />

      {/* Issues list */}
      <div ref={containerRef} className="flex-1 space-y-3 overflow-y-auto min-h-card-content" style={containerStyle}>
        {safeIssues.length === 0 && (
          <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
            {t('deploymentIssues.noMatchingIssues')}
          </div>
        )}
        {safeIssues.map((issue, idx) => {
          const { icon: Icon, tooltip: iconTooltip } = getIssueIcon(issue.reason || '', t)
          const style = issue.reason === PROGRESSING_REASON ? ROW_STYLES.progressing : ROW_STYLES.issue

          return (
            <CardListItem
              key={`${issue.name}-${idx}`}
              onClick={() => handleDeploymentClick(issue)}
              bgClass={style.row}
              borderClass={style.border}
              title={t('deploymentIssues.clickToView', { name: issue.name })}
            >
              <div className="group flex items-center gap-3">
                <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', style.chip)} title={iconTooltip}>
                  <Icon className={cn('h-4 w-4', style.icon)} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex min-w-0 flex-wrap items-center gap-2.5">
                    <ClusterBadge cluster={issue.cluster || t('common:common.unknown')} className="shrink min-w-0" />
                    <span
                      className="truncate text-xs text-muted-foreground"
                      title={t('deploymentIssues.namespaceTitle', {
                        defaultValue: '{{label}}: {{namespace}}',
                        label: t('common:common.namespace'),
                        namespace: issue.namespace,
                      })}
                    >
                      {issue.namespace}
                    </span>
                  </div>
                  <p className="truncate text-sm font-medium text-foreground" title={issue.name}>{issue.name}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2.5 pr-2">
                    <StatusBadge
                      color={style.badge}
                      size="md"
                      title={t('deploymentIssues.issueTitle', {
                        defaultValue: '{{label}}: {{issue}}',
                        label: t('common:common.status'),
                        issue: issue.reason || t('common:common.unknown'),
                      })}
                    >
                      {issue.reason || t('deploymentIssues.issueLabel', { defaultValue: 'Issue' })}
                    </StatusBadge>
                    <span
                      className="text-xs text-muted-foreground"
                      title={t('deploymentIssues.replicasReady', { ready: issue.readyReplicas, total: issue.replicas })}
                    >
                      {issue.readyReplicas}/{issue.replicas} {t('common:common.ready')}
                    </span>
                  </div>
                  {issue.message && (
                    <p className="mt-1 truncate text-xs text-muted-foreground" title={issue.message}>
                      {issue.message}
                    </p>
                  )}
                </div>
                {/* AI Diagnose, Repair & Ask actions */}
                <CardAIActions
                  className={cn('ml-2 shrink-0 self-center')}
                  resource={{
                    kind: 'Deployment',
                    name: issue.name,
                    namespace: issue.namespace,
                    cluster: issue.cluster || 'default',
                    status: issue.reason || t('deploymentIssues.issueLabel', { defaultValue: 'Issue' }) }}
                  issues={[{
                    name: issue.reason || t('common:common.unknown'),
                    message: issue.message || t('deploymentIssues.defaultIssueMessage', { defaultValue: 'Deployment issue' }),
                  }]}
                  additionalContext={{ replicas: issue.replicas, readyReplicas: issue.readyReplicas }}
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
        itemsPerPage={typeof itemsPerPage === 'number' ? itemsPerPage : DEFAULT_PAGE_LIMIT}
        onPageChange={goToPage}
        needsPagination={needsPagination && itemsPerPage !== 'unlimited'}
      />

      <LimitedAccessWarning hasError={!!error} className="mt-2" />
    </div>
  )
}

export function DeploymentIssues(props: DeploymentIssuesProps) {
  return (
    <DynamicCardErrorBoundary cardId="DeploymentIssues">
      <DeploymentIssuesInternal {...props} />
    </DynamicCardErrorBoundary>
  )
}

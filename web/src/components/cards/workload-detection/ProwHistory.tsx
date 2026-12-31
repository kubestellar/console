import {
  CheckCircle, XCircle, AlertTriangle, ExternalLink
} from 'lucide-react'
import { Skeleton } from '../../ui/Skeleton'
import { CardControls } from '../../ui/CardControls'
import { StatusBadge } from '../../ui/StatusBadge'
import { CardSearchInput } from '../../../lib/cards/CardComponents'
import { Pagination } from '../../ui/Pagination'
import { useCachedProwJobs } from '../../../hooks/useCachedData'
import { useCardData } from '../../../lib/cards/cardHooks'
import { compareDurations } from '../../../lib/cards/valueComparators'
import type { ProwJob } from '../../../hooks/useProw'
import { useCardLoadingState, useCardDemoState } from '../CardDataContext'
import { useTranslation } from 'react-i18next'
import { sanitizeUrl } from '../../../lib/utils/sanitizeUrl'
import { NoMatchingItems } from '../../../lib/cards/NoMatchingItems'

interface ProwHistoryProps {
  config?: Record<string, unknown>
}

type SortField = 'started' | 'name' | 'state' | 'duration'

const SORT_OPTIONS = [
  { value: 'started', label: 'Time' },
  { value: 'name', label: 'Name' },
  { value: 'state', label: 'State' },
  { value: 'duration', label: 'Duration' },
]

const STATE_ORDER: Record<string, number> = {
  failure: 0,
  error: 1,
  aborted: 2,
  success: 3 }

export function ProwHistory({ config: _config }: ProwHistoryProps) {
  const { t } = useTranslation(['common', 'cards'])
  const { jobs, isLoading, isRefreshing, isFailed, consecutiveFailures, lastRefresh, formatTimeAgo } = useCachedProwJobs('prow', 'prow')
  // Check if we should use demo data — cache-first: only fall back when NO cached data
  const { shouldUseDemoData } = useCardDemoState({ requires: 'agent', hasCachedData: lastRefresh !== null })

  // Report loading state to CardWrapper for skeleton/refresh behavior
  const hasData = jobs.length > 0
  useCardLoadingState({
    isLoading: isLoading && !hasData,
    isRefreshing,
    hasAnyData: hasData,
    isFailed,
    consecutiveFailures: consecutiveFailures ?? 0,
    isDemoData: shouldUseDemoData })

  // Pre-filter to only completed jobs
  const completedJobs = jobs.filter(j => j.state === 'success' || j.state === 'failure' || j.state === 'error' || j.state === 'aborted')

  const { items, totalItems, currentPage, totalPages, goToPage, needsPagination, itemsPerPage, setItemsPerPage, filters, sorting,
    containerRef,
    containerStyle } = useCardData<ProwJob, SortField>(completedJobs, {
    filter: {
      searchFields: ['name', 'state', 'type', 'duration'] as (keyof ProwJob)[] },
    sort: {
      defaultField: 'started',
      defaultDirection: 'desc',
      comparators: {
        started: (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime(),
        name: (a, b) => a.name.localeCompare(b.name),
        state: (a, b) => (STATE_ORDER[a.state] ?? 5) - (STATE_ORDER[b.state] ?? 5),
        duration: (a, b) => compareDurations(a.duration, b.duration) } },
    defaultLimit: 5 })

  if (isLoading && !hasData) {
    return (
      <div className="space-y-3">
        <Skeleton variant="text" width={120} height={20} />
        <Skeleton variant="rounded" height={40} />
        <Skeleton variant="rounded" height={40} />
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col min-h-card">
      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-y-2 mb-4">
        <StatusBadge color="orange">
          {totalItems} revisions
        </StatusBadge>
        <div className="flex items-center gap-2">
          <CardControls
            limit={itemsPerPage}
            onLimitChange={setItemsPerPage}
            sortBy={sorting.sortBy}
            sortOptions={SORT_OPTIONS}
            onSortChange={(v) => sorting.setSortBy(v as SortField)}
            sortDirection={sorting.sortDirection}
            onSortDirectionChange={sorting.setSortDirection}
          />
        </div>
      </div>

      {/* Search input */}
      <CardSearchInput
        value={filters.search}
        onChange={filters.setSearch}
        placeholder={t('cards:kubectl.searchHistory')}
        className="mb-2"
      />

      {/* Timeline */}
      <div ref={containerRef} className="flex-1 overflow-y-auto relative" style={containerStyle}>
        <div className="absolute left-2 top-2 bottom-2 w-0.5 bg-border" />
        <div className="space-y-2">
          {items.length === 0 && completedJobs.length > 0 && <NoMatchingItems />}
          {items.map((job) => (
            <div key={job.id} className="relative pl-6 group">
              <div className={`absolute left-0 top-2 w-4 h-4 rounded-full flex items-center justify-center ${
                job.state === 'success' ? 'bg-green-500' : job.state === 'aborted' ? 'bg-yellow-500' : 'bg-red-500'
              }`}>
                {job.state === 'success' ? (
                  <CheckCircle className="w-2.5 h-2.5 text-white" />
                ) : job.state === 'aborted' ? (
                  <AlertTriangle className="w-2.5 h-2.5 text-white" />
                ) : (
                  <XCircle className="w-2.5 h-2.5 text-white" />
                )}
              </div>
              <div className="p-2 rounded-lg bg-secondary/30 hover:bg-secondary/50 transition-colors">
                <div className="flex flex-wrap items-center justify-between gap-y-2">
                  <span className="text-sm font-medium text-foreground truncate">{job.name}</span>
                  <span className="text-xs text-muted-foreground">{formatTimeAgo(job.startTime)}</span>
                </div>
                <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
                  <span>{job.duration}</span>
                  {job.url && (
                    <a href={sanitizeUrl(job.url)} target="_blank" rel="noopener noreferrer" className="text-purple-400 hover:underline flex items-center gap-2 min-h-11 min-w-11">
                      Logs <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Pagination */}
      {needsPagination && itemsPerPage !== 'unlimited' && (
        <div className="pt-2 border-t border-border/50 mt-2">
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

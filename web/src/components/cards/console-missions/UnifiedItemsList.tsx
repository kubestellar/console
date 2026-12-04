/**
 * UnifiedItemsList — Paginated flat-list view for offline detection card items.
 * Renders offline nodes, GPU issues, and predictions as individual rows.
 *
 * Pure UI component — renders mission items based on props; no data fetching.
 * Accepts isDemoData prop to indicate when showing demo/fallback data.
 */
import { AlertCircle, CheckCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Skeleton } from '../../ui/Skeleton'
import { ClusterHealthIssueRow, GpuIssueRow, OfflineNodeRow } from './UnifiedIssueRows'
import { PredictionRow } from './UnifiedPredictionRow'
import type { UnifiedItem } from './offlineDataTransforms'

type UnifiedItemsListProps = {
  paginatedItems: UnifiedItem[]
  sortedItemsLength: number
  search: string
  localClusterFilter: string[]
  drillToNode: (cluster: string, name: string, extras: Record<string, unknown>) => void
  drillToCluster: (cluster: string) => void
  getFeedback: (id: string) => string | null
  submitFeedback: (id: string, feedback: string, type: string, provider?: string) => void
  dataLoading?: boolean
  dataError?: string | null
  isDemoData?: boolean
}

export function UnifiedItemsList({
  paginatedItems,
  sortedItemsLength,
  search,
  localClusterFilter,
  drillToNode,
  drillToCluster,
  getFeedback,
  submitFeedback,
  dataLoading,
  dataError,
  isDemoData: _isDemoData,
}: UnifiedItemsListProps) {
  const { t } = useTranslation(['cards', 'common'])

  if (dataLoading) {
    return (
      <div className="space-y-2 py-2">
        <Skeleton className="h-8 w-full rounded" />
        <Skeleton className="h-8 w-full rounded" />
        <Skeleton className="h-8 w-3/4 rounded" />
      </div>
    )
  }

  if (dataError) {
    return (
      <div className="flex items-center gap-2 px-3 py-2 rounded bg-red-500/10 border border-red-500/20 text-xs text-red-400">
        <AlertCircle className="w-4 h-4 shrink-0" />
        {dataError}
      </div>
    )
  }

  return (
    <>
      {paginatedItems.map((item) => {
        if (item.category === 'offline' && item.nodeData) {
          return (
            <OfflineNodeRow
              key={item.id}
              item={item}
              drillToNode={drillToNode}
              t={t as (key: string) => string}
            />
          )
        }

        if (item.category === 'offline' && item.clusterIssueData) {
          return (
            <ClusterHealthIssueRow
              key={item.id}
              item={item}
              drillToCluster={drillToCluster}
              t={t as (key: string) => string}
            />
          )
        }

        if (item.category === 'gpu' && item.gpuData) {
          return (
            <GpuIssueRow
              key={item.id}
              item={item}
              drillToCluster={drillToCluster}
            />
          )
        }

        if (item.category === 'prediction' && item.predictionData) {
          return (
            <PredictionRow
              key={item.id}
              item={item}
              drillToCluster={drillToCluster}
              getFeedback={getFeedback}
              submitFeedback={submitFeedback}
            />
          )
        }

        return null
      })}

      {/* Empty state for list view */}
      {sortedItemsLength === 0 && (
        <div className="flex items-center justify-center h-full text-sm text-muted-foreground py-4" title="All nodes and GPUs healthy">
          <CheckCircle className="w-4 h-4 mr-2 text-green-400" />
          {search || localClusterFilter.length > 0 ? 'No matching items' : 'All nodes & GPUs healthy'}
        </div>
      )}
    </>
  )
}



import { ChevronRight } from 'lucide-react'
import { cn } from '../../../lib/cn'
import { CardAIActions } from '../../../lib/cards/CardComponents'
import { ClusterBadge } from '../../ui/ClusterBadge'
import { StatusBadge } from '../../ui/StatusBadge'
import type { UnifiedItem } from './offlineDataTransforms'

export function OfflineNodeRow({
  item,
  drillToNode,
  t,
}: {
  item: UnifiedItem
  drillToNode: (cluster: string, name: string, extras: Record<string, unknown>) => void
  t: (key: string) => string
}) {
  const node = item.nodeData!
  const rootCause = item.rootCause

  return (
    <div
      role="presentation"
      className="p-2 rounded bg-red-500/10 text-xs cursor-pointer hover:bg-red-500/20 transition-colors group flex flex-wrap items-center justify-between gap-y-2"
      onClick={() => node.cluster && drillToNode(node.cluster, node.name, {
        status: node.unschedulable ? 'Cordoned' : node.status,
        unschedulable: node.unschedulable,
        roles: node.roles,
        issue: rootCause?.details || (node.unschedulable ? 'Node is cordoned and not accepting new workloads' : `Node status: ${node.status}`),
        rootCause: rootCause?.cause })}
      title={rootCause ? `${rootCause.cause}: ${rootCause.details}` : `Click to diagnose ${node.name}`}
    >
      <div
        role={node.cluster ? 'button' : undefined}
        tabIndex={node.cluster ? 0 : undefined}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }}
        className="min-w-0 flex-1"
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-medium text-foreground truncate">{node.name}</span>
          <StatusBadge color="red" size="xs" className="shrink-0">
            {rootCause?.cause || t('cards:consoleOfflineDetection.offline')}
          </StatusBadge>
          {node.cluster && (
            <ClusterBadge cluster={node.cluster} size="sm" />
          )}
        </div>
        <div className="text-red-400 truncate mt-0.5">
          {rootCause?.details || (node.unschedulable ? t('common:common.cordoned') : node.status)}
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0 ml-2">
        <CardAIActions
          resource={{ kind: 'Node', name: node.name, cluster: node.cluster, status: node.unschedulable ? 'Cordoned' : node.status }}
          issues={rootCause ? [{ name: rootCause.cause, message: rootCause.details }] : []}
          className="opacity-0 group-hover:opacity-100"
        />
        <ChevronRight className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100" />
      </div>
    </div>
  )
}

export function ClusterHealthIssueRow({
  item,
  drillToCluster,
  t,
}: {
  item: UnifiedItem
  drillToCluster: (cluster: string) => void
  t: (key: string) => string
}) {
  const issue = item.clusterIssueData!
  const isCritical = issue.severity === 'critical'

  return (
    <div
      role="presentation"
      className={cn(
        'p-2 rounded text-xs cursor-pointer transition-colors group flex flex-wrap items-center justify-between gap-y-2',
        isCritical ? 'bg-red-500/10 hover:bg-red-500/20' : 'bg-yellow-500/10 hover:bg-yellow-500/20'
      )}
      onClick={() => drillToCluster(issue.cluster)}
      title={issue.reasonDetailed}
    >
      <div
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }}
        className="min-w-0 flex-1"
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-medium text-foreground truncate">{issue.cluster}</span>
          <StatusBadge color={isCritical ? 'red' : 'yellow'} size="xs" className="shrink-0">
            {issue.state === 'unreachable' ? t('common:common.offline') : t('common:common.unhealthy')}
          </StatusBadge>
          <ClusterBadge cluster={issue.cluster} size="sm" />
        </div>
        <div className={cn('truncate mt-0.5', isCritical ? 'text-red-400' : 'text-yellow-400')}>
          {issue.reasonDetailed}
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0 ml-2">
        <CardAIActions
          resource={{ kind: 'Cluster', name: issue.cluster, cluster: issue.cluster, status: issue.reason }}
          issues={[{ name: issue.reason, message: issue.reasonDetailed }]}
          className="opacity-0 group-hover:opacity-100"
        />
        <ChevronRight className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100" />
      </div>
    </div>
  )
}

export function GpuIssueRow({
  item,
  drillToCluster,
}: {
  item: UnifiedItem
  drillToCluster: (cluster: string) => void
}) {
  const issue = item.gpuData!

  return (
    <div
      role="presentation"
      className="p-2 rounded bg-yellow-500/10 text-xs cursor-pointer hover:bg-yellow-500/20 transition-colors group flex flex-wrap items-center justify-between gap-y-2"
      onClick={() => drillToCluster(issue.cluster)}
      title={`Click to view cluster ${issue.cluster}`}
    >
      <div
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }}
        className="min-w-0 flex-1"
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-medium text-foreground truncate">{issue.nodeName}</span>
          <StatusBadge color="yellow" size="xs" className="shrink-0">
            GPU
          </StatusBadge>
          <ClusterBadge cluster={issue.cluster} size="sm" />
        </div>
        <div className="text-yellow-400 truncate mt-0.5">0 GPUs available</div>
      </div>
      <div className="flex items-center gap-1 shrink-0 ml-2">
        <CardAIActions
          resource={{ kind: 'GPU', name: issue.nodeName, cluster: issue.cluster, status: `${issue.available}/${issue.expected} GPUs available` }}
          issues={[{ name: 'GPU Unavailable', message: issue.reason }]}
          className="opacity-0 group-hover:opacity-100"
        />
        <ChevronRight className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100" />
      </div>
    </div>
  )
}

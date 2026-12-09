import { ChevronRight, RefreshCw, Cpu, HardDrive, Sparkles, Zap, ThumbsUp, ThumbsDown } from 'lucide-react'
import { cn } from '../../../lib/cn'
import { CardAIActions } from '../../../lib/cards/CardComponents'
import type { TrendDirection } from '../../../types/predictions'
import { ClusterBadge } from '../../ui/ClusterBadge'
import { StatusBadge } from '../../ui/StatusBadge'
import { TrendIcon } from './TrendIcon'
import type { UnifiedItem } from './offlineDataTransforms'

export function PredictionRow({
  item,
  drillToCluster,
  getFeedback,
  submitFeedback,
}: {
  item: UnifiedItem
  drillToCluster: (cluster: string) => void
  getFeedback: (id: string) => string | null
  submitFeedback: (id: string, feedback: string, type: string, provider?: string) => void
}) {
  const risk = item.predictionData!
  const feedback = risk.id ? getFeedback(risk.id) : null

  return (
    <div
      className={cn(
        'p-2 rounded text-xs transition-colors group',
        'bg-blue-500/10 hover:bg-blue-500/20'
      )}
      title={risk.reasonDetailed || risk.reason}
    >
      <div className="flex flex-wrap items-center justify-between gap-y-2">
        <div
          role={risk.cluster ? 'button' : undefined}
          tabIndex={risk.cluster ? 0 : undefined}
          onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }}
          className={cn("min-w-0 flex items-center gap-2 flex-1", risk.cluster && "cursor-pointer")}
          onClick={() => risk.cluster && drillToCluster(risk.cluster)}
        >
          <PredictionTypeIcon type={risk.type} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-medium text-foreground truncate">{risk.name}</span>
              {risk.source === 'ai' ? (
                <StatusBadge color="blue" size="xs" className="shrink-0">
                  AI
                </StatusBadge>
              ) : (
                <StatusBadge color="blue" size="xs" className="shrink-0">
                  <Zap className="w-2 h-2" />
                </StatusBadge>
              )}
              {risk.confidence !== undefined && (
                <span className="text-[9px] text-muted-foreground">{risk.confidence}%</span>
              )}
              {risk.trend && <TrendIcon trend={risk.trend as TrendDirection} />}
              {risk.namespace && (
                <StatusBadge color="gray" size="xs" className="shrink-0 truncate max-w-[80px]" title={`namespace: ${risk.namespace}`}>
                  {risk.namespace}
                </StatusBadge>
              )}
              {risk.cluster && (
                <ClusterBadge cluster={risk.cluster} size="sm" />
              )}
            </div>
            <div className="truncate mt-0.5 text-blue-400">
              {risk.metric || risk.reason}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0 ml-2">
          <CardAIActions
            resource={{ kind: risk.type, name: risk.name, namespace: risk.namespace, cluster: risk.cluster, status: risk.severity }}
            issues={[{ name: risk.reason, message: risk.reasonDetailed || risk.reason }]}
            additionalContext={{ source: risk.source, confidence: risk.confidence, trend: risk.trend }}
            repairLabel="Prevent"
            className="opacity-0 group-hover:opacity-100"
          />
          {risk.source === 'ai' && risk.id && (
            <>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  submitFeedback(risk.id, 'accurate', risk.type, risk.provider)
                }}
                className={cn(
                  'p-1 rounded transition-colors',
                  feedback === 'accurate'
                    ? 'bg-green-500/20 text-green-400'
                    : 'text-muted-foreground hover:text-green-400 hover:bg-green-500/10 opacity-0 group-hover:opacity-100'
                )}
                title="Mark as accurate"
              >
                <ThumbsUp className="w-3 h-3" />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  submitFeedback(risk.id, 'inaccurate', risk.type, risk.provider)
                }}
                className={cn(
                  'p-1 rounded transition-colors',
                  feedback === 'inaccurate'
                    ? 'bg-red-500/20 text-red-400'
                    : 'text-muted-foreground hover:text-red-400 hover:bg-red-500/10 opacity-0 group-hover:opacity-100'
                )}
                title="Mark as inaccurate"
              >
                <ThumbsDown className="w-3 h-3" />
              </button>
            </>
          )}
          <ChevronRight
            role="button"
            tabIndex={0}
            aria-label={`Drill to cluster`}
            className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 cursor-pointer"
            onClick={() => risk.cluster && drillToCluster(risk.cluster)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (risk.cluster) drillToCluster(risk.cluster) } }}
          />
        </div>
      </div>
    </div>
  )
}

function PredictionTypeIcon({ type }: { type: string }) {
  if (type === 'pod-crash') {
    return <RefreshCw className="w-3 h-3 shrink-0 text-blue-400 animate-spin" />
  }
  if (type === 'resource-exhaustion') {
    return <Cpu className="w-3 h-3 shrink-0 text-blue-400" />
  }
  if (type === 'gpu-exhaustion') {
    return <HardDrive className="w-3 h-3 shrink-0 text-blue-400" />
  }
  return <Sparkles className="w-3 h-3 shrink-0 text-blue-400" />
}

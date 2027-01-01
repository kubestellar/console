import { Layers, GitBranch } from 'lucide-react'
import { ClusterBadge } from '../ui/ClusterBadge'
import type { ArgoApplicationSet } from '../../hooks/useArgoCD'
import { statusConfig } from './ArgoCDApplicationSets.config'

interface ArgoCDApplicationSetRowProps {
  appSet: ArgoApplicationSet
}

export function ArgoCDApplicationSetRow({ appSet }: ArgoCDApplicationSetRowProps) {
  const statusCfg = statusConfig[appSet.status] || statusConfig.Unknown
  const StatusIcon = statusCfg.icon

  return (
    <div className="p-3 rounded-lg bg-secondary/30 hover:bg-secondary/50 transition-colors group">
      <div className="flex flex-wrap items-center justify-between gap-y-2 mb-2">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-purple-400" />
          <span className="text-sm font-medium text-foreground">{appSet.name}</span>
          <span className={`text-xs px-1.5 py-0.5 rounded ${statusCfg.bg} ${statusCfg.color}`}>
            <StatusIcon className="w-3 h-3 inline mr-1" />
            {appSet.status}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-xs px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-400">
            {appSet.appCount} app{appSet.appCount !== 1 ? 's' : ''}
          </span>
          <span className={`text-xs px-1.5 py-0.5 rounded ${
            appSet.syncPolicy === 'Automated'
              ? 'bg-green-500/20 text-green-400'
              : 'bg-yellow-500/20 text-yellow-400'
          }`}>
            {appSet.syncPolicy || 'Manual'}
          </span>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-y-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <ClusterBadge cluster={appSet.cluster} size="sm" />
          <span>/{appSet.namespace}</span>
        </div>
        <div className="flex items-center gap-1">
          <GitBranch className="w-3 h-3" />
          <span>{(appSet.generators || []).join(', ')}</span>
        </div>
      </div>
      {appSet.template && (
        <div className="mt-1 text-xs text-muted-foreground truncate">
          Template: <span className="text-foreground/70">{appSet.template}</span>
        </div>
      )}
    </div>
  )
}

import { AlertTriangle, GitBranch } from 'lucide-react'
import type { ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../../lib/cn'

interface DriftOverviewTabProps {
  driftedResources: number
  gitRepo?: string
  gitBranch?: string
  gitPath?: string
  lastChecked?: string
  severityStyle: { bg: string; text: string; border: string; icon: ComponentType<{ className?: string }> }
}

export function DriftOverviewTab({
  driftedResources,
  gitRepo,
  gitBranch,
  gitPath,
  lastChecked,
  severityStyle,
}: DriftOverviewTabProps) {
  const { t } = useTranslation()

  return (
    <div className="space-y-6">
      <div
        className={cn(
          'p-4 rounded-lg border',
          driftedResources > 0
            ? 'bg-linear-to-r from-red-500/10 to-orange-500/10 border-red-500/20'
            : 'bg-linear-to-r from-green-500/10 to-green-500/10 border-green-500/20'
        )}
      >
        <div className="flex items-start gap-3">
          <GitBranch className={cn('w-8 h-8 mt-1', driftedResources > 0 ? 'text-red-400' : 'text-green-400')} />
          <div className="flex-1 min-w-0">
            <h3 className="text-lg font-semibold text-foreground">
              {driftedResources > 0 ? 'Configuration Drift Detected' : 'No Drift Detected'}
            </h3>
            <p className="text-sm text-muted-foreground mt-1">
              {driftedResources > 0
                ? `${driftedResources} resource(s) have drifted from the desired Git state`
                : 'Cluster configuration matches Git repository state'}
            </p>
            <div className="flex flex-wrap gap-4 mt-3 text-sm text-muted-foreground">
              {gitRepo && (
                <div className="flex items-center gap-1.5">
                  <GitBranch className="w-4 h-4" />
                  <span>{gitRepo}</span>
                </div>
              )}
              {gitBranch && (
                <div className="flex items-center gap-1.5">
                  <span>Branch: {gitBranch}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg border border-border bg-card/50">
          <div className={cn('text-2xl font-bold', severityStyle.text)}>
            <AlertTriangle className="w-8 h-8" />
          </div>
          <div className="text-xs text-muted-foreground mt-1">{t('common.status')}</div>
        </div>
        <div className="p-4 rounded-lg border border-border bg-card/50">
          <div className={cn('text-2xl font-bold', driftedResources > 0 ? 'text-red-400' : 'text-green-400')}>
            {driftedResources}
          </div>
          <div className="text-xs text-muted-foreground">{t('drilldown.drift.driftedResources')}</div>
        </div>
        <div className="p-4 rounded-lg border border-border bg-card/50">
          <div className="text-sm font-mono text-foreground truncate">{gitPath || '/'}</div>
          <div className="text-xs text-muted-foreground">{t('drilldown.drift.gitPath')}</div>
        </div>
        <div className="p-4 rounded-lg border border-border bg-card/50">
          <div className="text-sm text-foreground">
            {lastChecked ? new Date(lastChecked).toLocaleString() : '-'}
          </div>
          <div className="text-xs text-muted-foreground">{t('drilldown.drift.lastChecked')}</div>
        </div>
      </div>

      {gitRepo && (
        <div className="p-4 rounded-lg border border-border bg-card/50">
          <h4 className="text-sm font-medium text-foreground mb-3">{t('drilldown.drift.gitSource')}</h4>
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <span className="text-muted-foreground">Repository:</span>
              <span className="ml-2 text-foreground font-mono">{gitRepo}</span>
            </div>
            <div>
              <span className="text-muted-foreground">Branch:</span>
              <span className="ml-2 text-foreground">{gitBranch || 'main'}</span>
            </div>
            <div>
              <span className="text-muted-foreground">Path:</span>
              <span className="ml-2 text-foreground font-mono">{gitPath || '/'}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

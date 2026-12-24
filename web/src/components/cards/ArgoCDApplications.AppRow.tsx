import type { KeyboardEvent } from 'react'
import { ChevronRight, Play, Loader2, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ClusterBadge } from '../ui/ClusterBadge'
import { Button } from '../ui/Button'
import type { ArgoApplication } from '../../hooks/useArgoCD'
import { syncStatusConfig, healthStatusConfig } from './ArgoCDApplications.config'

/** One Application row of the ArgoCDApplications card's list: name, sync
 *  and health chips, the guided-mission and sync-now actions, and the
 *  cluster/namespace/last-synced footer.
 *
 *  Extracted from ArgoCDApplications.tsx so the row is a presentational
 *  seam the parent renders per item, the same shape the sibling card's
 *  ArgoCDApplicationSets.GroupsPanel.tsx established (#26439). */
interface ArgoCDApplicationRowProps {
  app: ArgoApplication
  /** Stable list key suffix; the parent owns the index. */
  idx: number
  /** Opens the Application's drill-down with its status context. */
  onDrill: (app: ArgoApplication) => void
  /** Launches the guided diagnosis mission for a failing app. */
  onLaunchMission: (app: ArgoApplication) => void
  /** Starts the sync for this app's target and tracks it for the toast. */
  onSync: (app: ArgoApplication, key: string) => void
  /** True while any sync is in flight (disables every sync button). */
  isSyncing: boolean
  /** True when the in-flight sync targets this row's app. */
  isThisAppSyncing: boolean
}

export function ArgoCDApplicationRow({ app, idx, onDrill, onLaunchMission, onSync, isSyncing, isThisAppSyncing }: ArgoCDApplicationRowProps) {
  const { t } = useTranslation('cards')
  const syncConfig = syncStatusConfig[app.syncStatus]
  const healthConfig = healthStatusConfig[app.healthStatus]
  const SyncIcon = syncConfig.icon
  const HealthIcon = healthConfig.icon
  const appKey = `${app.cluster}/${app.namespace}/${app.name}`

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      e.currentTarget.click()
    }
  }

  return (
    <div
      key={`${app.cluster}-${app.namespace}-${app.name}-${idx}`}
      role="button"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onClick={() => onDrill(app)}
      className="p-3 rounded-lg bg-secondary/30 hover:bg-secondary/50 cursor-pointer transition-colors group"
      title={t('argoCDApplications.clickToView', { name: app.name })}
    >
      <div className="flex flex-wrap items-center justify-between gap-y-2 mb-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-foreground">{app.name}</span>
          <span className={`text-xs px-1.5 py-0.5 rounded ${syncConfig.bg} ${syncConfig.color}`}>
            <SyncIcon className="w-3 h-3 inline mr-1" />
            {app.syncStatus}
          </span>
          <HealthIcon className={`w-4 h-4 ${healthConfig.color}`} aria-label={app.healthStatus} />
        </div>
        <div className="flex items-center gap-2">
          {(app.healthStatus !== 'Healthy' || app.syncStatus !== 'Synced') && (
            <Button
              size="sm"
              onClick={(e) => {
                e.stopPropagation()
                onLaunchMission(app)
              }}
              className="bg-primary/15 px-2 py-0.5 text-primary hover:bg-primary/30"
              title={t('argoCDApplications.guidedMissionTitle')}
              aria-label={t('argoCDApplications.guidedMissionAria', { name: app.name })}
            >
              <Sparkles className="w-3 h-3" />
              {t('argoCDApplications.guidedMission')}
            </Button>
          )}
          {app.syncStatus === 'OutOfSync' && (
            <Button
              size="sm"
              onClick={(e) => {
                e.stopPropagation()
                onSync(app, appKey)
              }}
              disabled={isSyncing}
              className="bg-orange-500/20 px-2 py-0.5 text-orange-400 hover:bg-orange-500/30"
              title={t('argoCDApplications.syncNow')}
              aria-label={t('argoCDApplications.syncNow') + ': ' + app.name}
            >
              {isThisAppSyncing ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Play className="w-3 h-3" />
              )}
              {t('argoCDApplications.syncNow')}
            </Button>
          )}
          <ChevronRight className="w-4 h-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-y-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <ClusterBadge cluster={app.cluster} size="sm" />
          <span>/{app.namespace}</span>
        </div>
        <span>{app.lastSynced}</span>
      </div>
    </div>
  )
}

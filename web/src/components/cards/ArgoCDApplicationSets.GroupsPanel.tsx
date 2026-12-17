import { useState, type KeyboardEvent } from 'react'
import { ChevronDown, ChevronRight, Layers, RefreshCw, Sparkles, XCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ArgoApplication } from '../../hooks/useArgoCD'
import { GROUP_FALLBACK_STATUS, type AppSetRolloutGroup } from './ArgoCDApplicationSets.GroupsPanel.helpers'

interface ArgoCDApplicationSetsGroupsProps {
  groups: AppSetRolloutGroup[]
  /** Opens the Application's drill-down, carrying the grouped-rollout
   *  context so the set survives the drill (the issue's Done line). */
  onDrillApp: (app: ArgoApplication, appSetName: string) => void
  /** Launches the guided diagnosis mission for a degraded group. */
  onLaunchMission: (group: AppSetRolloutGroup) => void
}

export function ArgoCDApplicationSetsGroups({ groups, onDrillApp, onLaunchMission }: ArgoCDApplicationSetsGroupsProps) {
  const { t } = useTranslation('cards')
  const [expanded, setExpanded] = useState<string | null>(null)

  const toggleGroup = (name: string) => {
    setExpanded(prev => (prev === name ? null : name))
  }

  const handleGroupKeyDown = (name: string) => (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      toggleGroup(name)
    }
  }

  return (
    <div className="space-y-2" data-testid="appset-rollout-groups">
      {groups.map(group => {
        const isExpanded = expanded === group.name
        const setRow = group.sets[0]
        const hasMembers = group.apps.length > 0
        const groupDegraded = group.degraded > 0
        const setInError = group.sets.some(s => s.status === GROUP_FALLBACK_STATUS.Error)
        // Per-group sync health reads the member counts: degraded
        // members first, then out-of-sync members (a group can be
        // fully synced only when neither count is non-zero), then
        // the all-synced label. The no-members fallback reads the
        // set's own condition status.
        const healthLabel = hasMembers
          ? (groupDegraded
              ? t('argoCDApplicationSets.groupHealthDegraded', { count: group.degraded })
              : group.outOfSync > 0
                ? t('argoCDApplicationSets.groupHealthOutOfSync', { count: group.outOfSync })
                : t('argoCDApplicationSets.groupHealthSynced', { count: group.synced }))
          : t('argoCDApplicationSets.groupHealthNoMembers', { status: setRow?.status ?? 'Unknown' })

        return (
          <div
            key={group.name}
            className="rounded-lg bg-secondary/30 transition-colors"
            data-testid={`appset-group-${group.name}`}
          >
            <div
              role="button"
              tabIndex={0}
              aria-expanded={isExpanded}
              aria-label={t('argoCDApplicationSets.groupToggleAria', { name: group.name })}
              onClick={() => toggleGroup(group.name)}
              onKeyDown={handleGroupKeyDown(group.name)}
              className="flex cursor-pointer flex-wrap items-center justify-between gap-y-2 rounded-lg p-3 hover:bg-secondary/50 group"
            >
              <div className="flex items-center gap-2">
                {isExpanded
                  ? <ChevronDown className="w-4 h-4 text-muted-foreground" />
                  : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
                <Layers className="w-4 h-4 text-purple-400" />
                <span className="text-sm font-medium text-foreground">{group.name}</span>
                <span className={`text-xs px-1.5 py-0.5 rounded ${
                  groupDegraded || setInError
                    ? 'bg-red-500/20 text-red-400'
                    : hasMembers && group.outOfSync > 0
                      ? 'bg-yellow-500/20 text-yellow-400'
                      : 'bg-green-500/20 text-green-400'
                }`}>
                  {healthLabel}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-400">
                  {hasMembers
                    ? t('argoCDApplicationSets.groupAppCount', { count: group.apps.length })
                    : t('argoCDApplicationSets.groupSetAppCount', { count: setRow?.appCount ?? 0 })}
                </span>
                {group.sets.length > 1 && (
                  <span className="text-xs px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-400">
                    {t('argoCDApplicationSets.groupClusterCount', { count: group.sets.length })}
                  </span>
                )}
                {(groupDegraded || setInError) && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      onLaunchMission(group)
                    }}
                    className="flex items-center gap-1 rounded bg-primary/15 px-2 py-0.5 text-xs text-primary hover:bg-primary/30 transition-colors"
                    title={t('argoCDApplicationSets.groupMissionTitle')}
                    aria-label={t('argoCDApplicationSets.groupMissionAria', { name: group.name })}
                  >
                    <Sparkles className="w-3 h-3" />
                    {t('argoCDApplicationSets.groupMission')}
                  </button>
                )}
              </div>
            </div>

            {isExpanded && (
              <div className="space-y-1.5 px-3 pb-3 pt-1" data-testid={`appset-group-members-${group.name}`}>
                {!hasMembers ? (
                  <div className="flex items-center justify-center gap-2 rounded-md bg-secondary/20 px-3 py-2.5 text-sm text-muted-foreground">
                    <RefreshCw className="w-3 h-3" />
                    {t('argoCDApplicationSets.groupNoMembers')}
                  </div>
                ) : (
                  group.apps.map(app => {
                    const appOutOfSync = app.syncStatus !== 'Synced'
                    const appDegraded = app.healthStatus !== 'Healthy' && app.healthStatus !== 'Progressing'
                    return (
                      <div
                        key={`${app.cluster}-${app.namespace}-${app.name}`}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault()
                            e.currentTarget.click()
                          }
                        }}
                        onClick={() => onDrillApp(app, group.name)}
                        className="flex cursor-pointer flex-wrap items-center justify-between gap-y-1 rounded-md bg-secondary/20 px-3 py-2.5 text-xs hover:bg-secondary/40 transition-colors"
                        title={t('argoCDApplicationSets.groupMemberDrill', { name: app.name })}
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-foreground">{app.name}</span>
                          <span>{app.namespace}</span>
                          <span className="text-muted-foreground">{app.cluster}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {appDegraded && <XCircle className="w-3 h-3 text-red-400" aria-label={app.healthStatus} />}
                          <span className={appOutOfSync ? 'text-yellow-400' : 'text-green-400'}>
                            {app.syncStatus}
                          </span>
                          <ChevronRight className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

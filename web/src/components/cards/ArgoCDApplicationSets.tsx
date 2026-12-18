import { useMemo, useRef, useState } from 'react'
import { CheckCircle, XCircle, RefreshCw, AlertTriangle, ExternalLink, AlertCircle, Layers, GitBranch, ListTree } from 'lucide-react'
import { ClusterBadge } from '../ui/ClusterBadge'
import { Skeleton } from '../ui/Skeleton'
import { useArgoApplicationSets, useArgoCDApplications, type ArgoApplicationSet, type ArgoApplication } from '../../hooks/useArgoCD'
import { StatusBadge } from '../ui/StatusBadge'
import { useCardLoadingState } from './CardDataContext'
import { useCardData, commonComparators, type SortDirection } from '../../lib/cards/cardHooks'
import {
  CardSearchInput,
  CardControlsRow,
  CardPaginationFooter,
  CardStatGrid } from '../../lib/cards/CardComponents'
import { DynamicCardErrorBoundary } from './DynamicCardErrorBoundary'
import { useTranslation } from 'react-i18next'
import { useDrillDownActions } from '../../hooks/useDrillDown'
import { useMissions } from '../../hooks/useMissions'
import { sanitizeForPrompt } from '../../lib/sanitizeForPrompt'
import { emitGitOpsGroupedViewOpened } from '../../lib/analytics'
import { ArgoCDApplicationSetsGroups } from './ArgoCDApplicationSets.GroupsPanel'
import { deriveAppSetRolloutGroups } from './ArgoCDApplicationSets.GroupsPanel.helpers'

interface ArgoCDApplicationSetsProps {
  config?: {
    cluster?: string
  }
}

type SortByOption = 'status' | 'name' | 'namespace' | 'appCount'

const SORT_OPTIONS_KEYS: ReadonlyArray<{ value: SortByOption; label: string }> = [
  { value: 'status', label: 'Status' },
  { value: 'name', label: 'Name' },
  { value: 'namespace', label: 'Namespace' },
  { value: 'appCount', label: 'App Count' },
]

const statusConfig: Record<string, { icon: typeof CheckCircle; color: string; bg: string }> = {
  Healthy: { icon: CheckCircle, color: 'text-green-400', bg: 'bg-green-500/20' },
  Progressing: { icon: RefreshCw, color: 'text-blue-400', bg: 'bg-blue-500/20' },
  Error: { icon: XCircle, color: 'text-red-400', bg: 'bg-red-500/20' },
  Unknown: { icon: AlertTriangle, color: 'text-muted-foreground', bg: 'bg-gray-500/20 dark:bg-gray-400/20' } }

const statusOrder: Record<string, number> = { Error: 0, Unknown: 1, Progressing: 2, Healthy: 3 }

const APPSET_SORT_COMPARATORS = {
  status: (a: ArgoApplicationSet, b: ArgoApplicationSet) => (statusOrder[a.status] ?? 5) - (statusOrder[b.status] ?? 5),
  name: commonComparators.string<ArgoApplicationSet>('name'),
  namespace: commonComparators.string<ArgoApplicationSet>('namespace'),
  appCount: (a: ArgoApplicationSet, b: ArgoApplicationSet) => b.appCount - a.appCount }

function ArgoCDApplicationSetsInternal({ config }: ArgoCDApplicationSetsProps) {
  const { t } = useTranslation('cards')
  const {
    applicationSets: allAppSets,
    isLoading,
    isRefreshing,
    isFailed,
    consecutiveFailures,
    isDemoData } = useArgoApplicationSets()
  // Grouped-rollout members (GitOps RFC Track 3, issue #25986): the per-set
  // sync health of the grouped view reads the Applications each set
  // generated, resolved through the appSet relation the backend reports.
  const { applications: allApps } = useArgoCDApplications()
  const { drillToArgoApp } = useDrillDownActions()
  const { startMission } = useMissions()
  const [viewMode, setViewMode] = useState<'sets' | 'groups'>('sets')

  // WAI-ARIA tablist keyboard navigation for the view toggle (#26014, the
  // #8883 AIAgents pattern): the two tab buttons carry a roving tabindex
  // (only the selected tab is tab-reachable; ArrowLeft/ArrowRight move
  // between them and Home/End wrap to the ends), so a keyboard user can
  // operate the sets/groups toggle without reaching for the mouse.
  const setsTabRef = useRef<HTMLButtonElement>(null)
  const groupsTabRef = useRef<HTMLButtonElement>(null)
  const viewTabRefs: Record<'sets' | 'groups', React.RefObject<HTMLButtonElement | null>> = {
    sets: setsTabRef,
    groups: groupsTabRef,
  }
  // Switching the toggle to the grouped-rollout view is the GitOps RFC
  // Phase 4 adoption signal for the grouped-rollout surface (#25986):
  // one event per switch into the view, mirroring the guided-mission
  // launcher's emission on the degraded-group path (#26059). Both entry
  // paths (mouse click and tablist keyboard navigation) route through it.
  const switchViewMode = (tab: 'sets' | 'groups') => {
    if (tab === 'groups') emitGitOpsGroupedViewOpened()
    setViewMode(tab)
  }
  const focusViewTab = (tab: 'sets' | 'groups') => {
    switchViewMode(tab)
    viewTabRefs[tab].current?.focus()
  }
  const handleViewTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      focusViewTab(viewMode === 'sets' ? 'groups' : 'sets')
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      focusViewTab(viewMode === 'sets' ? 'groups' : 'sets')
    } else if (e.key === 'Home') {
      e.preventDefault()
      focusViewTab('sets')
    } else if (e.key === 'End') {
      e.preventDefault()
      focusViewTab('groups')
    }
  }

  // Report loading state to CardWrapper
  const hasData = allAppSets.length > 0
  const { showSkeleton, showEmptyState } = useCardLoadingState({
    isLoading: isLoading && !hasData,
    isRefreshing,
    hasAnyData: hasData,
    isFailed,
    consecutiveFailures,
    isDemoData })

  // Pre-filter by config
  const preFiltered = (() => {
    let filtered = allAppSets
    if (config?.cluster) filtered = filtered.filter(a => a.cluster === config.cluster)
    return filtered
  })()

  // Grouped-rollout view (#25986): join the (config-scoped) set rows with
  // the Applications reporting an appSet relation, so per-group sync health
  // and the set's rollout state read as one operational story.
  const rolloutGroups = useMemo(
    () => deriveAppSetRolloutGroups(preFiltered, config?.cluster
      ? allApps.filter(a => a.cluster === config.cluster)
      : allApps),
    [preFiltered, allApps, config?.cluster])

  /** Drill from a group member into the Application's drill-down, carrying
   *  the grouped-rollout context so the set survives the drill (the issue's
   *  Done line): appSet names the group, and the set's own condition context
   *  rides along as appSetStatus. */
  const handleDrillApp = (app: ArgoApplication, appSetName: string) => {
    const setRow = rolloutGroups.find(g => g.name === appSetName)?.sets.find(s => s.cluster === app.cluster)
    drillToArgoApp(app.cluster, app.namespace, app.name, {
      syncStatus: app.syncStatus,
      healthStatus: app.healthStatus,
      source: app.source,
      lastSynced: app.lastSynced,
      appSet: appSetName,
      appSetStatus: setRow?.status })
  }

  /** Launch a read-only diagnosis mission for a degraded group: the mission
   *  prompt names the set, its member count, and the degraded members'
   *  statuses, so the agent starts from the grouped-rollout view the operator
   *  was looking at. Every cluster-supplied field is routed through
   *  sanitizeForPrompt before interpolation (issue #26008): an ApplicationSet
   *  name, namespace, or health status is whatever the cluster reports,
   *  including hostile strings, and the same defense the GitOps
   *  missionPrompts builders apply (contextLine) covers this launcher. */
  const handleLaunchGroupMission = (group: { name: string; apps: ArgoApplication[]; degraded: number; outOfSync: number; sets: ArgoApplicationSet[] }) => {
    // Prompt-injection bounds the missionPrompts.ts builders use for the
    // same fields (names/namespaces/clusters/statuses).
    const NAME_BOUND = 200
    const groupName = sanitizeForPrompt(group.name, NAME_BOUND)
    const setNamespace = sanitizeForPrompt(group.sets[0]?.namespace ?? 'argocd', NAME_BOUND)
    const degradedMembers = group.apps
      .filter(a => a.healthStatus !== 'Healthy' && a.healthStatus !== 'Progressing')
      .map(a => `${sanitizeForPrompt(a.name, NAME_BOUND)} (${sanitizeForPrompt(a.namespace, NAME_BOUND)}/${sanitizeForPrompt(a.cluster, NAME_BOUND)}, health ${sanitizeForPrompt(a.healthStatus, 40)})`)
    const cluster = group.apps[0]?.cluster ?? group.sets[0]?.cluster
    startMission({
      title: t('argoCDApplicationSets.groupMissionLauncherTitle', { name: group.name }),
      description: t('argoCDApplicationSets.groupMissionLauncherDescription', {
        name: group.name, count: group.degraded }),
      type: 'troubleshoot',
      cluster,
      initialPrompt: `Diagnose the degraded Argo CD ApplicationSet rollout "${groupName}".

The rollout group has ${group.apps.length} generated Application(s); ${group.degraded} are degraded and ${group.outOfSync} are out of sync.
Degraded members:
${degradedMembers.length > 0 ? degradedMembers.join('\n') : '(the set itself reports an Error condition)'}

Please:
1. Read the ApplicationSet object and its events to find the set-level failure reason (kubectl get/describe applicationset.argoproj.io ${groupName} -n ${setNamespace}).
2. For each degraded member Application, read its status and events to find whether the failure is the controller, the generated Application, or an upstream source.
3. Explain the rollout's failure in operator language: what the set generates, what broke, and which members are affected.
4. Recommend the smallest read-only next step for each failure family. Do not mutate cluster state.`,
      context: {
        kind: 'ApplicationSet',
        name: group.name,
        namespace: group.sets[0]?.namespace,
        cluster,
        gitopsFamily: 'controller-health',
        degradedCount: group.degraded,
        outOfSyncCount: group.outOfSync } })
  }

  // useCardData for search/cluster filter/sort/pagination
  const {
    items: appSets,
    totalItems,
    currentPage,
    totalPages,
    itemsPerPage,
    goToPage,
    needsPagination,
    setItemsPerPage,
    filters: {
      search: searchQuery,
      setSearch: setSearchQuery,
      localClusterFilter,
      toggleClusterFilter,
      clearClusterFilter,
      availableClusters,
      showClusterFilter,
      setShowClusterFilter,
      clusterFilterRef },
    sorting: {
      sortBy,
      setSortBy,
      sortDirection,
      setSortDirection },
    containerRef,
    containerStyle } = useCardData<ArgoApplicationSet, SortByOption>(preFiltered, {
    filter: {
      searchFields: ['name', 'namespace', 'cluster', 'template'],
      clusterField: 'cluster',
      storageKey: 'argocd-applicationsets' },
    sort: {
      defaultField: 'status',
      defaultDirection: 'asc' as SortDirection,
      comparators: APPSET_SORT_COMPARATORS },
    defaultLimit: 5 })

  // Stats
  const stats = {
    healthy: preFiltered.filter(a => a.status === 'Healthy').length,
    progressing: preFiltered.filter(a => a.status === 'Progressing').length,
    error: preFiltered.filter(a => a.status === 'Error').length,
    totalApps: preFiltered.reduce((sum, a) => sum + a.appCount, 0) }

  if (showSkeleton) {
    return (
      <div className="h-full flex flex-col min-h-card">
        <div className="flex flex-wrap items-center justify-between gap-y-2 mb-4">
          <Skeleton variant="text" width={150} height={20} />
          <Skeleton variant="rounded" width={80} height={28} />
        </div>
        <div className="space-y-2">
          <Skeleton variant="rounded" height={60} />
          <Skeleton variant="rounded" height={60} />
          <Skeleton variant="rounded" height={60} />
        </div>
      </div>
    )
  }

  if (showEmptyState) {
    return (
      <div className="card-empty-state">
        <Layers className="w-8 h-8 mb-2 opacity-50" />
        <p className="text-sm">{t('argoCDApplicationSets.noApplicationSets', 'No ApplicationSets found')}</p>
        <p className="text-xs mt-1">{t('argoCDApplicationSets.deployWithArgoCD', 'Deploy ApplicationSets with ArgoCD to manage fleet-wide deployments')}</p>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col min-h-card content-loaded">
      {/* Header with controls */}
      <div className="flex flex-wrap items-center justify-between gap-y-2 mb-3 shrink-0">
        <div className="flex items-center gap-2">
          <StatusBadge color="purple">
            {totalItems} AppSet{totalItems !== 1 ? 's' : ''}
          </StatusBadge>
          <StatusBadge color="blue">
            {stats.totalApps} generated app{stats.totalApps !== 1 ? 's' : ''}
          </StatusBadge>
        </div>
        <div className="flex items-center gap-2">
          <CardControlsRow
            clusterIndicator={localClusterFilter.length > 0 ? {
              selectedCount: localClusterFilter.length,
              totalCount: availableClusters.length } : undefined}
            clusterFilter={{
              availableClusters,
              selectedClusters: localClusterFilter,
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
              sortOptions: SORT_OPTIONS_KEYS.map(o => ({ ...o })),
              onSortChange: (v) => setSortBy(v as SortByOption),
              sortDirection,
              onSortDirectionChange: setSortDirection }}
            extra={
              <a
                href="https://argo-cd.readthedocs.io/en/stable/operator-manual/applicationset/"
                target="_blank"
                rel="noopener noreferrer"
                className="p-1 hover:bg-secondary rounded transition-colors text-muted-foreground hover:text-purple-400 min-h-11 min-w-11"
                title="ArgoCD ApplicationSet documentation"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            }
            className="mb-0"
          />
        </div>
      </div>

      {/* Integration notice — only shown in demo/fallback mode */}
      {isDemoData && !hasData && (
        <div className="flex items-start gap-2 p-2 mb-3 rounded-lg bg-purple-500/10 border border-purple-500/20 text-xs">
          <AlertCircle className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-purple-400 font-medium">{t('argoCDApplicationSets.demoNotice', 'ArgoCD ApplicationSet Integration')}</p>
            <p className="text-muted-foreground">
              {t('argoCDApplicationSets.installGuide', 'Install or configure ArgoCD with ApplicationSet controller.')}{' '}
              <a href="https://argo-cd.readthedocs.io/en/stable/operator-manual/applicationset/" target="_blank" rel="noopener noreferrer" className="text-purple-400 hover:underline inline-block py-2">
                Setup Guide →
              </a>
            </p>
          </div>
        </div>
      )}

      {/* Local Search */}
      <CardSearchInput
        value={searchQuery}
        onChange={setSearchQuery}
        placeholder="Search ApplicationSets..."
        className="mb-3"
      />

      {/* Stats */}
      <CardStatGrid className="@md:grid-cols-3 gap-2 mb-3">
        <div className="text-center p-2 rounded-lg bg-green-500/10">
          <p className="text-lg font-bold text-green-400">{stats.healthy}</p>
          <p className="text-xs text-muted-foreground">Healthy</p>
        </div>
        <div className="text-center p-2 rounded-lg bg-blue-500/10">
          <p className="text-lg font-bold text-blue-400">{stats.progressing}</p>
          <p className="text-xs text-muted-foreground">Progressing</p>
        </div>
        <div className="text-center p-2 rounded-lg bg-red-500/10">
          <p className="text-lg font-bold text-red-400">{stats.error}</p>
          <p className="text-xs text-muted-foreground">Error</p>
        </div>
      </CardStatGrid>

      {/* View toggle — flat set list vs per-set grouped rollouts (#25986).
          *  WAI-ARIA tablist keyboard navigation (issue #26014, the AIAgents
          *  #8883 pattern): ArrowLeft/Right move between the tabs with a
          *  roving tabindex, Home/End jump to the first/last tab, and
          *  Enter/Space activate the focused tab (native button behavior,
          *  kept for completeness with the pattern). */}
      <div className="flex items-center gap-1 mb-3" role="tablist" aria-label={t('argoCDApplicationSets.viewToggleAria')}>
        <button
          ref={setsTabRef}
          role="tab"
          aria-selected={viewMode === 'sets'}
          tabIndex={viewMode === 'sets' ? 0 : -1}
          onClick={() => switchViewMode('sets')}
          onKeyDown={handleViewTabKeyDown}
          className={`flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors ${
            viewMode === 'sets' ? 'bg-purple-500/20 text-purple-400' : 'text-muted-foreground hover:bg-secondary'
          }`}
        >
          <Layers className="w-3 h-3" />
          {t('argoCDApplicationSets.viewSets')}
        </button>
        <button
          ref={groupsTabRef}
          role="tab"
          aria-selected={viewMode === 'groups'}
          tabIndex={viewMode === 'groups' ? 0 : -1}
          onClick={() => switchViewMode('groups')}
          onKeyDown={handleViewTabKeyDown}
          className={`flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors ${
            viewMode === 'groups' ? 'bg-purple-500/20 text-purple-400' : 'text-muted-foreground hover:bg-secondary'
          }`}
        >
          <ListTree className="w-3 h-3" />
          {t('argoCDApplicationSets.viewGroups')}
        </button>
      </div>

      {/* ApplicationSet list / grouped rollouts */}
      <div ref={containerRef} className="flex-1 space-y-2 overflow-y-auto min-h-card-content" style={containerStyle}>
        {viewMode === 'groups' ? (
          rolloutGroups.length === 0 ? (
            <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
              {t('argoCDApplicationSets.noRolloutGroups')}
            </div>
          ) : (
            <ArgoCDApplicationSetsGroups
              groups={rolloutGroups}
              onDrillApp={handleDrillApp}
              onLaunchMission={handleLaunchGroupMission}
            />
          )
        ) : appSets.length === 0 ? (
          <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
            No matching ApplicationSets
          </div>
        ) : (
          appSets.map((appSet, idx) => {
            const statusCfg = statusConfig[appSet.status] || statusConfig.Unknown
            const StatusIcon = statusCfg.icon

            return (
              <div
                key={`${appSet.cluster}-${appSet.namespace}-${appSet.name}-${idx}`}
                className="p-3 rounded-lg bg-secondary/30 hover:bg-secondary/50 transition-colors group"
              >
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
          })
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

export function ArgoCDApplicationSets(props: ArgoCDApplicationSetsProps) {
  return (
    <DynamicCardErrorBoundary cardId="ArgoCDApplicationSets">
      <ArgoCDApplicationSetsInternal {...props} />
    </DynamicCardErrorBoundary>
  )
}

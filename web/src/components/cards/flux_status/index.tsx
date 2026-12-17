import { AlertTriangle, CheckCircle, GitBranch, GitCompare, Layers, Package, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { MetricTile } from '../../../lib/cards/CardComponents'
import { Skeleton, SkeletonList, SkeletonStats } from '../../ui/Skeleton'
import { useDrillDownActions } from '../../../hooks/useDrillDown'
import { useFluxStatus } from './useFluxStatus'
import type { FluxResourceKind, FluxResourceStatus } from './demoData'
import { CardBodyEmpty } from '../../../lib/cards/CardLayout'
import { useMissions } from '../../../hooks/useMissions'
import {
  dependencyFailurePrompt,
  blockedReconciliationPrompt,
  GITOPS_MISSION_TITLES,
} from '../../../lib/gitops/missionPrompts'
import { emitGitOpsMissionLaunched } from '../../../lib/analytics'

/** Flux statuses the HelmRelease drill-down's status styling recognizes. */
const HELM_STATUS_READY = 'deployed'
const HELM_STATUS_FAILED = 'failed'
const STATUS_READY = 'Ready'
const STATUS_NOT_READY = 'NotReady'
/** Drift drill-down statuses its severity styling recognizes. */
const DRIFT_STATUS_SYNCED = 'synced'
const DRIFT_STATUS_DRIFTED = 'Drifted'
/** The Flux Source kinds: a degraded Source blocks every Kustomization
 *  and HelmRelease that consumes it, so a Source row launches the
 *  dependency-failure family rather than a reconciliation one. */
const FLUX_SOURCE_KINDS: ReadonlySet<FluxResourceKind> = new Set<FluxResourceKind>([
  'GitRepository',
  'HelmRepository',
  'OCIRepository',
  'Bucket',
])

function ResourceSection({
  title,
  icon,
  items,
  showKind = false,
  onDrill,
  onDriftAnalysis,
}: {
  title: string
  icon: React.ReactNode
  items: FluxResourceStatus[]
  /** Show the kind chip per item — used for the Sources section, which mixes
   *  GitRepository, HelmRepository, OCIRepository, and Bucket kinds. */
  showKind?: boolean
  /** Open the resource's troubleshooting drill-down (GitOps RFC Track 3 deep link). */
  onDrill?: (item: FluxResourceStatus) => void
  /** Open the drift-analysis drill-down for the resource (GitOps RFC Track 3 deep link). */
  onDriftAnalysis?: (item: FluxResourceStatus) => void
}) {
  const { t } = useTranslation('cards')
  const { startMission } = useMissions()

  /** Launch the guided mission matching the row's failure family
   *  (GitOps RFC Track 3, issue #25987): a degraded Flux Source is a
   *  dependency failure; a degraded Kustomization or HelmRelease is a
   *  blocked reconciliation. Read-only diagnosis either way. */
  function launchGuidedMission(item: FluxResourceStatus) {
    const isSource: boolean = FLUX_SOURCE_KINDS.has(item.kind)
    const ctx = {
      kind: item.kind,
      name: item.name,
      namespace: item.namespace,
      cluster: item.cluster,
      statusDetail: item.reason,
      revision: item.revision,
    }
    emitGitOpsMissionLaunched(item.kind, isSource ? 'dependency-failure' : 'blocked-reconciliation')
    startMission({
      title: isSource
        ? GITOPS_MISSION_TITLES.dependencyFailure
        : GITOPS_MISSION_TITLES.blockedReconciliation,
      description: isSource
        ? `Diagnose the failed upstream source ${item.name} (${item.kind}) in ${item.namespace}`
        : `Diagnose the blocked reconciliation of ${item.name} (${item.kind}) in ${item.namespace}`,
      type: 'troubleshoot',
      cluster: item.cluster,
      initialPrompt: isSource ? dependencyFailurePrompt(ctx) : blockedReconciliationPrompt(ctx),
      context: { gitopsFamily: isSource ? 'dependency-failure' : 'blocked-reconciliation', ...ctx },
    })
  }


  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        {icon}
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      </div>

      {items.length === 0 ? (
        <div className="rounded-md bg-secondary/20 border border-border/40 px-3 py-2 text-xs text-muted-foreground">
          {t('fluxStatus.noResources')}
        </div>
      ) : (
        <div className="space-y-1.5">
          {items.map(item => (
            <div
              key={`${item.kind}:${item.cluster}:${item.namespace}:${item.name}`}
              role={onDrill ? 'button' : undefined}
              tabIndex={onDrill ? 0 : undefined}
              onKeyDown={onDrill
                ? (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }
                : undefined}
              onClick={onDrill ? () => onDrill(item) : undefined}
              title={onDrill ? t('fluxStatus.clickToTroubleshoot', { name: item.name }) : undefined}
              className={`rounded-md bg-secondary/30 px-3 py-2.5 space-y-1 ${onDrill ? 'cursor-pointer hover:bg-secondary/50 transition-colors group' : ''}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex items-center gap-1.5">
                  {item.ready ? (
                    <CheckCircle className="w-3.5 h-3.5 text-green-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-yellow-400 shrink-0" />
                  )}
                  <span className="text-xs font-medium truncate">{item.name}</span>
                  {showKind && (
                    <span className="text-xs px-1.5 py-0.5 rounded-full bg-secondary shrink-0 text-muted-foreground">
                      {item.kind}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {!item.ready && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); launchGuidedMission(item) }}
                      className="text-xs px-1.5 py-0.5 rounded-full bg-primary/15 text-primary hover:bg-primary/30 transition-colors inline-flex items-center gap-1"
                      title={t('fluxStatus.guidedMissionTitle')}
                      aria-label={t('fluxStatus.guidedMissionAria', { name: item.name })}
                    >
                      <Sparkles className="w-3 h-3" />
                      {t('fluxStatus.guidedMission')}
                    </button>
                  )}
                  <span
                    className={`text-xs px-1.5 py-0.5 rounded-full shrink-0 ${
                      item.ready
                        ? 'bg-green-500/20 text-green-400'
                        : 'bg-yellow-500/20 text-yellow-400'
                    }`}
                  >
                    {item.ready ? t('fluxStatus.statusReady') : t('fluxStatus.statusNotReady')}
                  </span>
                  {onDriftAnalysis && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); onDriftAnalysis(item) }}
                      className="p-1 rounded text-muted-foreground hover:text-purple-400 hover:bg-purple-500/10 transition-colors"
                      title={t('fluxStatus.driftAnalysis', { name: item.name })}
                      aria-label={t('fluxStatus.driftAnalysis', { name: item.name })}
                    >
                      <GitCompare className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="text-xs text-muted-foreground flex flex-wrap items-center justify-between gap-2">
                <span className="truncate">{item.namespace} | {item.cluster}</span>
                <span className="truncate">{item.reason || item.revision || '-'}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

export function FluxStatus() {
  const { t } = useTranslation('cards')
  const { data, error, showSkeleton, showEmptyState, isDemoData } = useFluxStatus()
  const { drillToKustomization, drillToHelm, drillToDrift } = useDrillDownActions()

  // GitOps RFC Track 3 deep links: Kustomization and HelmRelease rows open the
  // resource's troubleshooting drill-down; the drift icon opens drift analysis.
  const openTroubleshooting = (item: FluxResourceStatus) => {
    if (item.kind === 'Kustomization') {
      drillToKustomization(item.cluster, item.namespace, item.name, {
        kustomization: item.name,
        status: item.ready ? STATUS_READY : (item.reason || STATUS_NOT_READY),
        lastAppliedRevision: item.revision,
      })
      return
    }
    if (item.kind === 'HelmRelease') {
      drillToHelm(item.cluster, item.namespace, item.name, {
        status: item.ready ? HELM_STATUS_READY : (item.reason || HELM_STATUS_FAILED),
        revision: item.revision,
      })
    }
  }

  const openDriftAnalysis = (item: FluxResourceStatus) => {
    drillToDrift(item.cluster, {
      namespace: item.namespace,
      resource: item.name,
      status: item.ready ? DRIFT_STATUS_SYNCED : (item.reason || DRIFT_STATUS_DRIFTED),
    })
  }

  const totalNotReady = data.sources.notReady + data.kustomizations.notReady + data.helmReleases.notReady
  const isHealthy = data.health === 'healthy'

  if (showSkeleton) {
    return (
      <div className="h-full flex flex-col min-h-card gap-4">
        <div className="flex flex-wrap items-center justify-between gap-y-2">
          <Skeleton variant="rounded" width={140} height={28} />
          <Skeleton variant="rounded" width={90} height={20} />
        </div>
        <SkeletonStats className="grid-cols-2 @md:grid-cols-4" />
        <SkeletonList items={6} className="flex-1" />
      </div>
    )
  }

  if (error && showEmptyState) {
    return (
      <CardBodyEmpty className="gap-2">
        <AlertTriangle className="w-6 h-6 text-red-400" />
        <p className="text-sm text-red-400">{t('fluxStatus.fetchError')}</p>
      </CardBodyEmpty>
    )
  }

  if (data.health === 'not-installed') {
    return (
      <CardBodyEmpty className="gap-2">
        <GitBranch className="w-6 h-6 text-muted-foreground/50" />
        <p className="text-sm font-medium">{t('fluxStatus.notInstalled')}</p>
        <p className="text-xs text-center max-w-xs">{t('fluxStatus.notInstalledHint')}</p>
      </CardBodyEmpty>
    )
  }

  return (
    <div className="h-full flex flex-col min-h-card content-loaded gap-4 overflow-hidden relative">
      {isDemoData && <span className="demo-badge">{t('fluxStatus.demo')}</span>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium ${
            isHealthy
              ? 'bg-green-500/15 text-green-400'
              : 'bg-yellow-500/15 text-yellow-400'
          }`}
        >
          {isHealthy ? <CheckCircle className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          {isHealthy ? t('fluxStatus.healthy') : t('fluxStatus.degraded')}
        </div>
      </div>

      <div className="grid grid-cols-2 @md:grid-cols-4 gap-2">
        <MetricTile
          label={t('fluxStatus.sources')}
          value={data.sources.total}
          colorClass="text-cyan-400"
          icon={<GitBranch className="w-4 h-4 text-cyan-400" />}
        />
        <MetricTile
          label={t('fluxStatus.kustomizations')}
          value={data.kustomizations.total}
          colorClass="text-blue-400"
          icon={<Layers className="w-4 h-4 text-blue-400" />}
        />
        <MetricTile
          label={t('fluxStatus.helmReleases')}
          value={data.helmReleases.total}
          colorClass="text-purple-400"
          icon={<Package className="w-4 h-4 text-purple-400" />}
        />
        <MetricTile
          label={t('fluxStatus.notReady')}
          value={totalNotReady}
          colorClass={totalNotReady > 0 ? 'text-yellow-400' : 'text-green-400'}
          icon={
            totalNotReady > 0
              ? <AlertTriangle className="w-4 h-4 text-yellow-400" />
              : <CheckCircle className="w-4 h-4 text-green-400" />
          }
        />
      </div>

      <div className="space-y-3 overflow-y-auto scrollbar-thin pr-0.5">
        <ResourceSection
          title={t('fluxStatus.sectionSources')}
          icon={<GitBranch className="w-4 h-4 text-cyan-400" />}
          items={data.resources.sources}
          showKind
        />
        <ResourceSection
          title={t('fluxStatus.sectionKustomizations')}
          icon={<Layers className="w-4 h-4 text-blue-400" />}
          items={data.resources.kustomizations}
          onDrill={openTroubleshooting}
          onDriftAnalysis={openDriftAnalysis}
        />
        <ResourceSection
          title={t('fluxStatus.sectionHelmReleases')}
          icon={<Package className="w-4 h-4 text-purple-400" />}
          items={data.resources.helmReleases}
          onDrill={openTroubleshooting}
          onDriftAnalysis={openDriftAnalysis}
        />
      </div>
    </div>
  )
}

export default FluxStatus

import { useState, useMemo, type KeyboardEventHandler } from 'react'
import { useDrillDownActions, useDrillDown } from '../../../hooks/useDrillDown'
import { ClusterBadge } from '../../ui/ClusterBadge'
import { FileText, Code, Info, Tag, Zap, Loader2, Copy, Check, ChevronLeft, Layers, Server, Box, AlertCircle, RefreshCw } from 'lucide-react'
import { cn } from '../../../lib/cn'
import { StatusBadge } from '../../ui/StatusBadge'
import { getHealthColors } from '../../../lib/statusColors'
import { StatusIndicator } from '../../charts/StatusIndicator'
import { Gauge } from '../../charts/Gauge'
import { useTranslation } from 'react-i18next'
import { useReplicaSetDrillDown } from './useReplicaSetDrillDown'

interface Props {
  data: Record<string, unknown>
}

type TabType = 'overview' | 'pods' | 'events' | 'describe' | 'yaml'

const FOCUS_RING_CLASS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'

const handleButtonKeyDown: KeyboardEventHandler<HTMLButtonElement> = (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    e.currentTarget.click()
  }
}

export function ReplicaSetDrillDown({ data }: Props) {
  const { t } = useTranslation()
  const cluster = data.cluster as string
  const namespace = data.namespace as string
  const replicasetName = data.replicaset as string
  const { drillToNamespace, drillToCluster, drillToPod, drillToDeployment } = useDrillDownActions()
  const { state, pop } = useDrillDown()

  const [activeTab, setActiveTab] = useState<TabType>('overview')

  const {
    replicas,
    readyReplicas,
    pods,
    ownerDeployment,
    labels,
    eventsOutput,
    eventsLoading,
    describeOutput,
    describeLoading,
    yamlOutput,
    yamlLoading,
    copiedField,
    handleCopy,
    error,
    retry,
  } = useReplicaSetDrillDown(cluster, namespace, replicasetName)

  const isHealthy = readyReplicas === replicas && replicas > 0
  const healthColors = getHealthColors(isHealthy)
  const isLoading = eventsLoading || describeLoading || yamlLoading

  const TABS: { id: TabType; label: string; icon: typeof Info }[] = useMemo(() => [
    { id: 'overview', label: t('drilldown.tabs.overview'), icon: Info },
    { id: 'pods', label: `${t('drilldown.tabs.pods')} (${pods.length})`, icon: Box },
    { id: 'events', label: t('drilldown.tabs.events'), icon: Zap },
    { id: 'describe', label: t('drilldown.tabs.describe'), icon: FileText },
    { id: 'yaml', label: t('drilldown.tabs.yaml'), icon: Code },
  ], [t, pods.length])

  return (
    <div className="flex flex-col h-full -m-6">
      {/* Header */}
      <div className="px-6 pt-6 pb-4">
        <div className="flex items-center gap-6 text-sm">
          {state.stack.length > 1 && (
            <button
              type="button"
              onClick={pop}
              onKeyDown={handleButtonKeyDown}
              className={cn(
                'flex items-center gap-2 hover:bg-secondary/50 border border-transparent hover:border-border px-3 py-1.5 rounded-lg transition-all text-muted-foreground hover:text-foreground',
                FOCUS_RING_CLASS
              )}
              aria-label={t('drilldown.goBack')}
              title={t('drilldown.goBack')}
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              <span>{t('common.back')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => drillToNamespace(cluster, namespace)}
            onKeyDown={handleButtonKeyDown}
            className={cn(
              'flex items-center gap-2 hover:bg-purple-500/10 border border-transparent hover:border-purple-500/30 px-3 py-1.5 rounded-lg transition-all group cursor-pointer',
              FOCUS_RING_CLASS
            )}
          >
            <Layers className="w-4 h-4 text-purple-400" aria-hidden="true" />
            <span className="text-muted-foreground">{t('drilldown.fields.namespace')}</span>
            <span className="font-mono text-purple-400 group-hover:text-purple-300 transition-colors">{namespace}</span>
            <svg className="w-3 h-3 text-purple-400/70 group-hover:text-purple-400 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => drillToCluster(cluster)}
            onKeyDown={handleButtonKeyDown}
            className={cn(
              'flex items-center gap-2 hover:bg-blue-500/10 border border-transparent hover:border-blue-500/30 px-3 py-1.5 rounded-lg transition-all group cursor-pointer',
              FOCUS_RING_CLASS
            )}
          >
            <Server className="w-4 h-4 text-blue-400" aria-hidden="true" />
            <span className="text-muted-foreground">{t('drilldown.fields.cluster')}</span>
            <ClusterBadge cluster={cluster.split('/').pop() || cluster} size="sm" />
            <svg className="w-3 h-3 text-blue-400/70 group-hover:text-blue-400 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-border px-6">
        <div className="flex gap-1" role="tablist">
          {TABS.map((tab) => {
            const Icon = tab.icon
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={handleButtonKeyDown}
                className={cn(
                  'px-4 py-2 text-sm font-medium flex items-center gap-2 border-b-2 transition-colors',
                  FOCUS_RING_CLASS,
                  activeTab === tab.id
                    ? 'text-primary border-primary'
                    : 'text-muted-foreground border-transparent hover:text-foreground hover:border-border'
                )}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                {tab.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {error && (
          <div
            role="alert"
            className="flex items-center gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="flex-1">{error}</span>
            <button
              type="button"
              onClick={retry}
              onKeyDown={handleButtonKeyDown}
              disabled={isLoading}
              className={cn(
                'flex items-center gap-1.5 rounded-md bg-red-500/20 px-3 py-1.5 text-xs font-medium text-red-200 transition-colors hover:bg-red-500/30 disabled:opacity-50',
                FOCUS_RING_CLASS
              )}
            >
              <RefreshCw className={cn('w-3 h-3', isLoading && 'animate-spin')} aria-hidden="true" />
              {t('common.retry', 'Retry')}
            </button>
          </div>
        )}

        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* Status */}
            <div className={cn('p-4 rounded-lg border', healthColors.bg, healthColors.border)}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <StatusIndicator status={isHealthy ? 'healthy' : 'warning'} size="lg" />
                  <div>
                    <div className="text-lg font-semibold text-foreground">
                      {isHealthy ? 'Healthy' : 'Degraded'}
                    </div>
                    <div className="text-sm text-muted-foreground">ReplicaSet</div>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  {/* #6289: readiness is a health metric where high is good
                      (100% ready == healthy). Without invertColors the default
                      thresholds paint ≥90% red, so a perfectly-healthy
                      ReplicaSet showed a red gauge labeled "100%". */}
                  <Gauge value={readyReplicas} max={replicas} size="sm" invertColors={true} />
                  <div className="text-right">
                    <div className="text-2xl font-bold text-foreground">{readyReplicas}/{replicas}</div>
                    <div className="text-xs text-muted-foreground">{t('drilldown.fields.replicasReady')}</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Owner Deployment */}
            {ownerDeployment && (
              <div>
                <h3 className="text-sm font-semibold text-foreground mb-2">Owner Deployment</h3>
                <button
                  type="button"
                  onClick={() => drillToDeployment(cluster, namespace, ownerDeployment)}
                  onKeyDown={handleButtonKeyDown}
                  className={cn(
                    'px-3 py-2 rounded-lg bg-green-500/10 border border-green-500/30 text-green-400 hover:bg-green-500/20 flex items-center gap-2 text-sm group',
                    FOCUS_RING_CLASS
                  )}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                  </svg>
                  <span className="font-mono">{ownerDeployment}</span>
                  <svg className="w-3 h-3 text-green-400/75 group-hover:text-green-400 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              </div>
            )}

            {/* Labels */}
            {labels && Object.keys(labels).length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-2">
                  <Tag className="w-4 h-4 text-blue-400" aria-hidden="true" />
                  Labels
                </h3>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(labels).slice(0, 8).map(([key, value]) => (
                    <StatusBadge key={key} color="blue" size="xs" className="font-mono">
                      {key}={value}
                    </StatusBadge>
                  ))}
                  {Object.keys(labels).length > 8 && (
                    <span className="text-xs text-muted-foreground">+{Object.keys(labels).length - 8} more</span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'pods' && (
          <div className="space-y-3">
            {(pods || []).length > 0 ? (
              (pods || []).map((pod) => (
                <button
                  key={pod.name}
                  type="button"
                  onClick={() => drillToPod(cluster, namespace, pod.name, { status: pod.status, restarts: pod.restarts })}
                  onKeyDown={handleButtonKeyDown}
                  className={cn(
                    'w-full p-3 rounded-lg bg-card/50 border border-border hover:bg-card/80 flex items-center justify-between group transition-colors',
                    FOCUS_RING_CLASS
                  )}
                >
                  <div className="flex items-center gap-3">
                    <Box className="w-5 h-5 text-cyan-400" aria-hidden="true" />
                    <span className="font-mono text-foreground">{pod.name}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={cn(
                      'text-xs px-2 py-1 rounded',
                      pod.status === 'Running' ? 'bg-green-500/20 text-green-400' :
                      pod.status === 'Pending' ? 'bg-yellow-500/20 text-yellow-400' :
                      'bg-red-500/20 text-red-400'
                    )}>
                      {pod.status}
                    </span>
                    {pod.restarts > 0 && (
                      <span className="text-xs text-yellow-400">{pod.restarts} restarts</span>
                    )}
                    <svg className="w-4 h-4 text-muted-foreground group-hover:text-foreground transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </div>
                </button>
              ))
            ) : (
              <div className="p-4 rounded-lg bg-card/50 border border-border text-center text-muted-foreground">
                No pods found for this ReplicaSet
              </div>
            )}
          </div>
        )}

        {activeTab === 'events' && (
          <div>
            {eventsLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-6 h-6 animate-spin text-primary" />
                <span className="ml-2 text-muted-foreground">{t('drilldown.status.fetchingEvents')}</span>
              </div>
            ) : eventsOutput ? (
              <pre className="p-4 rounded-lg bg-black/50 border border-border overflow-auto max-h-[60vh] text-xs text-foreground font-mono whitespace-pre-wrap">
                {eventsOutput.includes('No resources found') ? 'No events found for this ReplicaSet' : eventsOutput}
              </pre>
            ) : (
              <div className="p-4 rounded-lg bg-yellow-500/10 border border-yellow-500/20 text-center">
                <p className="text-yellow-400">{t('drilldown.empty.localAgentNotConnected')}</p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'describe' && (
          <div>
            {describeLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-6 h-6 animate-spin text-primary" />
                <span className="ml-2 text-muted-foreground">{t('drilldown.status.runningDescribe')}</span>
              </div>
            ) : describeOutput ? (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => handleCopy('describe', describeOutput)}
                  onKeyDown={handleButtonKeyDown}
                  className={cn(
                    'absolute top-2 right-2 px-2 py-1 rounded bg-secondary/50 text-xs text-muted-foreground hover:text-foreground flex items-center gap-1',
                    FOCUS_RING_CLASS
                  )}
                >
                  {copiedField === 'describe' ? <><Check className="w-3 h-3 text-green-400" aria-hidden="true" /> Copied</> : <><Copy className="w-3 h-3" aria-hidden="true" /> Copy</>}
                </button>
                <pre className="p-4 rounded-lg bg-black/50 border border-border overflow-auto max-h-[60vh] text-xs text-foreground font-mono whitespace-pre-wrap">
                  {describeOutput}
                </pre>
              </div>
            ) : (
              <div className="p-4 rounded-lg bg-yellow-500/10 border border-yellow-500/20 text-center">
                <p className="text-yellow-400">{t('drilldown.empty.localAgentNotConnected')}</p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'yaml' && (
          <div>
            {yamlLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-6 h-6 animate-spin text-primary" />
                <span className="ml-2 text-muted-foreground">{t('drilldown.status.fetchingYaml')}</span>
              </div>
            ) : yamlOutput ? (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => handleCopy('yaml', yamlOutput)}
                  onKeyDown={handleButtonKeyDown}
                  className={cn(
                    'absolute top-2 right-2 px-2 py-1 rounded bg-secondary/50 text-xs text-muted-foreground hover:text-foreground flex items-center gap-1',
                    FOCUS_RING_CLASS
                  )}
                >
                  {copiedField === 'yaml' ? <><Check className="w-3 h-3 text-green-400" aria-hidden="true" /> Copied</> : <><Copy className="w-3 h-3" aria-hidden="true" /> Copy</>}
                </button>
                <pre className="p-4 rounded-lg bg-black/50 border border-border overflow-auto max-h-[60vh] text-xs text-foreground font-mono whitespace-pre-wrap">
                  {yamlOutput}
                </pre>
              </div>
            ) : (
              <div className="p-4 rounded-lg bg-yellow-500/10 border border-yellow-500/20 text-center">
                <p className="text-yellow-400">{t('drilldown.empty.localAgentNotConnected')}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

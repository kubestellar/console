import { useTranslation } from 'react-i18next'
import type { PodInfo } from '../../hooks/mcp/types'
import { useCachedAllPods } from '../../hooks/useCachedData'
import { useCardLoadingState } from './CardDataContext'
import { RefreshIndicator } from '../ui/RefreshIndicator'

/**
 * Detects whether a pod is an etcd member using multiple signals:
 * - Pod name contains 'etcd' (but not 'operator' or 'backup')
 * - Labels: component=etcd, tier=control-plane with app=etcd
 * - Container names: any container named 'etcd' or 'etcd-container'
 */
function isEtcdPod(pod: PodInfo): boolean {
  const name = pod.name?.toLowerCase() || ''
  const labels = pod.labels || {}

  // Exclude operator/backup pods regardless of detection method
  if (name.includes('operator') || name.includes('backup')) return false

  // Signal 1: Pod name contains 'etcd'
  if (name.includes('etcd')) return true

  // Signal 2: Labels indicate etcd (component=etcd or app.kubernetes.io/name=etcd)
  if (labels['component'] === 'etcd') return true
  if (labels['app.kubernetes.io/name'] === 'etcd') return true
  if (labels['app'] === 'etcd' && labels['tier'] === 'control-plane') return true

  // Signal 3: Container named 'etcd' inside the pod
  if (pod.containers?.some(c => c.name === 'etcd' || c.name === 'etcd-container')) return true

  return false
}

/**
 * Extract version from a container image reference.
 *
 * Handles common formats:
 *   - registry.k8s.io/etcd:3.5.6-0        → "3.5.6-0"
 *   - registry.k8s.io/etcd:3.5.6           → "3.5.6"
 *   - registry.k8s.io/etcd@sha256:abc123   → "" (digest-only, no version)
 *   - ""                                    → ""
 */
function parseImageVersion(image: string | undefined): string {
  if (!image) return ''
  // Digest-only reference (no tag)
  if (image.includes('@') && !image.includes(':')) return ''
  // Strip digest suffix if both tag and digest are present: image:tag@sha256:...
  const withoutDigest = image.split('@')[0]
  const colonIdx = withoutDigest.lastIndexOf(':')
  if (colonIdx < 0) return ''
  const tag = withoutDigest.substring(colonIdx + 1)
  // Ignore tags that look like port numbers (all digits, <6 chars)
  const MAX_PORT_DIGITS = 5
  if (/^\d+$/.test(tag) && tag.length <= MAX_PORT_DIGITS) return ''
  return tag
}

/**
 * Find the etcd container inside a pod and return its image version.
 * Prefers a container named "etcd" or "etcd-container"; falls back to
 * containers[0] only if no named match exists.
 */
function getEtcdVersion(pod: PodInfo): string {
  const containers = pod.containers || []
  const etcdContainer = containers.find(
    c => c.name === 'etcd' || c.name === 'etcd-container'
  )
  if (etcdContainer) return parseImageVersion(etcdContainer.image)
  // Fallback: first container (original behavior, but with safe parsing)
  if (containers.length > 0) return parseImageVersion(containers[0].image)
  return ''
}

/** Check if a cluster appears to be managed (no kube-system pods visible at all) */
function isManagedCluster(allPods: PodInfo[], cluster: string): boolean {
  return !allPods.some(p => (p.cluster || 'unknown') === cluster && p.namespace === 'kube-system')
}

export function EtcdStatus() {
  const { t } = useTranslation('cards')
  // Fetch from all namespaces so we catch etcd pods outside kube-system
  const { pods, isLoading, isRefreshing, isDemoFallback, isFailed, consecutiveFailures, lastRefresh } = useCachedAllPods()
  const hasData = pods.length > 0
  const { showSkeleton } = useCardLoadingState({
    isLoading: isLoading && !hasData,
    isRefreshing,
    hasAnyData: hasData,
    isDemoData: isDemoFallback,
    isFailed,
    consecutiveFailures,
    lastRefresh,
  })

  const etcdPods = pods.filter(isEtcdPod)

  const byCluster = (() => {
    const map = new Map<string, typeof etcdPods>()
    for (const pod of etcdPods) {
      const cluster = pod.cluster || 'unknown'
      if (!map.has(cluster)) map.set(cluster, [])
      map.get(cluster)!.push(pod)
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b))
  })()

  // Determine distinct clusters that have pods but no etcd detected
  const clustersWithoutEtcd = (() => {
    const allClusters = new Set(pods.map(p => p.cluster || 'unknown'))
    const etcdClusters = new Set(etcdPods.map(p => p.cluster || 'unknown'))
    return Array.from(allClusters).filter(c => !etcdClusters.has(c))
  })()

  if (showSkeleton) {
    return (
      <div className="space-y-2 p-1">
        {[1, 2, 3].map(i => (
          <div key={i} className="h-10 rounded bg-muted/50 animate-pulse" />
        ))}
      </div>
    )
  }

  if (byCluster.length === 0) {
    // Distinguish: are we seeing pods at all? If yes, etcd is truly not detected.
    // If no pods at all, we likely have no data.
    const hasAnyPods = pods.length > 0
    return (
      <div className="flex flex-col items-center justify-center h-full text-muted-foreground text-sm p-4">
        <div className="text-2xl mb-2">{hasAnyPods ? '🔍' : '🗄️'}</div>
        <div className="font-medium">
          {hasAnyPods ? t('etcdStatus.notDetected') : t('etcdStatus.managedByProvider')}
        </div>
        <div className="text-xs text-center mt-1">
          {hasAnyPods ? t('etcdStatus.notDetectedDescription') : t('etcdStatus.managedDescription')}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-2 p-1">
      <div className="flex items-start justify-between gap-2">
        <div className="text-xs text-muted-foreground">
          {t('etcdStatus.membersSummary', { members: etcdPods.length, clusters: byCluster.length })}
        </div>
        <RefreshIndicator
          isRefreshing={isRefreshing}
          lastUpdated={lastRefresh ? new Date(lastRefresh) : null}
          size="xs"
        />
      </div>
      {byCluster.map(([cluster, clusterPods]) => {
        const running = clusterPods.filter(p => p.status === 'Running')
        const totalRestarts = clusterPods.reduce((s, p) => s + (p.restarts || 0), 0)
        const allHealthy = running.length === clusterPods.length

        return (
          <div key={cluster} className="px-2 py-1.5 rounded-lg bg-muted/30 hover:bg-muted/50 transition-colors">
            <div className="flex flex-wrap items-center justify-between gap-y-2">
              <div className="flex items-center gap-2">
                <div className={`w-2 h-2 rounded-full ${allHealthy ? 'bg-status-success' : 'bg-status-error'}`} />
                <span className="text-sm font-medium">{cluster}</span>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>{t('etcdStatus.membersCount', { ready: running.length, total: clusterPods.length })}</span>
                {totalRestarts > 0 && <span className="text-orange-400">{t('etcdStatus.restarts', { count: totalRestarts })}</span>}
              </div>
            </div>
            <div className="flex gap-1 mt-1 flex-wrap">
              {clusterPods.map(pod => {
                const version = getEtcdVersion(pod)
                return (
                  <span
                    key={pod.name}
                    className={`text-xs px-1.5 py-0.5 rounded ${
                      pod.status === 'Running' ? 'bg-green-500/10 text-status-success' : 'bg-red-500/10 text-status-error'
                    }`}
                    title={pod.name}
                  >
                    {pod.status === 'Running' ? '✓' : '✗'} {version}
                  </span>
                )
              })}
            </div>
          </div>
        )
      })}
      {clustersWithoutEtcd.length > 0 && (
        <div className="mt-1 px-2 py-1.5 rounded-lg bg-muted/20 text-xs text-muted-foreground">
          <span className="font-medium">{(clustersWithoutEtcd ?? []).join(', ')}</span>
          {' — '}
          {clustersWithoutEtcd.some(c => isManagedCluster(pods, c))
            ? t('etcdStatus.managedByProvider')
            : t('etcdStatus.notDetected')}
        </div>
      )}
    </div>
  )
}

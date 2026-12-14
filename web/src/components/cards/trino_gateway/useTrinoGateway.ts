/**
 * Data-fetching hook for the Trino Gateway Monitor card.
 *
 * Discovers Trino coordinator and worker pods via label selectors
 * (app=trino,component=coordinator / component=worker) and Trino Gateway
 * pods (app=trino-gateway) across all connected clusters.
 */

import { useCache } from '../../../lib/cache'
import { useCardLoadingState } from '../CardDataContext'
import { fetchFromAllClusters } from '../../../lib/cache/fetcherUtils'
import {
  TRINO_GATEWAY_DEMO_DATA,
  type TrinoGatewayData,
  type TrinoClusterInfo,
  type TrinoGatewayInfo,
  type TrinoGatewayStatus,
  type TrinoGatewayBackend,
} from './demoData'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CACHE_KEY = 'trino-gateway-status'

const LABEL_TRINO_COORDINATOR = 'app=trino,component=coordinator'
const LABEL_TRINO_WORKER = 'app=trino,component=worker'
const LABEL_TRINO_GATEWAY = 'app=trino-gateway'

const INITIAL_DATA: TrinoGatewayData = {
  detected: false,
  trinoClusters: [],
  gateways: [],
  totalWorkers: 0,
  totalActiveQueries: 0,
  lastCheckTime: new Date().toISOString(),
}

// ---------------------------------------------------------------------------
// Backend response types
// ---------------------------------------------------------------------------

interface BackendPodInfo {
  name?: string
  namespace?: string
  status?: string
  ready?: string
  labels?: Record<string, string>
  cluster?: string
}

// ---------------------------------------------------------------------------
// Pod fetcher
// ---------------------------------------------------------------------------

/**
 * Does a pod's labels satisfy an equality-based `k=v,k2=v2` selector?
 *
 * The agent's /pods handler ignores `labelSelector` (it reads only `cluster`
 * and `namespace`, and lists with empty ListOptions), so the fan-out below
 * gets every pod in each cluster back and the selector must be applied
 * client-side - the same shape the karmada (isKarmadaControllerPod) and
 * cubefs (isCubefsPod) cards use for their pod discovery.
 */
function podMatchesSelector(pod: BackendPodInfo, labelSelector: string): boolean {
  const labels = pod.labels ?? {}
  for (const requirement of labelSelector.split(',')) {
    const eq = requirement.indexOf('=')
    if (eq <= 0) return false
    const key = requirement.slice(0, eq)
    const value = requirement.slice(eq + 1)
    if (labels[key] !== value) return false
  }
  return true
}

/**
 * Fetch pods with a label selector across every connected cluster (#25828).
 *
 * The agent's /pods handler requires a `cluster` parameter and ignores
 * `labelSelector`, so the old single call (/pods?labelSelector=<sel> with no
 * cluster) answered 200 with {pods: [], error: "cluster parameter required"},
 * and the card read that empty list as "not detected" forever. This fetcher
 * fans out per cluster exactly like the core pods prefetcher does
 * (useCachedData.ts), passing both the label selector and the cluster, so
 * each query reaches a real cluster and the card's "pods across all
 * connected clusters" contract holds. The handler still ignores the
 * selector, so the results are filtered against it client-side.
 */
async function fetchPodsByLabel(labelSelector: string): Promise<BackendPodInfo[]> {
  try {
    const pods = await fetchFromAllClusters<BackendPodInfo>('pods', 'pods', { labelSelector })
    return pods.filter(pod => podMatchesSelector(pod, labelSelector))
  } catch {
    // Every cluster errored or none are connected yet; the caller's
    // not-detected branch handles the empty result.
    return []
  }
}

// ---------------------------------------------------------------------------
// Pod helpers
// ---------------------------------------------------------------------------

function isPodReady(pod: BackendPodInfo): boolean {
  const status = (pod.status ?? '').toLowerCase()
  const ready = pod.ready ?? ''
  if (status !== 'running') return false
  const parts = ready.split('/')
  if (parts.length !== 2) return false
  return parts[0] === parts[1] && parseInt(parts[0], 10) > 0
}

/** Build a composite key for grouping pods by cluster + namespace. */
function clusterKey(pod: BackendPodInfo): string {
  return `${pod.cluster ?? 'unknown'}/${pod.namespace ?? 'default'}`
}

// ---------------------------------------------------------------------------
// Cluster aggregation
// ---------------------------------------------------------------------------

function aggregateTrinoClusters(
  coordinators: BackendPodInfo[],
  workers: BackendPodInfo[],
): TrinoClusterInfo[] {
  // Group coordinators by cluster/namespace
  const clusterMap = new Map<string, { coordinators: BackendPodInfo[]; workers: BackendPodInfo[] }>()

  for (const pod of coordinators) {
    const key = clusterKey(pod)
    if (!clusterMap.has(key)) clusterMap.set(key, { coordinators: [], workers: [] })
    clusterMap.get(key)!.coordinators.push(pod)
  }

  for (const pod of workers) {
    const key = clusterKey(pod)
    if (!clusterMap.has(key)) clusterMap.set(key, { coordinators: [], workers: [] })
    clusterMap.get(key)!.workers.push(pod)
  }

  const clusters: TrinoClusterInfo[] = []

  for (const [key, group] of clusterMap) {
    const [cluster, namespace] = key.split('/')
    const trinoClusterLabel = group.coordinators[0]?.labels?.['app.kubernetes.io/instance'] ?? ''
    const name = trinoClusterLabel || `trino-${cluster}`
    const coordinatorReady = group.coordinators.some(isPodReady)
    const workerCount = group.workers.length

    clusters.push({
      name,
      cluster,
      namespace,
      coordinatorReady,
      workerCount,
      // Active/queued queries cannot be determined from pod metadata alone;
      // these would require the Trino REST API (/v1/query). Default to 0.
      activeQueries: 0,
      queuedQueries: 0,
    })
  }

  return clusters
}

// ---------------------------------------------------------------------------
// Gateway aggregation
// ---------------------------------------------------------------------------

function aggregateGateways(
  gatewayPods: BackendPodInfo[],
  trinoClusters: TrinoClusterInfo[],
): TrinoGatewayInfo[] {
  // Group gateway pods by cluster/namespace
  const gwMap = new Map<string, BackendPodInfo[]>()

  for (const pod of gatewayPods) {
    const key = clusterKey(pod)
    if (!gwMap.has(key)) gwMap.set(key, [])
    gwMap.get(key)!.push(pod)
  }

  const gateways: TrinoGatewayInfo[] = []

  for (const [key, pods] of gwMap) {
    const [cluster, namespace] = key.split('/')
    const allReady = pods.every(isPodReady)
    const anyReady = pods.some(isPodReady)

    let status: TrinoGatewayStatus = 'down'
    if (allReady) status = 'healthy'
    else if (anyReady) status = 'degraded'

    // Each known Trino cluster is a potential backend for this gateway
    const backends: TrinoGatewayBackend[] = trinoClusters.map(tc => ({
      name: tc.name,
      cluster: tc.cluster,
      active: tc.coordinatorReady,
      draining: false,
    }))

    const instanceLabel = pods[0]?.labels?.['app.kubernetes.io/instance'] ?? ''
    const name = instanceLabel || `trino-gateway-${cluster}`

    gateways.push({
      name,
      cluster,
      namespace,
      status,
      backends,
    })
  }

  return gateways
}

// ---------------------------------------------------------------------------
// Live data fetcher
// ---------------------------------------------------------------------------

async function fetchTrinoGatewayData(): Promise<TrinoGatewayData> {
  const [coordinators, workers, gatewayPods] = await Promise.all([
    fetchPodsByLabel(LABEL_TRINO_COORDINATOR),
    fetchPodsByLabel(LABEL_TRINO_WORKER),
    fetchPodsByLabel(LABEL_TRINO_GATEWAY),
  ])

  const detected = coordinators.length > 0 || workers.length > 0 || gatewayPods.length > 0
  if (!detected) {
    return {
      detected: false,
      trinoClusters: [],
      gateways: [],
      totalWorkers: 0,
      totalActiveQueries: 0,
      lastCheckTime: new Date().toISOString(),
    }
  }

  const trinoClusters = aggregateTrinoClusters(coordinators, workers)
  const gateways = aggregateGateways(gatewayPods, trinoClusters)
  const totalWorkers = trinoClusters.reduce((sum, c) => sum + c.workerCount, 0)
  const totalActiveQueries = trinoClusters.reduce((sum, c) => sum + c.activeQueries, 0)

  return {
    detected: true,
    trinoClusters,
    gateways,
    totalWorkers,
    totalActiveQueries,
    lastCheckTime: new Date().toISOString(),
  }
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useTrinoGateway() {
  const {
    data,
    isLoading,
    isRefreshing,
    isFailed,
    consecutiveFailures,
    isDemoFallback,
  } = useCache<TrinoGatewayData>({
    key: CACHE_KEY,
    category: 'default',
    initialData: INITIAL_DATA,
    demoData: TRINO_GATEWAY_DEMO_DATA,
    persist: true,
    fetcher: fetchTrinoGatewayData,
  })

  const effectiveIsDemoData = isDemoFallback && !isLoading

  const hasAnyData = data.detected
    ? ((data.trinoClusters || []).length > 0 || (data.gateways || []).length > 0)
    : !isFailed // "not detected" is a valid state

  const { showSkeleton, showEmptyState } = useCardLoadingState({
    isLoading: isLoading && !hasAnyData,
    isRefreshing,
    hasAnyData,
    isFailed,
    consecutiveFailures,
    isDemoData: effectiveIsDemoData,
  })

  return {
    data,
    showSkeleton,
    showEmptyState,
    error: isFailed && !hasAnyData,
  }
}

// Exported for unit tests (see flux_status __testables for the pattern).
export const __testables = {
  fetchPodsByLabel,
  podMatchesSelector,
  fetchTrinoGatewayData,
}

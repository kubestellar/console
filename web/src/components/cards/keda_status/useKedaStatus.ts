import { useCache } from '../../../lib/cache'
import { useCardLoadingState } from '../CardDataContext'
import { useDemoMode } from '../../../hooks/useDemoMode'
import { KEDA_DEMO_DATA, type KedaDemoData, type KedaScaledObject, type KedaTriggerType } from './demoData'
import { FETCH_DEFAULT_TIMEOUT_MS } from '../../../lib/constants'
import { authFetch, isAuthFallbackStatus } from '../../../lib/api'
import { fetchFromAllClusters } from '../../../lib/cache/fetcherUtils'
import { LOCAL_AGENT_HTTP_URL } from '../../../lib/constants/network'

export type KedaStatus = KedaDemoData

const INITIAL_DATA: KedaStatus = {
  health: 'not-installed',
  operatorPods: { ready: 0, total: 0 },
  scaledObjects: [],
  totalScaledJobs: 0,
  lastCheckTime: new Date().toISOString(),
}

const CACHE_KEY = 'keda-status'

// ---------------------------------------------------------------------------
// Backend response types
// ---------------------------------------------------------------------------

interface BackendPodInfo {
  name?: string
  namespace?: string
  status?: string
  ready?: string
  labels?: Record<string, string>
}

interface CRItem {
  name: string
  namespace?: string
  cluster: string
  status?: Record<string, unknown>
  spec?: Record<string, unknown>
  labels?: Record<string, string>
}

interface CRResponse {
  items?: CRItem[]
  isDemoData?: boolean
}

// ---------------------------------------------------------------------------
// Pod helpers
// ---------------------------------------------------------------------------

function isKedaOperatorPod(pod: BackendPodInfo): boolean {
  const labels = pod.labels ?? {}
  const name = (pod.name ?? '').toLowerCase()
  return (
    labels['app'] === 'keda-operator' ||
    labels['app.kubernetes.io/name'] === 'keda-operator' ||
    labels['app.kubernetes.io/part-of'] === 'keda-operator' ||
    name.startsWith('keda-operator') ||
    name.startsWith('keda-metrics-apiserver')
  )
}

function isPodReady(pod: BackendPodInfo): boolean {
  const status = (pod.status ?? '').toLowerCase()
  const ready = pod.ready ?? ''
  if (status !== 'running') return false
  const parts = ready.split('/')
  if (parts.length !== 2) return false
  return parts[0] === parts[1] && parseInt(parts[0], 10) > 0
}

// ---------------------------------------------------------------------------
// CRD helpers
// ---------------------------------------------------------------------------

async function fetchCR(group: string, version: string, resource: string): Promise<CRItem[]> {
  const params = new URLSearchParams({ group, version, resource })
  const resp = await authFetch(`${LOCAL_AGENT_HTTP_URL}/custom-resources?${params}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(FETCH_DEFAULT_TIMEOUT_MS),
  })
  if (!resp.ok) {
    // 401/403 legitimately reads as "no data" (auth); anything else (a 404
    // from an agent that predates the route, first of all) must surface as
    // an error state, not an empty "not installed" list (#25828).
    if (isAuthFallbackStatus(resp.status)) return []
    throw new Error(`custom-resources ${group}/${version}/${resource} fetch failed with HTTP ${resp.status}`)
  }
  const body: CRResponse = await resp.json()
  return body.items ?? []
}

/** Known KEDA trigger types that map to our union type. */
const KNOWN_TRIGGER_TYPES = new Set<string>([
  'kafka', 'prometheus', 'rabbitmq', 'aws-sqs-queue',
  'azure-servicebus', 'redis', 'cron', 'cpu', 'memory', 'external',
])

/** Parse a KEDA ScaledObject CRD into our app shape. */
function parseScaledObject(item: CRItem): KedaScaledObject {
  const spec = (item.spec ?? {}) as Record<string, unknown>
  const status = (item.status ?? {}) as Record<string, unknown>

  // Target workload
  const scaleTargetRef = (spec.scaleTargetRef ?? {}) as Record<string, unknown>
  const target = (scaleTargetRef.name as string) ?? ''

  // Replica bounds
  const minReplicas = typeof spec.minReplicaCount === 'number' ? spec.minReplicaCount : 0
  const maxReplicas = typeof spec.maxReplicaCount === 'number' ? spec.maxReplicaCount : 0

  // Parse triggers from spec
  const rawTriggers = Array.isArray(spec.triggers) ? spec.triggers : []
  const triggers = rawTriggers.map((t: unknown) => {
    const trigger = t as Record<string, unknown>
    const triggerType = (trigger.type as string) ?? 'external'
    const metadata = (trigger.metadata ?? {}) as Record<string, string>

    // Derive a human-readable source from trigger metadata
    const source = metadata.topic ?? metadata.queueName ?? metadata.query ??
      metadata.address ?? metadata.schedule ?? metadata.listName ?? triggerType

    return {
      type: (KNOWN_TRIGGER_TYPES.has(triggerType) ? triggerType : 'external') as KedaTriggerType,
      source,
      currentValue: 0,
      targetValue: 0,
    }
  })

  // Derive status from conditions
  const conditions = Array.isArray(status.conditions) ? status.conditions : []
  let scaledObjectStatus: KedaScaledObject['status'] = 'ready'
  for (const c of conditions) {
    const cond = c as Record<string, unknown>
    if (cond.type === 'Ready' && cond.status === 'False') {
      scaledObjectStatus = 'error'
      break
    }
    if (cond.type === 'Active' && cond.status === 'False') {
      scaledObjectStatus = 'paused'
    }
  }

  return {
    name: item.name,
    namespace: item.namespace ?? '',
    status: scaledObjectStatus,
    target,
    currentReplicas: 0,
    desiredReplicas: 0,
    minReplicas,
    maxReplicas,
    triggers,
  }
}

// ---------------------------------------------------------------------------
// Pod fetcher
// ---------------------------------------------------------------------------

/** Selector the KEDA pods query carries (the agent ignores it server-side). */
const LABEL_KEDA_OPERATOR = 'app.kubernetes.io/part-of=keda-operator'

/**
 * Fetch pods across every connected cluster (#25828).
 *
 * The agent's /pods handler requires a `cluster` parameter and ignores
 * `labelSelector`, so the old single calls (/pods?labelSelector=... and a
 * bare /pods, both without cluster) answered 200 with {pods: [], error:
 * "cluster parameter required"} — and fetchPods saw resp.ok, took the empty
 * list, and the card rendered "not installed" forever on clusters where
 * KEDA runs. This fans out per cluster exactly like the core pods
 * prefetcher (useCachedData.ts), passing both the label selector and each
 * cluster name. The handler still applies neither, so the results are
 * filtered client-side by the same isKedaOperatorPod predicate the old
 * code used.
 */
async function fetchPods(params: { labelSelector?: string }): Promise<BackendPodInfo[]> {
  try {
    return await fetchFromAllClusters<BackendPodInfo>('pods', 'pods', { ...params })
  } catch {
    // Every cluster errored or none are connected yet; the caller's
    // not-installed branch handles the empty result (same semantics as
    // trino_gateway's fetchPodsByLabel).
    return []
  }
}

// ---------------------------------------------------------------------------
// Main fetcher
// ---------------------------------------------------------------------------

async function fetchKedaStatus(): Promise<KedaStatus> {
  // Step 1: Detect operator pods (label-filtered first, then unfiltered
  // fallback), fanned out across every connected cluster since the agent
  // requires `cluster` and ignores `labelSelector` (#25828).
  const labeledPods = await fetchPods({ labelSelector: LABEL_KEDA_OPERATOR })
  const kedaPods = labeledPods.length > 0
    ? labeledPods.filter(isKedaOperatorPod)
    : (await fetchPods({})).filter(isKedaOperatorPod)

  if (kedaPods.length === 0) {
    return {
      ...INITIAL_DATA,
      health: 'not-installed',
      lastCheckTime: new Date().toISOString(),
    }
  }

  const readyPods = kedaPods.filter(isPodReady).length
  const allReady = readyPods === kedaPods.length

  // Step 2: Fetch ScaledObject and ScaledJob CRDs. A 404 agent throws
  // inside fetchCR and surfaces as the card's error state, not an
  // empty list (#25828).
  const [scaledObjectItems, scaledJobItems] = await Promise.all([
    fetchCR('keda.sh', 'v1alpha1', 'scaledobjects'),
    fetchCR('keda.sh', 'v1alpha1', 'scaledjobs'),
  ])

  const scaledObjects = scaledObjectItems.map(parseScaledObject)

  return {
    health: allReady ? 'healthy' : 'degraded',
    operatorPods: { ready: readyPods, total: kedaPods.length },
    scaledObjects,
    totalScaledJobs: scaledJobItems.length,
    lastCheckTime: new Date().toISOString(),
  }
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export interface UseKedaStatusResult {
  data: KedaStatus
  loading: boolean
  isRefreshing: boolean
  error: boolean
  consecutiveFailures: number
  showSkeleton: boolean
  showEmptyState: boolean
  // Issue 8836: exposed so the card can render a "Last updated X ago" indicator
  // using the cache-layer refresh timestamp instead of the server-side
  // lastCheckTime (which does not advance across cache rehydrates).
  lastRefresh: number | null
  isDemoFallback: boolean
}

export function useKedaStatus(): UseKedaStatusResult {
  // Issue 8836: subscribe to demo mode toggles so the card swaps to demo data
  // immediately (and shows the Demo badge / yellow outline) when the user
  // flips demo mode on, instead of only switching when the cache layer falls
  // back after a fetch failure.
  const { isDemoMode } = useDemoMode()

  const {
    data: liveData,
    isLoading,
    isRefreshing,
    isFailed,
    consecutiveFailures,
    isDemoFallback,
    lastRefresh,
  } = useCache<KedaStatus>({
    key: CACHE_KEY,
    category: 'default',
    initialData: INITIAL_DATA,
    demoData: KEDA_DEMO_DATA,
    persist: true,
    fetcher: fetchKedaStatus,
  })

  const data = isDemoMode ? KEDA_DEMO_DATA : liveData
  const effectiveIsDemoData = isDemoMode || (isDemoFallback && !isLoading)

  const hasAnyData = (data.operatorPods?.total ?? 0) > 0 || (data.scaledObjects || []).length > 0

  const { showSkeleton, showEmptyState } = useCardLoadingState({
    isLoading: isLoading && !isDemoMode && !hasAnyData,
    isRefreshing,
    hasAnyData,
    isFailed,
    consecutiveFailures,
    isDemoData: effectiveIsDemoData,
  })

  return {
    data,
    loading: isLoading && !isDemoMode,
    isRefreshing,
    error: isFailed && !hasAnyData && !isDemoMode,
    consecutiveFailures,
    showSkeleton,
    showEmptyState,
    lastRefresh,
    isDemoFallback: effectiveIsDemoData,
  }
}

// Exported for unit tests (see flux_status __testables for the pattern).
export const __testables = {
  fetchCR,
  fetchPods,
}

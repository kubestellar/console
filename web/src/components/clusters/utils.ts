import { ClusterInfo } from '../../hooks/useMCP'
import { safeGetItem, safeSetItem } from '../../lib/utils/localStorage'

/**
 * Canonical cluster health states surfaced by the shared helper.
 *
 * Priority (first match wins):
 * 1. `neverConnected` → `unknown`  (never produced a successful probe)
 * 2. `healthUnknown`  → `unknown`  (no probe has returned yet)
 * 3. unreachable      → `unreachable`
 * 4. `healthy === true`  → `healthy`
 * 5. `healthy === false` → `unhealthy`
 * 6. fallback         → `loading` or `unknown`
 *
 * - `healthy`    — backend reports healthy=true
 * - `unhealthy`  — backend reports healthy=false AND no higher-priority
 *                  signal (healthUnknown/neverConnected) is set
 * - `unreachable`— reachable=false or an unreachable errorType
 * - `loading`    — `healthy` is undefined AND one of:
 *                    (a) an explicit refresh is in progress
 *                        (`refreshing===true`) and `nodeCount` is either
 *                        undefined or 0 (no cached node data to show), OR
 *                    (b) no probe has completed yet — both `nodeCount`
 *                        and `reachable` are undefined (initial load).
 *                  An explicit refresh on a cluster that already has
 *                  cached node data (`nodeCount > 0`) does NOT return
 *                  loading; it returns the cached state.
 * - `unknown`    — no authoritative health signal (no successful probe
 *                  yet or `healthUnknown`/`neverConnected` from backend)
 *
 * See #5923, #5924, #5928, #5942 for the history behind these states.
 */
export type ClusterHealthState =
  | 'healthy'
  | 'unhealthy'
  | 'unreachable'
  | 'loading'
  | 'unknown'

// Helper to determine if cluster is unreachable vs just unhealthy
// IMPORTANT: Only mark as unreachable with CORROBORATED evidence
// The useMCP hook only sets reachable=false after 5 minutes of consecutive failures
// This prevents fluctuation from transient network issues or slow health checks
export const isClusterUnreachable = (c: ClusterInfo): boolean => {
  // Only trust reachable=false - this is set after 5+ minutes of failures
  // Do NOT use nodeCount === 0 alone as it can be transient
  if (c.reachable === false) return true
  // Error type is only set after confirmed failures, so trust it
  if (c.errorType && ['timeout', 'network', 'certificate', 'auth'].includes(c.errorType)) return true
  return false
}

/**
 * Centralised cluster-health state machine (#5928).
 *
 * This is the single source of truth for cluster health across the whole
 * UI. Every component that needs to decide between healthy / unhealthy /
 * loading / unknown / unreachable MUST use this helper so that badges,
 * counts, and status indicators never disagree (#5920).
 */
export const getClusterHealthState = (c: ClusterInfo): ClusterHealthState => {
  // Priority order matters here — see #5942. The backend sets
  // `healthy: false` together with `healthUnknown: true` / `neverConnected: true`
  // for clusters that have never successfully reported health. We must
  // surface those as `unknown`, not as `unhealthy`, so the UI doesn't
  // alarm on clusters we've simply never heard from.
  if (c.neverConnected === true) return 'unknown'
  if (c.healthUnknown === true) return 'unknown'
  if (isClusterUnreachable(c)) return 'unreachable'
  if (c.healthy === true) return 'healthy'
  if (c.healthy === false) return 'unhealthy'
  // Health is undefined. Prefer a distinct `loading` state when we're
  // actively refreshing and have no cached node data (#5924).
  if (c.refreshing === true && (c.nodeCount === undefined || c.nodeCount === 0)) {
    return 'loading'
  }
  if (c.nodeCount === undefined && c.reachable === undefined) {
    return 'loading'
  }
  // No authoritative health signal — surface as unknown rather than
  // silently defaulting to healthy (#5923).
  return 'unknown'
}

/**
 * Backwards-compatible boolean helper used by stats counts and filter
 * tabs. Returns true only when the state machine reports `healthy`.
 * Previously this helper defaulted to true when health was unknown and
 * nodes were present; that was the bug behind #5923.
 */
export const isClusterHealthy = (c: ClusterInfo): boolean => {
  return getClusterHealthState(c) === 'healthy'
}

// Helper to check if cluster has token/auth expired error
export const isClusterTokenExpired = (c: ClusterInfo): boolean => {
  return c.errorType === 'auth'
}

// Helper to check if cluster is network offline (not auth issue)
export const isClusterNetworkOffline = (c: ClusterInfo): boolean => {
  if (!isClusterUnreachable(c)) return false
  return c.errorType !== 'auth'
}

export interface ClusterHealthSummaryCounts {
  healthy: number
  unhealthy: number
  unreachable: number
  loading: number
  unknown: number
  tokenExpired: number
  networkOffline: number
}

export const summarizeClusterHealth = (clusters: ClusterInfo[]): ClusterHealthSummaryCounts => {
  return clusters.reduce<ClusterHealthSummaryCounts>((summary, cluster) => {
    const state = getClusterHealthState(cluster)

    switch (state) {
      case 'healthy':
        summary.healthy += 1
        break
      case 'unhealthy':
        summary.unhealthy += 1
        break
      case 'unreachable':
        summary.unreachable += 1
        if (isClusterTokenExpired(cluster)) {
          summary.tokenExpired += 1
        } else {
          summary.networkOffline += 1
        }
        break
      case 'loading':
        summary.loading += 1
        break
      case 'unknown':
        summary.unknown += 1
        break
    }

    return summary
  }, {
    healthy: 0,
    unhealthy: 0,
    unreachable: 0,
    loading: 0,
    unknown: 0,
    tokenExpired: 0,
    networkOffline: 0,
  })
}

// Helper to determine if cluster health is still loading
// Returns true only when actively refreshing - keeps left/right indicators in sync
export const isClusterLoading = (c: ClusterInfo): boolean => {
  return c.refreshing === true
}

// Helper to format labels/annotations for tooltip
/** Max characters shown for a label/annotation value before it truncates. */
const METADATA_VALUE_TRUNCATE_LIMIT = 50

export function formatMetadata(labels?: Record<string, string>, annotations?: Record<string, string>): string {
  const parts: string[] = []
  if (labels && Object.keys(labels).length > 0) {
    parts.push('Labels:')
    Object.entries(labels).slice(0, 5).forEach(([k, v]) => {
      parts.push(`  ${k}=${v}`)
    })
    if (Object.keys(labels).length > 5) {
      parts.push(`  ... and ${Object.keys(labels).length - 5} more`)
    }
  }
  if (annotations && Object.keys(annotations).length > 0) {
    if (parts.length > 0) parts.push('')
    parts.push('Annotations:')
    Object.entries(annotations).slice(0, 3).forEach(([k, v]) => {
      const truncatedValue = v.length > METADATA_VALUE_TRUNCATE_LIMIT ? v.slice(0, METADATA_VALUE_TRUNCATE_LIMIT) + '...' : v
      parts.push(`  ${k}=${truncatedValue}`)
    })
    if (Object.keys(annotations).length > 3) {
      parts.push(`  ... and ${Object.keys(annotations).length - 3} more`)
    }
  }
  return parts.join('\n')
}

export interface ClusterCard {
  id: string
  card_type: string
  config: Record<string, unknown>
  title?: string
}

// Storage key for cluster page cards
const CLUSTERS_CARDS_KEY = 'kubestellar-clusters-cards'

export function loadClusterCards(): ClusterCard[] {
  try {
    const stored = safeGetItem(CLUSTERS_CARDS_KEY)
    if (!stored) return []
    const parsed = JSON.parse(stored)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveClusterCards(cards: ClusterCard[]): void {
  safeSetItem(CLUSTERS_CARDS_KEY, JSON.stringify(cards))
}

// Cloud provider display type (excludes 'kubernetes' which maps to 'unknown' at call sites)
export type ClusterDetailCloudProvider = 'eks' | 'gke' | 'aks' | 'openshift' | 'oci' | 'alibaba' | 'digitalocean' | 'rancher' | 'coreweave' | 'kind' | 'minikube' | 'k3s' | 'unknown'

export function getProviderInfo(provider: ClusterDetailCloudProvider): { color: string; bgColor: string } {
  switch (provider) {
    case 'eks': return { color: 'text-badge-orange', bgColor: 'bg-orange-500/20' }
    case 'gke': return { color: 'text-badge-info', bgColor: 'bg-blue-500/20' }
    case 'aks': return { color: 'text-badge-cyan', bgColor: 'bg-cyan-500/20' }
    case 'openshift': return { color: 'text-badge-error', bgColor: 'bg-red-500/20' }
    case 'oci': return { color: 'text-badge-error', bgColor: 'bg-red-500/20' }
    case 'alibaba': return { color: 'text-badge-orange', bgColor: 'bg-orange-500/20' }
    case 'digitalocean': return { color: 'text-badge-info', bgColor: 'bg-blue-500/20' }
    case 'rancher': return { color: 'text-badge-success', bgColor: 'bg-green-500/20' }
    case 'coreweave': return { color: 'text-badge-info', bgColor: 'bg-blue-500/20' }
    case 'kind': return { color: 'text-badge-info', bgColor: 'bg-blue-500/20' }
    case 'minikube': return { color: 'text-badge-purple', bgColor: 'bg-purple-500/20' }
    case 'k3s': return { color: 'text-badge-success', bgColor: 'bg-green-500/20' }
    default: return { color: 'text-badge-info', bgColor: 'bg-blue-500/20' }
  }
}

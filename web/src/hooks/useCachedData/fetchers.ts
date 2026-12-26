/**
 * Standalone data fetchers for prefetch - plain async functions, no React
 * hooks, so prefetch callers (lib/prefetchCardData, lib/prefetchDashboard)
 * can import them without pulling the ~40 useCached* hooks this directory's
 * barrel re-exports into their chunk (issue #25883).
 *
 * Re-exported from ../useCachedData.ts for existing import paths.
 */


import { isBackendUnavailable } from '../../lib/api'
import { clusterCacheRef } from '../mcp/shared'
import { isAgentUnavailable } from '../useLocalAgent'
import { FETCH_DEFAULT_TIMEOUT_MS } from '../../lib/constants/network'
import {
  fetchBackendAPI,
  fetchFromAllClusters,
  fetchFromAllClustersViaBackend,
  getToken,
  MAX_PREFETCH_EVENTS,
  MAX_PREFETCH_PODS,
} from '../../lib/cache/fetcherUtils'
import {
  fetchPodIssuesViaAgent,
  fetchDeploymentsViaAgent,
  fetchWorkloadsFromAgent,
  fetchSecurityIssuesViaKubectl,
} from '../useCachedCoreWorkloads'
import { getDeploymentIssueReason } from './deploymentIssueReason'
import type {
  PodInfo,
  PodIssue,
  ClusterEvent,
  DeploymentIssue,
  Deployment,
  Service,
  SecurityIssue,
  NodeInfo,
} from '../useMCP'
import type { Workload } from '../useWorkloads'

/** Core data fetchers - used by prefetchCardData to warm caches at startup.
 *  Throw, don't return [], when no source is available: an empty list is cached
 *  as fresh, and the card then shows it without fetching (#23611). */
export const coreFetchers = {
  pods: async (): Promise<PodInfo[]> => {
    const pods = await fetchFromAllClusters<PodInfo>('pods', 'pods', {})
    return pods.sort((a, b) => (b.restarts || 0) - (a.restarts || 0)).slice(0, MAX_PREFETCH_PODS)
  },
  podIssues: async (): Promise<PodIssue[]> => {
    if (clusterCacheRef.clusters.length > 0 && !isAgentUnavailable()) {
      const issues = await fetchPodIssuesViaAgent()
      return issues.sort((a, b) => (b.restarts || 0) - (a.restarts || 0))
    }
    const token = getToken()
    if (token && token !== 'demo-token' && !isBackendUnavailable()) {
      // pod-issues is a backend-only endpoint (#9996)
      const issues = await fetchFromAllClustersViaBackend<PodIssue>('pod-issues', 'issues', {})
      return issues.sort((a, b) => (b.restarts || 0) - (a.restarts || 0))
    }
    throw new Error('No data source available')
  },
  events: async (): Promise<ClusterEvent[]> => {
    // Ask each cluster: without a cluster parameter kc-agent answers 200 with
    // an empty list, which would be cached as a fresh result. For the same
    // reason, an empty result is an error when some clusters did not answer.
    const events = await fetchFromAllClusters<ClusterEvent>(
      'events', 'events', { limit: MAX_PREFETCH_EVENTS }, true, undefined, { throwIfPartialFailureEmpty: true })
    const lastSeenMs = (event: ClusterEvent) => (event.lastSeen ? new Date(event.lastSeen).getTime() : 0)
    return events.sort((a, b) => lastSeenMs(b) - lastSeenMs(a)).slice(0, MAX_PREFETCH_EVENTS)
  },
  deploymentIssues: async (): Promise<DeploymentIssue[]> => {
    if (clusterCacheRef.clusters.length > 0 && !isAgentUnavailable()) {
      const deployments = await fetchDeploymentsViaAgent()
      // null means the agent was unreachable - fall through to the
      // backend-only endpoint below instead of reporting zero issues (#23107).
      if (deployments) {
        return deployments
          .filter(d => (d.readyReplicas ?? 0) < (d.replicas ?? 1))
          .map(d => ({
            name: d.name,
            namespace: d.namespace || 'default',
            cluster: d.cluster,
            replicas: d.replicas ?? 1,
            readyReplicas: d.readyReplicas ?? 0,
            reason: getDeploymentIssueReason(d.status)
          }))
      }
    }
    const token = getToken()
    if (token && token !== 'demo-token' && !isBackendUnavailable()) {
      // deployment-issues is a backend-only endpoint (#9996)
      const data = await fetchBackendAPI<{ issues: DeploymentIssue[] }>('deployment-issues', {})
      return data.issues || []
    }
    return []
  },
  deployments: async (): Promise<Deployment[]> => {
    if (clusterCacheRef.clusters.length > 0 && !isAgentUnavailable()) {
      const deployments = await fetchDeploymentsViaAgent()
      // null means the agent was unreachable - fall through to the REST
      // API below instead of caching a false empty result (#23107).
      if (deployments) return deployments
    }
    const token = getToken()
    if (token && token !== 'demo-token' && !isBackendUnavailable()) {
      return await fetchFromAllClusters<Deployment>('deployments', 'deployments', {})
    }
    // No data source available yet (auth/backend still warming up at app
    // boot). Throwing - instead of returning [] - keeps this prefetch a
    // "failure" so the cache's lastRefresh timestamp is NOT stamped. The
    // 'deployments' category has a 60s freshness window (REFRESH_RATES),
    // so returning [] here would poison the shared `deployments:all:all`
    // cache entry with a false-fresh empty result: the /deployments page
    // (which reads the exact same cache key) would then skip its own
    // refetch for up to 60s and render 0/0 against a live cluster with
    // real deployments (#23611, recurrence of #23526/#23530).
    throw new Error('No data source available')
  },
  services: async (): Promise<Service[]> => {
    // Per cluster, for the same reasons as events above.
    return fetchFromAllClusters<Service>(
      'services', 'services', {}, true, undefined, { throwIfPartialFailureEmpty: true })
  },
  securityIssues: async (): Promise<SecurityIssue[]> => {
    if (clusterCacheRef.clusters.length > 0 && !isAgentUnavailable()) {
      try {
        const issues = await fetchSecurityIssuesViaKubectl()
        if (issues.length > 0) return issues
      } catch { /* fall through */ }
    }
    const token = getToken()
    if (token && token !== 'demo-token' && !isBackendUnavailable()) {
      // security-issues is a backend-only endpoint (#9996)
      const data = await fetchBackendAPI<{ issues: SecurityIssue[] }>('security-issues', {})
      return data?.issues || []
    }
    // An empty kubectl scan is not proof of zero issues: it also skips clusters
    // whose command failed.
    throw new Error('No data source available')
  },
  nodes: async (): Promise<NodeInfo[]> => {
    return fetchFromAllClusters<NodeInfo>('nodes', 'nodes', {})
  },
  warningEvents: async (): Promise<ClusterEvent[]> => {
    // events/warnings is a backend-only endpoint (#9996)
    return fetchFromAllClustersViaBackend<ClusterEvent>('events/warnings', 'events', { limit: 50 })
  },
  workloads: async (): Promise<Workload[]> => {
    const agentData = await fetchWorkloadsFromAgent()
    if (agentData) return agentData
    const token = getToken()
    if (token && token !== 'demo-token' && !isBackendUnavailable()) {
      const res = await fetch('/api/workloads', {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        signal: AbortSignal.timeout(FETCH_DEFAULT_TIMEOUT_MS)
      })
      if (res.ok) {
        const data = await res.json().catch(() => null)
        if (!data) return []
        const items = (data.items || data) as Array<Record<string, unknown>>
        return items.map(d => ({
          name: String(d.name || ''),
          namespace: String(d.namespace || 'default'),
          type: (String(d.type || 'Deployment')) as Workload['type'],
          cluster: String(d.cluster || ''),
          targetClusters: (d.targetClusters as string[]) || (d.cluster ? [String(d.cluster)] : []),
          replicas: Number(d.replicas ?? 1),
          readyReplicas: Number(d.readyReplicas || 0),
          status: (String(d.status || 'Running')) as Workload['status'],
          image: String(d.image || ''),
          labels: (d.labels as Record<string, string>) || {},
          createdAt: String(d.createdAt || new Date().toISOString())
        }))
      }
    }
    throw new Error('No data source available')
  }
}

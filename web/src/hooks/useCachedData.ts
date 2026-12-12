/**
 * Unified Data Hooks using the new caching layer
 *
 * These hooks provide a cleaner interface to fetch Kubernetes data with:
 * - Automatic caching with configurable refresh rates
 * - Stale-while-revalidate pattern
 * - Failure tracking
 * - localStorage persistence
 *
 * Migration guide:
 * - Replace `usePods()` with `useCachedPods()`
 * - Replace `useEvents()` with `useCachedEvents()`
 * - etc.
 *
 * The hooks maintain the same return interface for easy migration.
 *
 * ---------------------------------------------------------------------------
 * Module layout (extracted for maintainability — issue #8624):
 *
 *   lib/cache/fetcherUtils.ts   — internal API fetch helpers (fetchAPI, SSE, etc.)
 *   hooks/useCachedData/
 *     agentFetchers.ts          — kc-agent HTTP fetchers
 *     demoData.ts               — synthetic demo data generators
 *   hooks/useCachedCoreWorkloads.ts  — pods, events, deployments, security, workloads
 *   hooks/useCachedNodes.ts          — node hooks + CoreDNS
 *   hooks/useCachedGPU.ts            — GPU nodes, GPU health, hardware health, warning events
 *   hooks/useCachedK8sResources.ts   — PVCs, namespaces, jobs, HPAs, configmaps, …
 *   hooks/useCachedGitOps.ts         — Helm, operators, GitOps drift, buildpacks, RBAC
 *   hooks/useCachedProw.ts           — Prow CI (pre-existing)
 *   hooks/useCachedLLMd.ts           — LLM-d (pre-existing)
 *   hooks/useCachedISO27001.ts       — ISO 27001 audit (pre-existing)
 * ---------------------------------------------------------------------------
 */

// ============================================================================
// Public API surface — re-export everything from focused modules
// ============================================================================

// Core abort helper (stays here — it's a global singleton operation)
export { abortAllFetches } from '../lib/cache/fetcherUtils'

// Core workload hooks
export {
  useCachedPods,
  useCachedAllPods,
  useCachedEvents,
  useCachedPodIssues,
  useCachedDeploymentIssues,
  useCachedDeployments,
  useCachedServices,
  useCachedSecurityIssues,
  useCachedWorkloads,
} from './useCachedCoreWorkloads'

// Node hooks
export {
  useCachedNodes,
  useCachedAllNodes,
  useCachedCoreDNSStatus,
} from './useCachedNodes'

// Node types (re-exported so existing imports still work)
export type {
  CoreDNSPodInfo,
  CoreDNSClusterStatus,
} from './useCachedNodes'

// GPU hooks
export {
  useCachedGPUNodes,
  useCachedGPUNodeHealth,
  useGPUHealthCronJob,
  useCachedHardwareHealth,
  useCachedWarningEvents,
} from './useCachedGPU'

// Hardware health types (re-exported so existing imports still work)
export type {
  DeviceAlert,
  DeviceCounts,
  NodeDeviceInventory,
  HardwareHealthData,
} from './useCachedGPU'

// K8s resource hooks
export {
  useCachedPVCs,
  useCachedNamespaces,
  useCachedJobs,
  useCachedHPAs,
  useCachedConfigMaps,
  useCachedSecrets,
  useCachedServiceAccounts,
  useCachedReplicaSets,
  useCachedStatefulSets,
  useCachedDaemonSets,
  useCachedCronJobs,
  useCachedIngresses,
  useCachedNetworkPolicies,
} from './useCachedK8sResources'

// GitOps & RBAC hooks
export {
  useCachedHelmReleases,
  useCachedHelmHistory,
  useCachedHelmValues,
  useCachedOperators,
  useCachedOperatorSubscriptions,
  useCachedOperatorFramework,
  useCachedGitOpsDrifts,
  useCachedBuildpackImages,
  useCachedK8sRoles,
  useCachedK8sRoleBindings,
  useCachedK8sServiceAccounts,
} from './useCachedGitOps'

// ============================================================================
// Prow CI Hooks — moved to useCachedProw.ts
// ============================================================================

export * from './useCachedProw'

// ============================================================================
// LLM-d Hooks — moved to useCachedLLMd.ts
// ============================================================================

export * from './useCachedLLMd'

// ============================================================================
// Quantum hooks — useCachedQuantum.ts
// ============================================================================
// Named re-export (avoids `__testables` export-name collision with TiKV).

export {
  DEMO_QUANTUM_STATUS,
  QUANTUM_CIRCUIT_DEFAULT_POLL_MS,
  QUANTUM_QUBIT_GRID_DEFAULT_POLL_MS,
  QUANTUM_STATUS_DEFAULT_POLL_MS,
  useQuantumAuthStatus,
  useQuantumCircuitAscii,
  useQuantumQubitGridData,
  useQuantumSystemStatus,
  type QuantumAuthStatus,
  type QuantumCircuitAsciiData,
  type QuantumCircuitInfo,
  type QuantumControlSystem,
  type QuantumQubitGridData,
  type QuantumQubitSimpleData,
  type QuantumSystemStatus,
  type QuantumVersionInfo,
} from './useCachedQuantum'

// ============================================================================
// ISO 27001 Security Audit — re-exported from useCachedISO27001.ts
// ============================================================================

export * from './useCachedISO27001'

// ============================================================================
// Cilium Monitoring — useCachedCiliumStatus.ts
// ============================================================================

export * from './useCachedCiliumStatus'

// ============================================================================
// Jaeger Tracing — useCachedJaegerStatus.ts
// ============================================================================

export * from './useCachedJaegerStatus'

// ============================================================================
// Kubeflow ML Pipelines — useCachedKubeflowStatus.ts
// ============================================================================

export * from './useCachedKubeflowStatus'

// ============================================================================
// Metal3 Bare Metal — useCachedMetal3Status.ts
// ============================================================================

export * from './useCachedMetal3Status'

// ============================================================================
// Notary Image Signing — useCachedNotaryStatus.ts
// ============================================================================

export * from './useCachedNotaryStatus'

// ============================================================================
// Rook Cloud-Native Storage (Ceph) — useCachedRook.ts
// ============================================================================
// Named re-export (avoids `__testables` export-name collision with TiKV).

export { useCachedRook } from './useCachedRook'

// ============================================================================
// SPIFFE Workload Identity — useCachedSpiffe.ts (CNCF graduated)
// ============================================================================
// Named re-export (avoids `__testables` export-name collision with TiKV).

export { useCachedSpiffe } from './useCachedSpiffe'

// ============================================================================
// CNI (Container Network Interface) — useCachedCni.ts
// ============================================================================
// Named re-export (avoids `__testables` export-name collision).

export { useCachedCni } from './useCachedCni'

// ============================================================================
// OpenFeature Feature Flags — useCachedOpenfeature.ts (CNCF incubating)
// ============================================================================
// Named re-export (avoids `__testables` export-name collision with TiKV).

export { useCachedOpenfeature } from './useCachedOpenfeature'
// SPIRE (SPIFFE Runtime Environment) — useCachedSpire.ts
// =====================================================================// Named re-export (avoids `__testables` export-name collision with other hooks).

export { useCachedSpire } from './useCachedSpire'

// ============================================================================
// Longhorn Distributed Block Storage — useCachedLonghorn.ts (CNCF Incubating)
// ============================================================================
// Named re-export (avoids `__testables` export-name collision with TiKV).

export { useCachedLonghorn } from './useCachedLonghorn'
// Volcano Batch/HPC Scheduler — useCachedVolcano.ts (CNCF Incubating)
// ============================================================================
// Named re-export (avoids `__testables` export-name collision with TiKV).

export { useCachedVolcano } from './useCachedVolcano'

// ============================================================================
// Strimzi Kafka Operator — useCachedStrimzi.ts (CNCF incubating)
// ============================================================================
// Named re-export (avoids `__testables` export-name collision with TiKV).

export { useCachedStrimzi } from './useCachedStrimzi'
// OpenFGA Fine-Grained Authorization — useCachedOpenfga.ts (CNCF Sandbox)
// ============================================================================
// Named re-export (avoids `__testables` export-name collision with TiKV).

export { useCachedOpenfga } from './useCachedOpenfga'

// ============================================================================
// Flatcar Container Linux — useCachedFlatcar.ts (CNCF incubating)
// ============================================================================
// Named re-export (avoids `__testables` export-name collision with others).

export { useCachedFlatcar } from './useCachedFlatcar'
export { useCachedQuality } from './useCachedQuality'

// ============================================================================
// TiKV Distributed Key-Value Store — useCachedTikv.ts
// ============================================================================

export * from './useCachedTikv'

// ============================================================================
// Dapr Distributed Application Runtime — useCachedDapr.ts
// ============================================================================

export { useCachedDapr } from './useCachedDapr'

// ============================================================================
// OpenTelemetry Collector — useCachedOtel.ts
// ============================================================================

export { useCachedOtel } from './useCachedOtel'

// ============================================================================
// TUF (The Update Framework) — useCachedTuf.ts
// ============================================================================

export { useCachedTuf } from './useCachedTuf'

// ============================================================================
// Cortex (CNCF incubating — horizontally scalable Prometheus) — useCachedCortex.ts
// ============================================================================

export { useCachedCortex } from './useCachedCortex'

// ============================================================================
// KServe Model Serving — useCachedKserve.ts (CNCF incubating)
// ============================================================================
// Named re-export (avoids `__testables` export-name collision with other hooks).
// Source: kubestellar/console-marketplace#38

export { useCachedKserve } from './useCachedKserve'

// ============================================================================
// Dragonfly P2P Image/File Distribution — useCachedDragonfly.ts
// ============================================================================

// Named re-export to avoid `__testables` collision with useCachedTikv.
export { useCachedDragonfly } from './useCachedDragonfly'

// ============================================================================
// Backstage developer portal (CNCF incubating) — useCachedBackstage.ts
// ============================================================================

export { useCachedBackstage } from './useCachedBackstage'

// ============================================================================
// Cloud Custodian (CNCF incubating rules engine) — useCachedCloudCustodian.ts
// ============================================================================

export { useCachedCloudCustodian } from './useCachedCloudCustodian'

// wasmCloud WebAssembly Lattice — useCachedWasmcloud.ts (CNCF incubating)
// ============================================================================
// Named re-export (avoids `__testables` export-name collision with TiKV).

export { useCachedWasmcloud } from './useCachedWasmcloud'

// ============================================================================
// KubeVela OAM Application Delivery — useCachedKubevela.ts (CNCF Incubating)
// ============================================================================
// Named re-export (avoids `__testables` export-name collision with TiKV).

export { useCachedKubevela } from './useCachedKubevela'

// ============================================================================
// Standalone fetchers for prefetch (no React hooks, plain async)
// ============================================================================

import { isBackendUnavailable } from '../lib/api'
import { clusterCacheRef } from './mcp/shared'
import { isAgentUnavailable } from './useLocalAgent'
import { FETCH_DEFAULT_TIMEOUT_MS } from '../lib/constants/network'
import {
  fetchBackendAPI,
  fetchFromAllClusters,
  fetchFromAllClustersViaBackend,
  getToken,
  getClusterFetcher,
  MAX_PREFETCH_PODS,
} from '../lib/cache/fetcherUtils'
import {
  fetchPodIssuesViaAgent,
  fetchDeploymentsViaAgent,
  fetchWorkloadsFromAgent,
  fetchSecurityIssuesViaKubectl,
} from './useCachedCoreWorkloads'
import { fetchProwJobs } from './useCachedProw'
import { fetchLLMdServers, fetchLLMdModels } from './useCachedLLMd'
import type {
  PodInfo,
  PodIssue,
  ClusterEvent,
  DeploymentIssue,
  Deployment,
  Service,
  SecurityIssue,
  NodeInfo,
} from './useMCP'
import type { Workload } from './useWorkloads'

/** Core data fetchers — used by prefetchCardData to warm caches at startup */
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
    return []
  },
  events: async (): Promise<ClusterEvent[]> => {
    const data = await getClusterFetcher()<{ events: ClusterEvent[] }>('events', { limit: 20 })
    return data.events || []
  },
  deploymentIssues: async (): Promise<DeploymentIssue[]> => {
    if (clusterCacheRef.clusters.length > 0 && !isAgentUnavailable()) {
      const deployments = await fetchDeploymentsViaAgent()
      // null means the agent was unreachable — fall through to the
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
            reason: d.status === 'failed' ? 'DeploymentFailed' : 'ReplicaFailure'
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
      // null means the agent was unreachable — fall through to the REST
      // API below instead of caching a false empty result (#23107).
      if (deployments) return deployments
    }
    const token = getToken()
    if (token && token !== 'demo-token' && !isBackendUnavailable()) {
      return await fetchFromAllClusters<Deployment>('deployments', 'deployments', {})
    }
    // No data source available yet (auth/backend still warming up at app
    // boot). Throwing — instead of returning [] — keeps this prefetch a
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
    const data = await getClusterFetcher()<{ services: Service[] }>('services', {})
    return data.services || []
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
      try {
        const data = await fetchBackendAPI<{ issues: SecurityIssue[] }>('security-issues', {})
        if (data?.issues && data.issues.length > 0) return data.issues
      } catch { /* fall through */ }
    }
    return []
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
          replicas: Number(d.replicas || 1),
          readyReplicas: Number(d.readyReplicas || 0),
          status: (String(d.status || 'Running')) as Workload['status'],
          image: String(d.image || ''),
          labels: (d.labels as Record<string, string>) || {},
          createdAt: String(d.createdAt || new Date().toISOString())
        }))
      }
    }
    return []
  }
}

/** Specialty data fetchers — lower priority, prefetched after core data */
export const specialtyFetchers = {
  prowJobs: () => fetchProwJobs('prow', 'prow'),
  llmdServers: () => fetchLLMdServers(['vllm-d', 'platform-eval']),
  llmdModels: () => fetchLLMdModels(['vllm-d', 'platform-eval'])
}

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
 *     fetchers.ts               - standalone prefetch fetchers (no hooks)
 *     specialtyFetchers.ts      - Prow/LLMd prefetch fetchers (lazy callers only)
 *     corePodHooks.ts / coreIssueHooks.ts / coreResourceHooks.ts - hook implementations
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
// Argo Events — useCachedArgoEventsStatus.ts
// ============================================================================

export * from './useCachedArgoEventsStatus'

// ============================================================================
// Argo Rollouts — useCachedArgoRolloutsStatus.ts
// ============================================================================

export * from './useCachedArgoRolloutsStatus'

// ============================================================================
// KubeEdge Edge Computing — useCachedKubeEdgeStatus.ts
// ============================================================================

export * from './useCachedKubeEdgeStatus'

// ============================================================================
// Velero Backup & DR — useCachedVeleroBackupStatus.ts
// ============================================================================

export * from './useCachedVeleroBackupStatus'

// ============================================================================
// Karpenter Node Autoscaling — useCachedKarpenterStatus.ts
// ============================================================================

export * from './useCachedKarpenterStatus'

// ============================================================================
// VictoriaMetrics — useCachedVictoriaMetricsStatus.ts
// ============================================================================

export * from './useCachedVictoriaMetricsStatus'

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
// Extracted to ./fetchers so eager prefetch callers can import them without
// the ~40 useCached* hook re-exports this barrel carries (issue #25883).
export { coreFetchers } from './useCachedData/fetchers'
export { specialtyFetchers } from './useCachedData/specialtyFetchers'

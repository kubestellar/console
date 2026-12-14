# GPUNamespaceAllocations

## Purpose
Shows how GPU capacity is split across Kubernetes namespaces, so operators can see which teams or projects consume GPUs and how many pods each namespace runs on GPU capacity. Each row is one namespace, with its GPU count, pod count, the clusters it appears in, and a bar showing its share of all requested GPUs. Title "GPU Namespace Allocations" (`cardTitles.ts`); one-line description in `cardDescriptions.ts` (`gpu_namespace_allocations` row).

Registration: card type `gpu_namespace_allocations` in `web/src/components/cards/cardRegistry.core.ts` and `cardRegistry.cluster.ts` (default width 6), listed in `card-registry-manifest.json`. Placed by the GPU Reservations dashboard (`web/src/config/dashboards/gpu.ts`) as `gpu-namespace-alloc-1` (6 × 3).

## Data Sources
- **Primary Hooks**:
  - `useCachedGPUNodes`: GPU-capable nodes, used to build `cluster:node` keys (cluster names normalized with `normalizeClusterName` from `web/src/lib/gpu.ts`).
  - `useCachedAllPods`: pods across clusters, which the card filters down to GPU pods and groups by namespace.
- **Support Hooks**:
  - `useCardData`: search, sorting and pagination over the per-namespace rows (`storageKey: 'gpu-namespace-allocations'`).
  - `useCardLoadingState`: reports loading, refreshing, demo fallback (`isDemoData` is true if either hook fell back to demo data) and failure (`isFailed`, the larger of the two `consecutiveFailures`) to `CardWrapper`.
  - `useDrillDownActions`: `drillToGPUNamespace` opens the `gpu-namespace` drill-down view for a row.
- **Provider Priority**: Cached data → live refresh → demo fallback (`isDemoFallback` from either hook).

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config` | `Record<string, unknown>` | `undefined` | Accepted for the shared card interface; the card does not read it. |

## UI States
- **Loading**: a header skeleton plus four row skeletons while either hook is loading with no data yet.
- **Empty**: "No GPU Workloads" / "No namespaces with GPU allocations detected" (`gpuNamespaceAllocations.noGPUWorkloads`, `noNamespacesWithGPU` in `web/src/locales/en/cards.json`) when no pod qualifies as a GPU pod.
- **Header**: a purple `StatusBadge` with the total ("{{gpus}} GPUs across {{count}} ns") and a `RefreshIndicator` that shows the *older* of the two hooks' `lastRefresh` times, so the freshness label reflects the staler half of the data (stale after 5 minutes).
- **Rows**: namespace name, up to two `ClusterBadge`s (then "+N"), pod count, GPU count, and a proportion bar (`gpuRequested / totalGPUs`) when the total is above zero.
- **Error**: runtime errors are contained by `DynamicCardErrorBoundary` (`cardId="GPUNamespaceAllocations"`); fetch failures are reported through `useCardLoadingState`.

## Logic & Patterns
- **GPU pod detection**: a pod counts if it has a `cluster` and either requests GPUs (`hasGPUResourceRequest`, any container with `gpuRequested > 0`) or runs on a GPU node (its `cluster:node` key is in the GPU node set). Unlike `GPUWorkloads`, there is no label-based detection.
- **Aggregation**: pods are grouped by `namespace` (missing namespaces become `default`). For each group the card sums `gpuRequested` over all containers, counts pods, and collects the distinct clusters.
- **Search**: matches the namespace name only.
- **Sorting**: `gpuCount` (default, descending), `namespace` (string), or `podCount` (`NAMESPACE_SORT_COMPARATORS`); page size starts at 5 (`defaultLimit: 5`).
- **Drill-down**: clicking a row, or pressing Enter / Space on it (rows are `role="button"` with `tabIndex={0}` and an `aria-label` from `gpuNamespaceAllocations.viewNamespaceAria`), calls `drillToGPUNamespace(namespace, { gpuRequested, podCount, clusters })`.
- **AI Integration**: none; the card has no `CardAIActions`.

## Notes (Optional)
- **Namespaces are merged across clusters**: grouping uses the namespace name alone, so `ml-training` in two clusters is one row whose counts add both clusters together; the cluster badges show where it appears.
- **Pod counts include non-GPU pods on GPU nodes**: a pod scheduled on a GPU node qualifies even if it requests no GPUs (for example a DaemonSet pod). It adds to the pod count but not to the GPU count.
- **The cluster filter does not filter rows today**: the card renders `CardClusterFilter` and its "selected / available" counter, but it passes no `clusterField` to `useCardData`. `useCardFilters` (`web/src/lib/cards/cardFilters.ts`) applies both the global and the local cluster filter only when `clusterField` is set, so selecting clusters leaves the list unchanged. The rows carry a `clusters` array rather than a single `cluster`, so a fix would need to filter pods by cluster before grouping.
- **Singular header string**: `gpusAcrossNamespaces_one` reads "{{gpus}} GPUs across {{count}} n", so a single namespace renders as "… across 1 n".
- **Tests to read for behavior**: `web/src/components/cards/__tests__/GPUNamespaceAllocations.test.tsx` (render, loading-state reporting, demo and failure modes); `drillToGPUNamespace` is covered in `web/src/hooks/useDrillDown.actions.test.tsx`.

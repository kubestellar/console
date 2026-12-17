# ResourceUsage

## Purpose
Summarizes CPU, memory, and accelerator use across the selected clusters so operators can see how much capacity is in use. The English card title is "Resource Allocation" (`titles.resource_usage` in `web/src/locales/en/cards.json`), with the description "CPU and memory allocation breakdown across clusters." CPU and memory prefer measured usage when available, with requests as a fallback.

## Data Sources
- **Cluster data**: `useClusters()` from `web/src/hooks/useMCP` supplies cluster capacity, requested resources, measured usage, and refresh/failure information. The `ClusterInfo` interface in `web/src/hooks/mcp/types.ts` defines `cpuCores`, `memoryGB`, `cpuRequestsCores`, `memoryRequestsGB`, `cpuUsageCores`, `memoryUsageGB`, and `metricsAvailable`.
- **Accelerator inventory**: `useCachedGPUNodes()` (`web/src/hooks/useCachedGPU.ts`), called without a cluster, uses cache key `gpuNodes:all` and refresh category `gpu`. It provides a progressive SSE fetcher and a per-cluster fetcher with deduplication. An empty result caused by partial cluster failures preserves the cached inventory (#8080, #8081).
- **Support hooks**: `useChartFilters` supplies the available and filtered clusters and local filter controls. `useCardLoadingState` reports loading, refresh, demo, and cluster failure state to the card framework. `useDemoMode` identifies explicit demo mode.

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The memoized component takes no props and is wrapped in `DynamicCardErrorBoundary` (#6216). |

Registration: `resource_usage`, `cpu_usage`, and `memory_usage` all map to `ResourceUsage` in `web/src/components/cards/cardRegistry.core.ts`. The default width for `resource_usage` is 4. The local cluster filter uses storage key `resource-usage`.

Default dashboard placements under `web/src/config/dashboards/`:

| Dashboard file | Card ID | Size (width × height) | Position (x, y) |
| :--- | :--- | :--- | :--- |
| `nodes.ts` | `resource-usage-1` | 6 × 3 | Automatic |
| `compute.ts` | `compute-2` | 4 × 3 | 4, 0 |
| `main.ts` | `default-2` | 4 × 3 | 4, 3 |
| `cluster-admin.ts` | `ca-usage-1` | 4 × 3 | 0, 7 |
| `pods.ts` | `resource-usage-1` | 6 × 3 | Automatic |

## UI States
- **Loading**: a custom skeleton for the controls, two gauges, and footer when cluster data is loading and no clusters are available.
- **Empty**: "No clusters connected" / "Connect a cluster to get started", using `clusterHealth.noClustersConfigured` and `clusterHealth.addClustersPrompt`.
- **Error and demo**: the component passes cluster failure and consecutive failure counts to `useCardLoadingState` and reports demo state when explicit demo mode or GPU demo fallback is active. Runtime rendering errors are caught by `DynamicCardErrorBoundary`.
- **Populated**: CPU and memory gauges with capacity totals in the footer. Accelerator gauges and their allocated/total footer entries appear only for types with positive capacity.
- **Refresh**: `RefreshIndicator` reports refreshing when either source refreshes (#6217). It uses the older of the two available refresh timestamps, or the only available timestamp, and marks data stale after five minutes. The timestamp is hidden in demo mode or GPU demo fallback.

## Logic & Patterns
- **Cluster filtering**: `CardClusterFilter` and `useChartFilters({ storageKey: 'resource-usage' })` determine the clusters included in the totals. The controls show the cluster count when no local filter is selected, or selected/available counts otherwise. Accelerator nodes are included only if their cluster name, before the first slash, matches a displayed cluster.
- **Measured usage and requests (#6105)**: capacity is the sum of CPU cores and memory GB across the displayed clusters. Each cluster contributes its numeric measured CPU or memory usage when `metricsAvailable` is true. Otherwise, the corresponding resource request is used. The calculation can therefore combine actual usage from one cluster with requested resources from another. CPU used, memory used, and memory capacity are rounded before calculating percentages.
- **Gauge percentages**: round used divided by capacity times 100, or show 0 if capacity is zero. The shared gauge caps the displayed percentage at 100%. CPU warning/critical thresholds are 70/90%, memory 75/90%, and accelerators 80/95%.
- **Accelerators**: GPU (purple), TPU (green), AIU (cyan), and XPU (orange) each sum `gpuCount` for capacity and `gpuAllocated` for allocation. Nodes without an accelerator type count as GPUs. Each active type adds one column to the two-column footer. An accelerator percentage above 100 displays the localized allocated/total overcommit message below its gauge.
- **Drill-down**: clicking the gauge area, or pressing Enter or Space while it is focused, calls `useDrillDownActions().drillToResources()` without cluster arguments to open the Resources view. The area has an accessible name from `resourceUsage.viewDetailsAria`.

## Notes (Optional)
- **Interpreting usage**: the title says allocation, but CPU and memory use actual metrics when available. Accelerator counts describe allocation, and the CPU/memory footer displays capacity. There is no separate CPU or memory overcommit text.
- **Rendering path**: `web/src/components/cards/ResourceUsage.tsx` imports the ECharts-free `Gauge` directly from `web/src/components/charts/Gauge` to avoid loading the larger chart bundle.
- **Declarative configuration differs**: `web/src/config/cards/resource-usage.ts` describes a sortable table using `useCachedResourceUsage`, cluster/node name search, CPU and memory percent columns, and `drillToNode`. The registered component instead renders gauges using the two hooks described above and opens the Resources view. The table's search, sorting, and pagination are not presented by this component.
- **Translations**: `resourceUsage.*` contains the capacity labels, overcommit message, and drill-down accessible name. The empty state uses `clusterHealth.*`, even though equivalent `resourceUsage.noClusters` and `resourceUsage.noClustersHint` keys exist. Cluster counts use `common:common.nClusters`; accelerator abbreviations are literal labels.
- **Tests**: `web/src/components/cards/__tests__/ResourceUsage.test.tsx` covers loading and empty states, percentage math, actual usage and request fallback, capacity totals, accelerator types, cluster matching (including slash-prefixed names), drill-down clicks, counts, and card state reporting. `web/src/config/cards/__tests__/resource-usage.test.ts` covers the declarative config; `web/e2e/ResourceUsage.spec.ts` covers dashboard rendering, refresh, error handling, responsiveness, and keyboard navigation.

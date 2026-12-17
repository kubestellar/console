# ResourceCapacity

## Purpose
Shows how much of the fleet's capacity is requested, per resource type, across the selected clusters: one row per resource (CPU, memory, GPUs) with a requested/capacity bar, plus a footer of cluster, node, pod, and GPU totals. It is the Nodes suite's requests-vs-capacity view: the numerator is always what workloads have *requested* (allocated), not what they are measured to use - unlike the Resource Usage card next to it on the dashboard, which prefers actual metrics (#6105). English card title "Resource Capacity" (`titles.resource_capacity` in `web/src/locales/en/cards.json`), description "Cluster resource capacity vs. current allocation."

## Data Sources
- **Cluster totals**: `useClusters()` from `web/src/hooks/useMCP` (defined in `web/src/hooks/mcp/clusters.ts`). Supplies `deduplicatedClusters` plus loading/refresh/failure state; the summed fields come from `ClusterInfo` (`web/src/hooks/mcp/types.ts`): `nodeCount`, `podCount`, `cpuCores`/`cpuRequestsCores`, `memoryGB`/`memoryRequestsGB`, `storageGB`, `pvcCount`.
- **GPU totals**: `useCachedGPUNodes()` (re-exported through `web/src/hooks/useCachedData.ts`, implemented in `web/src/hooks/useCachedGPU.ts`), called without a cluster: cache key `gpuNodes:all`, refresh category `gpu`. Supplies `nodes` (the `GPUNode` list: `gpuCount`, `gpuAllocated`, `gpuMemoryMB`), `isRefreshing`, and `isDemoFallback`. `gpuMemoryMB` is summed but not displayed by any row.
- **Support hooks**: `useChartFilters({ storageKey: 'resource-capacity' })` for the local cluster filter; `useGlobalFilters` for the global cluster selection; `useCardDemoState({ requires: 'agent' })` and `useCardLoadingState` from `CardDataContext` for skeleton/empty/demo/failed states; `useDrillDownActions` for the footer drill-down.
- **Provider priority**: explicit demo mode (or agent unavailable with no cluster mode) makes `shouldUseDemoData` true; a GPU fetch that fell back to demo data reports `isDemoFallback`. Otherwise `useClusters` reads the backend cluster cache and `useCachedGPUNodes` its cache. The card does **not** use metrics-server usage fields (`cpuUsageCores`, `memoryUsageGB` are ignored).

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config` | `Record<string, unknown>` | `undefined` | Accepted but unused (named `_config`). The declarative config file is not read by the component. |

Registration: card type `resource_capacity` → `ResourceCapacity` in `web/src/components/cards/cardRegistry.core.ts` (lazy entry via `safeLazy` line 63, registry map line 165, preload map line 275, default width 8 in the width table line 330). The component is a named export, *not* React.memo-wrapped, and is not in the `liveDataCards` or `demoDataCards` sets.

Default dashboard placements under `web/src/config/dashboards/`:

| Dashboard file | Card ID | Size (width × height) | Notes |
| :--- | :--- | :--- | :--- |
| `nodes.ts` | `resource-capacity-1` | 6 × 3 | Third card on the Nodes dashboard. |
| `cost.ts` | `resource-capacity-1` | 6 × 3 | |
| `risk-appetite.ts` | `ra-resource-capacity` | 4 × 3 | Explicit `title` override "Resource Capacity". |

## UI States
- **Loading**: a custom skeleton (header bar plus three rounded rows) while cluster data is loading and no clusters are available yet.
- **Empty**: `CardEmptyState` with "No clusters connected" / prompt (`clusterHealth.noClustersConfigured` / `clusterHealth.addClustersPrompt` - the `clusterHealth.*` borrow, same as the sibling cards).
- **Clusters but no capacity data**: "Loading capacity data..." / "Fetching resource metrics from clusters" (`messages.loadingCapacity` / `messages.fetchingMetrics`).
- **No clusters at all mid-session**: "Waiting for cluster metrics..." / "Connect to clusters to see capacity" (`messages.waitingForMetrics` / `messages.connectClusters`).
- **Populated**: one row per resource with a colored bar (`bg-blue-500` CPU, `bg-purple-500` memory, `bg-yellow-500` GPUs), requested/capacity values, and a right-aligned percent that turns red over 80%.
- **Refresh**: the header `RefreshIndicator` reflects only the cluster source's refresh (`isRefreshing` from `useClusters`), with a five-minute stale threshold, `lastRefresh` timestamp, and label shown. The combined cluster-or-GPU refresh state (`isRefreshing || gpuRefreshing`) is reported to `CardWrapper` via `useCardLoadingState` and drives the wrapper-level refresh indicator instead.
- **Error**: cluster failures and consecutive-failure counts are passed to `useCardLoadingState`, which decides the skeleton/empty states; there is no inline error toast.

## Logic & Patterns
- **Totals**: one `useMemo` reduces the filtered clusters and GPU nodes into `nodes/pods/cpuCores/cpuRequestsCores/memoryGB/memoryRequestsGB/storageGB/pvcCount/totalGPUs/allocatedGPUs/gpuMemoryGB`. `storageGB`, `pvcCount`, and `gpuMemoryGB` are summed but never rendered.
- **Row construction**: a `resourceItems` `useMemo` adds a CPU row only when `totals.cpuCores > 0`, a memory row only when `totals.memoryGB > 0`, and a GPU row only when `totals.totalGPUs > 0` - "a cluster always has at least 1 CPU core, so 0 means data is missing". Memory has a `formatGB` helper that switches to TB at 1024 GB; CPU and GPU format as `value unit`.
- **Percent**: `Math.round((requested / capacity) * 100)`, bar width clamped by `Math.min(percentage, 100)`, percent text red over 80.
- **Cluster filtering (three layers)**: global selection (`useGlobalFilters`), then the card's local `ClusterFilterDropdown`, then the GPU-node list is filtered to the same cluster set - the bar totals follow the intersection.
- **Sorting**: `CardControls` offers Name / Requested / Usage % in both directions; the default is name ascending.
- **Pagination and limits**: `usePagination(resourceItems, effectivePerPage)`; the `CardControls` limit selector offers 5/10/20/50/100 and an `unlimited` "All" option (mapped to 100 per page). The footer `Pagination` is hidden when `limit === 'unlimited'`.
- **Footer**: a `role="button"` grid (`aria-label` = `cards:resourceCapacity.viewTotalsAria`, "View cluster, node, pod, and GPU capacity totals") showing clusters (`clusters.length`), nodes, pods, and - only when `totalGPUs > 0` - a fourth GPUs cell (grid adapts `grid-cols-4` vs `grid-cols-3` at the `@md` breakpoint). Click, Enter, or Space calls `useDrillDownActions().drillToResources()`.
- **i18n**: title and description from `cards.json` `titles.resource_capacity` / `descriptions.resource_capacity`; the footer aria-label from `resourceCapacity.viewTotalsAria`; node/pod labels from `common:common.nodes` / `common:common.pods`. The "Clusters" and "GPUs" footer labels are **hardcoded English strings**, not i18n keys. The sort option labels ("Name", "Requested", "Usage %") are also hardcoded.

## Notes (Optional)
- **Declarative config divergence**: `web/src/config/cards/resource-capacity.ts` declares a **bar chart** (`chartType: 'bar'`, `dataKey: 'clusters'`, `xAxis` cluster, `yAxis` cpu/memory/storage, colors from `chartColors`, `defaultWidth: 8`, `isDemoData: false`) fed by `dataSource.hook: 'useResourceCapacity'` - but **no real-data `useResourceCapacity` hook exists** (the hook registry `web/src/lib/unified/registerHooks/hookTables.ts` has no such entry). A demo-data-only hook of that name *is* registered via `DEMO_HOOK_TABLE` (`web/src/lib/unified/registerHooks/demoData.ts`), so the config-driven `UnifiedCard` path (where `resource_capacity` sits in `UNIFIED_READY_CARDS`) would resolve and render demo data, not real clusters. Production dashboards don't take that path, though: `DashboardComponents.tsx` renders `CARD_COMPONENTS` directly, and the rendered component ignores this config entirely (its `config` prop is destructured as `_config` and unused), reading `useClusters` + `useCachedGPUNodes` and drawing its own bars. Document what ships: the config file is dead weight for production dashboards.
- **Requests, not usage**: the bars show requested/allocated amounts. For measured usage per cluster, read the Resource Usage card (#6105) - that card prefers `metricsAvailable` actuals and falls back to requests; this one never reads the usage fields.
- **Tests**: `web/src/components/cards/__tests__/ResourceCapacity.test.tsx` (10 tests: render, `useCardLoadingState` integration, skeleton, empty data, demo mode, non-demo mode, GPU fetch failure, background refresh with cached data, cluster data available, GPU demo-fallback reporting). Config-side: `web/src/config/cards/__tests__/resource-capacity.test.ts`, a one-file `registerCardConfigTest` suite. There is **no e2e spec** (`web/e2e/ResourceCapacity.spec.ts` does not exist).

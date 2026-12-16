# TopPods

## Purpose
Displays the top resource-consuming pods across connected Kubernetes clusters, ranked by restarts, CPU, memory, GPU, or name. The card provides a quick view of the most active or resource-intensive workloads, with per-pod resource metrics (actual usage when metrics are available, otherwise requests), cluster/namespace context, and AI-driven diagnostics for pods with restarts or non-terminal statuses. It serves the Pods, Nodes, and Compute dashboards as a shared "top pods" surface.

Registration: card type `top_pods` maps to `TopPods` component in `web/src/components/cards/cardRegistry.core.ts` (line 171, also mapped for `top_cpu_pods` and `pod_list`; default width 6 at line 335, chunk preloader at line 279, live-data set). Title "Top Pods" in `web/src/locales/en/cards.json` (titles block line 273); one-line description "Top resource-consuming pods ranked by CPU or memory usage." at line 455; search placeholder `common.searchPods` in `web/src/locales/en/common.json` (line 3561). Companion declarative config `web/src/config/cards/top-pods.ts` (title "Top Pods", `TrendingUp` icon, category `workloads`, `isLive: true`, default size 6x3, declares `useTopPods` hook and CPU/memory sort options - see Notes for divergence).

Dashboard placements:
- Pods (`web/src/config/dashboards/pods.ts`): `top-pods-1`, 6x3, after `pod_health_trend`.
- Nodes (`web/src/config/dashboards/nodes.ts`): `top-pods-1`, 6x3.
- Compute (`web/src/config/dashboards/compute.ts`): `compute-3`, 4x3 at x=8, y=0.

Files:
- `TopPods.tsx`: component composition, header, list rendering, progress bars, drill-down, AI actions, pagination.
- `TopPods.utils.ts`: `SORT_OPTIONS`, `formatCpu`, `formatMemory`, `getEffectiveCpu`, `getEffectiveMemory`.
- `TopPodResourceMetrics.tsx`: per-pod CPU/memory/GPU summary row (actual usage with ▲ indicator when `metricsAvailable`).

## Data Sources

- **Primary hook**: `useCachedPods` (`web/src/hooks/useCachedData/corePodHooks.ts`, line 31). Called with `{ limit: 100, category: 'pods' }`. Cache key shape: `pods:<cluster|all>:<namespace|all>:<limit>`. Refresh category `pods` (30-second interval via `REFRESH_RATES` in `web/src/lib/cache/cacheStorage.ts`). When a cluster is specified, fetches from that cluster via `getClusterFetcher`; when omitted, fans out to all clusters using `fetchFromAllClusters` with an SSE progressive fetcher (`fetchViaSSE`) that streams partial results. Both paths sort by restarts descending and slice to the limit. Demo data via `getDemoPods()` from `web/src/hooks/useCachedData/demoData.ts`.
- **PodInfo type**: `web/src/hooks/mcp/types.workloads.ts` (line 14) - `name`, `namespace`, `cluster`, `status`, `ready`, `restarts`, `age`, `node`, `labels`/`annotations`, `containers`, `cpuRequestMillis`/`cpuLimitMillis`, `memoryRequestBytes`/`memoryLimitBytes`, `gpuRequest`, and the actual-usage trio `cpuUsageMillis`/`memoryUsageBytes`/`metricsAvailable`.
- **Cluster list**: `useClusters` from `web/src/hooks/useMCP` provides `deduplicatedClusters` (including aliases) for the card-local cluster filter.
- **Demo detection and loading state**: `useCardDemoState({ requires: 'agent' })` from `web/src/components/cards/CardDataContext` determines demo mode. `useCardLoadingState` (same file) reports loading, refreshing, data availability, demo mode, failure state, and consecutive failures to `CardWrapper`.
- **Drill-down**: `useDrillDownActions().drillToPod(cluster, namespace, name, { status, restarts })` from `web/src/hooks/useDrillDown`.

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config.cluster` | `string` | `undefined` | Optional cluster scope; when omitted, fetches from all clusters. |
| `config.namespace` | `string` | `undefined` | Optional namespace scope. |
| `config.sortBy` | `SortByOption` | `'restarts'` | Initial sort field: `'restarts' \| 'cpu' \| 'memory' \| 'gpu' \| 'name'`. |
| `config.limit` | `number` | `5` | Initial page size (items per page). |

Card-local defaults (from `useCardData` in `TopPods.tsx`):

| Setting | Default |
| :--- | :--- |
| Search | Empty string (searches name, namespace, cluster, status) |
| Cluster filter | Empty array (all clusters) |
| Sort field | `config.sortBy` or `'restarts'` |
| Sort direction | `'desc'` |
| Items per page | `config.limit` or `5` |
| Current page | `1` |

## UI States

- **Loading**: `CardSkeleton` with 5 rows, type "list", showing header and search placeholder (`showSkeleton` from `useCardLoadingState` when `isLoading && !hasData`).
- **Empty**: `CardEmptyState` with `Cpu` icon, title "No pods", message "Pods will appear when running on your clusters." (hardcoded English, not i18n keys). Triggered by `showEmptyState` when no data and not loading.
- **Error**: inline error text (muted foreground) when `error && pods.length === 0`.
- **List**: each row shows index, pod name, metric badge per current sort (restarts with color-coded AlertTriangle and count; CPU with Cpu icon and formatted millicores plus ▲ when `metricsAvailable`; Memory with MemoryStick icon and formatted bytes plus ▲; GPU with Zap icon and count; Name shows restarts badge when > 0), a progress bar visualizing the current sort metric relative to the page maximum, cluster badge + namespace, `TopPodResourceMetrics` row (CPU/memory/GPU with tooltips distinguishing usage vs. request), and a details row (status, ready, age, `CardAIActions` for pods with restarts ≥ 1 or non-terminal status, ChevronRight drill indicator).
- **Pagination**: `Pagination` component when `needsPagination && itemsPerPage !== 'unlimited'`, showing current page, total pages, total items, and page navigation.
- **Demo and refresh**: `RefreshIndicator` in header uses `lastRefresh`, 5-minute stale threshold, shows label. Demo badge appears via `CardWrapper` when `isDemoMode || isDemoFallback`.

## Logic & Patterns

- **Effective value getters prefer actual usage over requests**: `getEffectiveCpu` and `getEffectiveMemory` (in `TopPods.utils.ts`) return `cpuUsageMillis`/`memoryUsageBytes` when `metricsAvailable` is true, otherwise fall back to `cpuRequestMillis`/`memoryRequestBytes` (or 0). This nuance applies to sorting, the metric badge, progress bars, and `TopPodResourceMetrics` tooltips - the ▲ indicator signals when live metrics are driving the displayed value.
- **Five sort options** (`SORT_OPTIONS`): Restarts (default, desc), CPU, Memory, GPU, Name. Comparators in `useCardData`: restarts uses raw count; CPU/memory use effective values; GPU uses `gpuRequest`; Name uses string comparison. Default direction is descending for all.
- **Filtering and pagination via `useCardData`**: search across `name`, `namespace`, `cluster`, `status` (case-insensitive); card-local cluster filter (`CardClusterFilter`) with exact matches against normalized cluster names; page size from `CardControls` (default 5, storage key `top-pods`). Search, cluster filter, sort field, and sort direction changes reset page to 1.
- **Progress bar scaling**: max values for restarts, CPU, memory, GPU computed via `useMemo` over the current page's `pods` array (minimum 1 to avoid division by zero). Bars render only when the sorted metric value > 0.
- **AI Integration**: `CardAIActions` renders on rows where `restarts >= 1` OR `status` is not `Running`, `Succeeded`, or `Completed`. Issues passed: "High restarts" with count, and/or "Pod <status>" with state message. Resource kind is `Pod`.
- **Drill-down**: clicking a row (or pressing Enter/Space on the focusable row) calls `drillToPod` with cluster, namespace, name, and `{ status, restarts }`.
- **i18n**: title, description, and search placeholder are translated. Sort option labels ("Restarts", "CPU", "Memory", "GPU", "Name"), empty-state strings ("No pods", "No pods found"), and `TopPodResourceMetrics` tooltips are hardcoded English - worth a Note.

## Notes (Optional)

- **Config-vs-implementation divergence**: the declarative card config `web/src/config/cards/top-pods.ts` describes a table card with data source `useTopPods` and sort options for CPU and Memory only. The rendered component reads `useCachedPods`, defaults to sorting by restarts, and provides five sort options (including restarts, GPU, and name). The declarative content block (columns, renderers) is not what ships to the screen. Document what ships.
- **Sort default is restarts, not CPU/memory**: despite the declarative config and the i18n description ("ranked by CPU or memory usage"), the component's default sort field is `restarts` (descending). This is intentional - restarts surface reliability issues first.
- **Hardcoded English strings**: sort option labels, "No pods", "No pods found", and `TopPodResourceMetrics` tooltips ("CPU Usage: ... (Request: ...)", "CPU Request: ...", "Memory Usage: ...", "Memory Request: ...", "GPU Request: ...") are not internationalized.
- **Cluster filter uses deduplicated cluster list**: the card-local `CardClusterFilter` receives `availableClustersForFilter` from `useCardData`, which derives from `deduplicatedClusters` (includes aliases). The component does not read `useGlobalFilters`; it maintains its own cluster filter state.
- **Tests to read for behavior**: `web/src/components/cards/__tests__/TopPods.test.tsx` (10 tests: render, loading-state reporting, skeleton, empty, demo/non-demo, fetch failure, background refresh, demo fallback, hook ordering with the early-return memo).

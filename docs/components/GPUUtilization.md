# GPUUtilization

## Purpose
Live allocated-vs-available view of GPU capacity for the clusters selected in the global filter. The card is built from three parts: a ring chart whose slices are allocated (purple) and available (green) with the rounded utilisation percentage centred inside it, a `StatGrid` of three tiles (Allocated / Available / Total), and a step-line "Allocation Trend" area chart over a rolling in-memory history with a dashed mark line at the current total. A cluster filter, a time-range selector (15 min / 1 hour / 6 hours / 24 hours), and a taint-tolerance filter sit in the header.

It is the ratio-and-trend card of the GPU Reservations dashboard; `GPUOverview` is the fleet summary, and its notes point at this card for the utilization view.

- **Source:** `web/src/components/cards/GPUUtilization.tsx`
- **Constants:** `web/src/components/cards/GPUUtilization.constants.ts` (ring size, chart colours, `GPUPoint`, `TIME_RANGE_OPTIONS`)
- **Card type:** `gpu_utilization` in `web/src/components/cards/cardRegistry.core.ts` - `safeLazy` component map line 132, core-type list line 212, chunk preloader line 251, default width `8` line 306
- **Metadata:** title `"GPU Utilization"` at `cardTitles.ts:113`; description at `cardDescriptions.ts:91`; listed in `card-registry-manifest.json:126`
- **Companion config:** `web/src/config/cards/gpu-utilization.ts` - title "GPU Utilization", `TrendingUp` icon, `text-green-400`, category `live-trends`, `isLive: true`, default size 8x3
- **Dashboard placement:** `web/src/config/dashboards/gpu.ts:17` places it as `gpu-utilization-1` at 6x3 on `/gpu-reservations`
- **Tests:** `web/src/components/cards/__tests__/GPUUtilization.test.tsx` (8 tests) and `web/src/components/cards/__tests__/GPUTaintFilter.test.tsx`

## Data Sources
- **Primary hook**: `useCachedGPUNodes()` (`web/src/hooks/useCachedGPU.ts:156`), called with **no cluster argument** and the default refresh category `gpu`.
  - Cache key is therefore `gpuNodes:all`, with `initialData: []` and `demoData: getDemoGPUNodes()`.
  - No cluster means the fleet-wide fan-out path runs: kubeconfig contexts are deduplicated by server before fan-out (#9502), context names containing `/` are skipped, and each remaining cluster gets a `/api/mcp/gpu-nodes` call validated against `GPUNodesResponseSchema` / `GPUNodeSchema`. The same call also supplies the `fetchViaSSE('gpu-nodes', 'nodes', ...)` progressive fetcher.
  - `throwIfPartialFailureEmpty: true` makes a partial failure that would otherwise cache `[]` throw instead, preserving the previous inventory (#8080, #8081).
  - The card consumes `nodes`, `isLoading`, `isRefreshing`, `isDemoFallback`, `isFailed`, `consecutiveFailures`, and `lastRefresh`.
- **Cluster list**: `useClusters` (`web/src/hooks/useMCP`) - the card reads `deduplicatedClusters` for reachability, the cluster-filter options, and the "N GPU nodes across M clusters" footer. A cluster counts as reachable when `reachable !== false`.
- **Global scoping**: `useGlobalFilters` - `selectedClusters` and `isAllClustersSelected` intersect with the card-local cluster filter.
- **Card state**: `useCardDemoState({ requires: 'agent' })` supplies `shouldUseDemoData`; `useCardLoadingState` (`web/src/components/cards/CardDataContext`) is fed `hookLoading && !hasData`, `isRefreshing`, `hasAnyData`, the demo flag (`isDemoMode || isDemoFallback`), `isFailed`, and `consecutiveFailures` so `CardWrapper` owns the skeleton, empty, and error chrome.
- **Provider priority**: SSE stream → REST fan-out (`/api/mcp/gpu-nodes`) → demo data (`getDemoGPUNodes`).

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config` | `object` | `undefined` | Not accepted: the component is declared as `memo(function GPUUtilization())` with no props and always aggregates across the clusters selected in the global filter. |

Card-local controls, all held in component state and none persisted:

| Control | Default | Effect |
| :--- | :--- | :--- |
| Time range (`TIME_RANGE_OPTIONS`) | `1h` | Stored in `timeRange` and shown in the select; sets the time window of the trend chart (see Logic & Patterns). |
| Cluster filter (`CardClusterFilter`, `minClusters={1}`) | empty = all reachable clusters | Narrows the stats, trend, and footer to the chosen clusters. |
| Taint tolerance (`GPUTaintFilterControl`) | empty = untainted nodes only | Re-admits nodes whose `NoSchedule` / `NoExecute` taints are checked. |

Declared default size is 8x3 in `web/src/config/cards/gpu-utilization.ts`; the GPU dashboard places it at 6x3.

## UI States
- **Loading**: a custom skeleton, not `CardSkeleton` - rendered only while `isLoading && history.length === 0 && hasReachableClusters`. It is a `Skeleton` text bar (120x16) plus a rounded 28x28 block, a `SkeletonStats` row, and a rounded 120px block standing in for the trend chart.
- **No reachable clusters**: centred muted text `No reachable clusters` when no cluster in the filtered list has `nodeCount > 0`. Unlike `GPUOverview`, there is no demo-mode override for reachability.
- **No GPUs**: centred muted text `No GPUs detected in selected clusters` when at least one reachable cluster exists but `currentStats.total === 0` after loading finishes.
- **Collecting data**: while the history buffer is still empty (the trend needs a render after stats are recorded), the chart area shows centred `Collecting data...` instead of a chart.
- **Populated**: header row with the selected-cluster count badge (`localClusterFilter.length / availableClustersForFilter.length`, `Server` icon, only when a local filter is active), the `RefreshIndicator`, the time-range select, and the cluster filter; then the 80px ring (`LazyEChart`, SVG renderer, `currentStats.utilization`% centred), the three stat tiles, the trend chart, and the footer.
- **Error**: no inline banner; `isFailed` / `consecutiveFailures` are handed to `useCardLoadingState` and rendered by `CardWrapper`.

## Logic & Patterns
- **Allocation, not live usage**: `total = Σ gpuCount`, `allocated = Σ gpuAllocated`, `available = total - allocated`, and `utilization = Math.round(allocated / total * 100)` (0 when `total` is 0). The ring, the tiles, and the trend are all views of that claim-vs-present ratio - the semantic `GPUOverview.md` documents for its gauge, not a utilisation counter read from the device.
- **History is computed in-component, not fetched**:
  - A `useEffect` appends a `GPUPoint` (`time` as local `HH:MM`, plus `allocated` / `available` / `total`) only when allocated or available actually changed, and skips while loading or while `total === 0` - so a steady fleet produces a flat line rather than a point per tick.
  - The buffer keeps the last 24 hours (at most 500 points, `appendTrendPoint` in `web/src/components/cards/trendHistory.ts`) in `historyRef`, mirrored into `history` state. It starts empty when the card mounts.
  - The series is `step: 'end'` allocated GPUs with a purple gradient area fill, a dashed `Total` mark line at `currentStats.total`, and a y-axis pinned to `[0, total]`.
- **The time-range selector filters the in-memory history**: `useTrendPointsInRange` plots the points inside the range. Because a point is stored only on a change, it also fills in the values at the start of the range and now, so a steady period is a flat line. Nothing is fetched for a longer range.
- **Taint-aware filtering**: `useGPUTaintFilter(gpuNodes)` (`web/src/components/cards/GPUTaintFilter.tsx`) owns a component-local set of tolerated `key=value:effect` keys and returns `distinctTaints`, `toleratedKeys`, `toggle`, `clear`, and the `isVisible` predicate.
  - Nodes carrying `NoSchedule` or `NoExecute` taints are dropped from every stat, the trend, and the footer unless each gating taint on the node is tolerated, so "Available" means available to the current user.
  - State is deliberately not persisted (no localStorage, context, or URL sync) per the module header; stale tolerations are dropped on read by intersecting the stored set with the current distinct taints, avoiding `setState` in an effect.
  - The distinct-taint list is computed from the full raw `gpuNodes` array, so toggling clusters off never hides a taint that still exists in the fleet.
- **Two-level cluster scoping**: `reachableClusters` is intersected with the global `selectedClusters` (unless all are selected) and then with `localClusterFilter`. The filter's option list is the same reachable set, further narrowed to the global selection.
- **Cluster-name normalisation**: nodes are kept only when their `cluster` matches a reachable name either verbatim or by its last `/`-separated segment, mirroring `normalizeClusterName` in `web/src/lib/gpu.ts`; the cluster-level filters match with `startsWith`. The footer counts distinct last segments, so a context named `ctx/cluster` collapses onto `cluster` instead of double-counting.
- **Refresh indicator**: `RefreshIndicator` (#6217 part 3) renders `isRefreshing` and `lastRefresh` with `staleThresholdMinutes={5}`; a non-numeric `lastRefresh` is passed as `null`.
- **i18n**: only the three stat-tile labels are translated, via `t('common.allocated' | 'common.available' | 'common.total')` (`web/src/locales/en/common.json`, lines 3668-3672). The card has no `gpuUtilization` block in `web/src/locales/en/cards.json`, so the remaining user-visible strings (the empty states, "Allocation Trend", "Collecting data...", the select tooltip, the footer, and the taint control's labels) are literal English. The test suite mocks `t` to return the key.

## Notes (Optional)
- **Taint control placement**: `GPUTaintFilterControl` is mounted in the header row of the empty / unreachable-cluster branch (`GPUUtilization.tsx:272`); the data-bearing header row (lines 309-333) renders the time-range select and `CardClusterFilter` only. Taint state still filters every stat in both branches, and the control renders nothing when the fleet has no scheduling-gating taints.
- **Control styling**: `GPUTaintFilterControl` portals its dropdown to `document.body` (224px wide, 4px below the trigger, 8px from the viewport edge), closes on outside click and `Escape`, and moves focus with the arrow keys.
- **Tests to read for behavior**: `GPUUtilization.test.tsx` covers render, `useCardLoadingState` reporting, demo and non-demo rendering, fetch failure, background refresh with cached data, cluster data present, and demo fallback; its mock block pins the hook surface the component actually uses.

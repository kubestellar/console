# PodHealthTrend

## Purpose
Shows fleet-wide pod health as a time series: a three-tile stat row (healthy / issues / pending) above a stacked area chart. Unlike sibling chart cards that render whatever a hook returns, this card builds its own history in the browser - it samples the current pod stats as the underlying data refreshes, keeps up to 24 hours of changes, and lets the user choose the period to display (15 min / 1 hour / 6 hours / 24 hours). It is the console's clearest example of a self-accumulating chart card.

Registration: card type `pod_health_trend` maps to the `PodHealthTrend` component in `web/src/components/cards/cardRegistry.core.ts` (lazy entry via `safeLazy` at line 59, registry map at line 158, `liveDataCards` set member at line 226, preload map at line 271, default width 8 in the width table at line 325). It is also listed in the checked-in manifest `web/src/components/cards/card-registry-manifest.json` (`cardTypes` index 254).

Dashboard placements:
- Pods (`web/src/config/dashboards/pods.ts`): `pod-health-trend-1`, 4x3, second card after `pod-issues-1`.
- Enterprise SBOM (`web/src/config/dashboards/sbom.ts`): `sbom-pod-health-trend`, 4x3, titled "Pod Health Trend".

Files:
- `web/src/components/cards/PodHealthTrend.tsx`: the card (`memo(function PodHealthTrend())`, no props). Data hooks, filtering, stats, history accumulation, controls, stat tiles and legend.
- `web/src/components/cards/podhealthtrend/PodHealthTrendChart.tsx`: the presentational ECharts chart and the exported `HealthPoint` type (`time`, `timestamp`, `healthy`, `issues`, `pending`).

## Data Sources

- **Cluster list**: `useClusters()` from `web/src/hooks/useMCP`. The card reads `deduplicatedClusters` plus the loading, refreshing, failed, and consecutive-failure flags. Reachability derives from `reachable !== false`; per-cluster totals use `podCount` and `nodeCount` from the cluster info.
- **Pod issues**: `useCachedPodIssues()` from `web/src/hooks/useCachedData/coreIssueHooks.ts` (line 28), called with no arguments, so it covers all clusters (cache key `podIssues:all:all`, refresh category `pods`, 30-second interval). Returned issues are sorted by restarts, descending.
- **Cross-card scoping**: `useGlobalFilters()` supplies `selectedClusters` and `isAllClustersSelected`.
- **Demo detection and loading state**: `useCardDemoState({ requires: 'agent' })` and `useCardLoadingState` from `web/src/components/cards/CardDataContext`. Demo mode is `shouldUseDemoData`; the demo badge flag is `showDemoBadge`. The loading state reports `isDemoData: showDemoBadge || isDemoFallback`.
- **Provider priority** inside `useCachedPodIssues`: local agent (`kubectlProxy` for one cluster, `fetchPodIssuesViaAgent` for all) when clusters are known and the agent is available -> backend REST (`pod-issues` endpoint, `fetchBackendAPI` / `fetchFromAllClustersViaBackend`) when a real auth token exists and the backend is available -> demo data `getDemoPodIssues()` from `web/src/hooks/useCachedData/demoData.ts` in demo mode. When no source is available the fetcher throws so the cache keeps existing data and retries.
- **Persisted history**: `localStorage` key `pod-health-trend-history`, read and written through `safeGet` / `safeSet` from `web/src/lib/safeLocalStorage`.

## Props / Configuration

The card takes no props; it is fully self-contained.

| Setting | Default | Description |
| :--- | :--- | :--- |
| Time range (`TimeRange`) | `'1h'` | Card-local `<select>`: `'15m'`, `'1h'`, `'6h'`, `'24h'`. Selects the period the chart shows. |
| Cluster filter (`useLocalClusterFilter`) | Empty array (all clusters) | Card-local `CardClusterFilter` (`minClusters: 1`). Not persisted across reloads. |

## UI States

- **Loading**: an inline pulse div reading "Loading pod health..." (not the shared `CardSkeleton`). Shown when `showSkeleton` is true and no history exists yet.
- **Empty**: two lines, "No pod data" and "Pod health trends will appear here", rendered when `showEmptyState` is true. Separately, the chart itself shows "No pod data available" if the visible history is empty.
- **Error**: no inline error UI. `isFailed` and `consecutiveFailures` from both hooks are reported through `useCardLoadingState`, and `CardWrapper` handles the failure display.
- **Loaded**: header row (cluster count badge when a local filter is active, time-range select, cluster filter), three stat tiles, the stacked area chart, and a three-item legend. When no filtered cluster has `nodeCount > 0`, the three tiles render `-` and their tooltips read "No reachable clusters".
- **Demo and refresh**: the demo badge and refresh animation come from `CardWrapper`, fed by `useCardLoadingState` (`isDemoData`, `isRefreshing`).

## Logic & Patterns

- **Self-accumulating history (the defining pattern)**: the card keeps a `historyRef` and a `history` state of `HealthPoint` objects. On each pass where neither hook is loading and `currentStats.total > 0`, it builds a new point (time label from `toLocaleTimeString`, plus healthy / issues / pending). The point is appended only when at least one of the three numbers differs from the last stored point, then `appendTrendPoint` (`web/src/components/cards/trendHistory.ts`) drops points older than 24 hours and keeps at most 500.
- **Persistence**: whenever `history` changes and is non-empty, it is saved as `{ data, timestamp }` under `pod-health-trend-history`. On mount the saved data is used only if `Date.now() - timestamp < MAX_AGE_MS` (30 minutes). Saved points without their own `timestamp` (written by older versions) are dropped. The outer timestamp is rewritten on every save, so it measures time since the last write, not the age of the oldest point. History survives page refreshes but not long absences.
- **Demo seeding**: when history is empty and `currentStats.total > 0`, demo mode (`shouldUseDemoData`) seeds 8 synthetic points at 5-minute intervals with random jitter so the chart renders immediately. Outside demo mode a single initial point is stored and the chart fills in over time.
- **Visible window**: `useTrendPointsInRange(history, timeRange)` keeps the points inside the selected period. A point is only added when the data changes, so the values at the start of the period and now are filled in from the last change before them; a period without changes is a flat line.
- **Filtering (three layers)**: the global cluster filter (`selectedClusters`, when not `isAllClustersSelected`) intersects the card-local filter (`localClusterFilter`), and unreachable clusters (`reachable === false`) are excluded from both the stats and the filter's option list (`availableClustersForFilter`). Issues are kept only if their `cluster` is reachable and passes the same filters.
- **Stats derivation** (`currentStats`): `total` = sum of `podCount` over the filtered clusters; `issuePods` = number of filtered issues; `pending` = filtered issues with `status === 'Pending'`; `healthy` = `max(0, total - issuePods)`; `issues` = `issuePods - pending`. Pending pods are counted separately from the "Issues" tile but are still subtracted from the healthy total.
- **Chart** (`PodHealthTrendChart.tsx`): ECharts through `LazyEChart` with `renderer: 'svg'`. Three stacked line series on stack `total` (Issues, Pending, Healthy, in that order), each with a gradient area fill, plus a dashed non-stacked "Issues (trend)" line. Colors come from `lib/theme/chartColors` (`ORANGE_500`, `YELLOW_500`, `GREEN_500_BRIGHT`). The file carries a `demoData-exempt` note: the parent supplies demo data, so the chart is exempt.
- **AI Integration**: none.

## Notes (Optional)

- **Translations**: the card is only partially translated. `cards:podHealthTrend.selectTimeRange`, `common.healthy`, and `common.pending` go through `t()`. The "Issues" tile and legend labels, the loading and empty-state text, the time-range option labels ("15 min", "1 hour", ...), the tile tooltips, and the chart series names are hardcoded English. In `web/src/locales/en/cards.json` the `podHealthTrend` block has exactly one key (`selectTimeRange`); the `zh` locale has none.
- **No periodic re-sample**: a point is added only when healthy, issues, or pending changed. A steady fleet adds no new points, so the chart stays flat outside demo mode.
- **No backfill for long ranges**: the history is collected in the browser, so 6h and 24h only show the time since the card started collecting.
- **Reachability check differs between layers**: filtering uses `reachable !== false`, while the `-` placeholder in the tiles additionally requires `nodeCount > 0` on at least one filtered cluster.
- **Tests to read for behavior**: `web/src/components/cards/__tests__/PodHealthTrend.test.tsx` (13 tests: the time-range selector, history length and old saved points, plus render, loading-state reporting, skeleton, empty, demo and non-demo modes, fetch failure, background refresh, cluster data, and demo-fallback reporting).

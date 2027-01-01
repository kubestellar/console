# ClusterMetrics

## Purpose

Use **Cluster Metrics** to read the fleet's CPU, memory, pod and node totals as shapes over time, not snapshots: one line/area chart of the selected metric across a rolling window, a metric picker in the header, a time-range picker clamped to what the client-side history buffer can actually cover, and a total-vs-per-cluster mode toggle. Open the Clusters dashboard and read the big number first (the metric's current fleet total), then the chart's slope for trend, then the Min/Avg/Max strip for the window's spread. It is the fleet's time-series specimen: the only first-INVENTORY-section card that renders echarts line/area charts over a rolling in-memory history buffer.

The English card title is "Cluster Metrics" (`cardTitles.ts` line 14 in `web/src/components/cards/`; catalog description "CPU, memory, and pod metrics over time" at `cardCatalog.ts` line 89; `cardDescriptions.ts` line 13 "Real-time CPU, memory, and pod metrics across clusters."; `cardIcons.ts` line 18 pairs the Activity icon with `text-purple-400`).

## Data Sources

- **Cluster data**: `useClusters()` (`web/src/hooks/mcp/clusters.ts` line 85) - the shared cluster WebSocket/poll store, NOT a `useCached*` hook. It supplies `deduplicatedClusters` (the AGENTS.md array-safety iteration source), `isLoading`, `isRefreshing`, `isFailed` and `consecutiveFailures`, polling at `CLUSTER_POLL_INTERVAL_MS = 60000` (`web/src/hooks/mcp/sharedImpl.constants.ts` line 9).
- **History buffer, built in-component**: there is no time-series fetch. Each poll's fleet totals (`cpu` = sum of `cpuCores`, `memory` = sum of `memoryGB`, `pods` = sum of `podCount`, `nodes` = sum of `nodeCount`, plus per-cluster values for comparison mode) are appended to a `MetricPoint` buffer in `ClusterMetrics.tsx` - a new point lands only when a value changed or at least `MIN_POINT_SPACING_MS` (30s) passed since the last one, and the buffer is capped at `MAX_HISTORY_POINTS = 60` points, which at the 60s poll interval caps the wall-clock span at `MAX_HISTORY_DURATION_MS` = 60 minutes (all in `ClusterMetrics.data.ts` lines 21-33).
- **Persistence**: the live buffer is written to localStorage under `cluster-metrics-history` (`STORAGE_KEY`, `ClusterMetrics.tsx` line 46) with `MAX_AGE_MS = MAX_HISTORY_DURATION_MS` so a page reload keeps recent points that are still inside the window. Demo-mode history is deliberately never persisted (the save effect skips `isDemoMode`): persisting synthetic points would overwrite real browsing history with generated data. Malformed or legacy localStorage payloads fail an `Array.isArray` guard and read as empty.
- **Support hooks**: `useChartFilters({ storageKey: 'cluster-metrics' })` supplies the card-local cluster filter; `useCardLoadingState` reports loading/refresh/demo/failure state to the card framework; `useDemoMode` identifies explicit demo mode.
- **Chart components are lazy**: `LazyTimeSeriesChart` and `LazyMultiSeriesChart` (`safeLazy(() => import('../charts/TimeSeriesChart'))`, `ClusterMetrics.tsx` lines 43-44) defer the ~1.14 MB echarts vendor chunk off the critical loading path - the card itself stays eager; only the chart subtrees sit behind `React.lazy` + `Suspense` (a pulsing placeholder of the chart's exact min-height while the chunk loads).

## Props / Configuration

The memoized component takes no props. Its effective controls (rendered by the split-out `ClusterMetricsControlsBar`, `ClusterMetrics.ControlsPanel.tsx`, extracted from the main file by the #26839 oversized-file split):

| Setting | Default | Behavior |
| :--- | :--- | :--- |
| Metric picker | `cpu` | Header buttons for CPU / Memory / Pods / Nodes (labels built from `metricConfigBase` label keys through `t()`); selected metric highlights purple. |
| Time range | widest supported | A `<select>` restricted to `SUPPORTED_TIME_RANGE_KEYS` - only ranges the history buffer can cover are offered (the #6048 rule; see Logic & Patterns). An unsupported persisted range is clamped to the default on mount. |
| Chart mode | `total` | Toggle buttons "Total" (TrendingUp icon) vs "Per Cluster" (Layers icon); per-cluster renders one series per cluster name in the buffer. |
| Cluster filter | all | `CardClusterFilter` dropdown over `availableClusters` (from `useChartFilters`), localStorage-persisted under the `kubestellar-card-filter:` prefix (`cardFilters.ts` line 207) so the selection survives remounts and reloads; shows the filtered/available count when active. |

| Dashboard file | Card ID | Size (width × height) | Position (x, y) |
| :--- | :--- | :--- | :--- |
| `clusters.ts` line 18 | `cluster-metrics-1` | 6 × 3 | Automatic |
| `compute.ts` line 86 | `compute-4` | 6 × 3 | 0, 3 |
| `main.ts` line 105 | `default-4` | 6 × 3 | 0, 6 |
| `risk-appetite.ts` line 12 | `ra-cluster-metrics` | 4 × 3 | Automatic |

All four dashboards also list `cluster_metrics` in their Add Card menus, and the type is in the catalog's GA4-derived `RECOMMENDED_CARD_TYPES` (`cardCatalog.ts` line 470 block).

## UI States

- **Loading**: `useCardLoadingState({ isLoading: isLoading && !hasData, isRefreshing, hasAnyData, isDemoData: isDemoMode, isFailed, consecutiveFailures })` reports to the card framework; cached history stays visible during background refreshes.
- **No clusters**: "No clusters selected" (`clusterMetrics.noClustersSelected`) centered in the chart area when the filters removed every cluster.
- **Collecting**: with clusters but fewer than 2 points, a Clock icon with "Collecting data..." / "Waiting for next data point..." and the "Chart will appear after collecting more data" hint - the chart needs two points to draw a line.
- **Demo**: demo mode with real cluster data renders deterministic synthetic history (`buildDemoMetricHistory`) so the chart shows believable movement immediately, with an amber "Simulated history" badge (`data-testid="simulated-history-badge"`) next to the metric title. The badge is absent in live mode and in demo mode without cluster data.
- **Failure**: `isFailed`/`consecutiveFailures` ride `useCardLoadingState` for the card framework's error surface; the header value also walks backwards through chart data to the last non-null value instead of showing a misleading 0 during temporary data loss (#6875).

**Body layout**: header (metric label + optional simulated-history badge + big current value with unit; metric picker buttons right), the controls bar (cluster count pill, time-range select, cluster filter, mode toggle), the chart area (`CHART_AREA_MIN_HEIGHT = 160px`, container-query responsive so controls wrap at narrow card widths), then the summary strip (`ClusterMetricsSummary`: Min / Avg / Max of the filtered window, rendered only when data exists, `@md:grid-cols-3`).

## Logic & Patterns

1. **The ghost hook.** The card HAS a declarative config - `web/src/config/cards/cluster-metrics.ts` (`clusterMetricsConfig`, `dataSource.hook: 'useCachedClusterMetrics'` at line 25) - but that hook has no implementation anywhere in the tree. The name exists only as a demo-data stub (`DEMO_CLUSTER_METRICS` in `web/src/lib/unified/registerHooks/demoData.ts` line 22, registered at line 432 as `{ name: 'useCachedClusterMetrics', data: DEMO_CLUSTER_METRICS }`, a six-row `{ timestamp, cpu, memory, pods }` shape) and a migration-set comment (`cardMigrationSets.ts` line 79, `// useCachedClusterMetrics`) - the same ghost-hook class the EventSummary and EventsTimeline pages document. The registry renders the bespoke component (`cardRegistry.core.ts` line 134 maps `cluster_metrics: ClusterMetrics`), and there is no `makeUnifiedEntry('cluster_metrics')` in `unifiedEntryConfigs.ts` - the config's stats blocks, chart content spec, empty state and loading state are unread metadata: a doc change to them changes nothing the user sees.
2. **The #6048 time-range rule.** The selector offers only ranges the client-side buffer can cover: `SUPPORTED_TIME_RANGE_KEYS` filters `TIME_RANGE_KEYS` to entries whose `rangeMs <= MAX_HISTORY_DURATION_MS` (`ClusterMetrics.data.ts`). At the current constants (60 points × 60s poll) the ceiling is 60 minutes, so "15 min" and "1 hour" are offered while "6 hours" and "24 hours" are hidden - a range that always renders empty is worse than an unavailable one. Raising the poll interval or point cap widens the selector automatically; the clamp effect resets a persisted-but-now-unsupported range to the default (the widest supported) on mount.
3. **The window filter is client-side** (`filteredHistory = effectiveHistory.filter(point => Date.now() - point.timestamp <= rangeMs)`), so the chart shows only points inside the selected range even though the buffer may hold more.
4. **Demo telemetry is deterministic.** `buildDemoMetricHistory` (`ClusterMetrics.data.ts`) synthesizes the full 60-point window from each cluster's real base values using two sinusoids (primary period 18 points, secondary 7) with per-metric amplitude ratios and per-cluster phase offsets, rounded per metric (`DEMO_METRIC_TUNING`); nodes have zero variance (a node count should not wobble). The same input always yields the same curve - the jitter is a pure function of timestamp and series key, which is what the stable-jitter regression test pins.
5. **Per-cluster gaps render as gaps.** Comparison mode writes `null` for a cluster missing from a point so the chart draws a gap instead of an artificial drop to zero (#6874); cluster series names longer than `MAX_METRIC_NAME_DISPLAY` (15 chars) truncate to 12 plus an ellipsis; colors cycle a ten-color centralized palette from `lib/theme/chartColors`.
6. **Cluster filtering is two layers**: the shared `useClusters` feed is already deduplicated, then the card-local `useChartFilters` filter (storage key `cluster-metrics`) intersects it - the totals, per-cluster series and summary strip all track the filtered set.

## Notes (Optional)

- **`isLive: true` is honored**: `cluster_metrics` is a member of the registry's `liveDataCards` set (`cardRegistry.core.ts` line 229), so the config flag matches the live badge the card renders. The card is NOT in `demoDataCards` (that set holds only `kubecost_overview` and `opencost_overview`).
- **Width divergence**: the config's `defaultWidth: 6` (`cluster-metrics.ts` line 19) disagrees with the registry's `defaultWidths: cluster_metrics: 8` (`cardRegistry.core.ts` line 307); every shipped placement pins its own width, so the disagreement is latent. There is no chunk-preloader entry (the component is eager; only the echarts subtree defers).
- **Registration anchors**: EAGER import at `cardRegistry.core.ts` line 18 (one of the few non-lazy cards); `CARD_COMPONENTS` at line 134 (also `cpu_trend` line 138 and `memory_trend` line 161 - the same component backs those legacy type ids); manifest `cluster_metrics` at zero-based sorted index 42 of 367 in `card-registry-manifest.json` (line 46).
- **Translations**: the component uses `useTranslation(['cards', 'common'])`; the `clusterMetrics.*` block carries 21 keys in `en` (metric labels, time-range options, control titles, empty/collecting strings, summary labels, `simulatedHistory`). All 8 non-English locales carry the 20-key block with only `simulatedHistory` left to translate elsewhere; everything else resolves through `fallbackLng: 'en'`.
- **Tests to cite**: `web/src/components/cards/__tests__/ClusterMetrics.test.tsx` (11 `it` blocks: render, loading-state report, demo/non-demo render, the #6048 time-range coverage rule, cluster-data render, deterministic demo CPU variation, stable demo jitter, the simulated-history badge's three states); config shape pinned by `web/src/config/cards/__tests__/cluster-metrics.test.ts` (`registerCardConfigTest('cluster-metrics', moduleExports)` plus a coverage describe).

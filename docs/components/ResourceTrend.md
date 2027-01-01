# ResourceTrend

## Purpose

Use **Resource Trend** to read the fleet's resource totals as lines over time: CPU cores, memory, pods and nodes, summed over the filtered reachable clusters, drawn as one to two lines with a metric-view picker and a time-range picker in the header, and a stats strip of the four current totals beneath. Open the Cost dashboard (or the live-trends template) and read the lines' slopes for trend, then the stats strip for the now. It is the first-INVENTORY-section persisted-history specimen: the only undocumented first-section card that builds its own time-series in localStorage from cluster-poll totals and renders them through the shared `trendHistory` helper - the older, wider-ranging sibling of the ClusterMetrics buffer the suite's first page (#26793) documents, and the contrast that makes both pages better.

The English card title is "Resource Trend" (`cardTitles.ts` line 61 in `web/src/components/cards/`; description "Resource usage trends showing CPU and memory over time." at `cardDescriptions.ts` line 52; `cardIcons.ts` line 43 pairs the TrendingUp icon with `text-blue-400`; catalog entry "CPU, memory, pods, nodes over time" with the `timeseries` visualization at `cardCatalog.ts` line 232).

## Data Sources

- **Cluster data**: `useClusters()` (the shared cluster WebSocket/poll store, 60 s poll) - NOT a cached hook. It supplies `deduplicatedClusters` (the AGENTS.md array-safety iteration source), `isLoading`, `isRefreshing`, `isFailed`, `consecutiveFailures` and `lastRefresh`.
- **History buffer, built in-component** (`ResourceTrend.tsx` lines 61-158): each poll's fleet totals (`cpuCores`, `memoryGB`, `pods`, `nodes` summed over the filtered reachable clusters) are appended as a `ResourcePoint` - a new point lands only when a value changed, and an initial real point seeds the buffer so the chart never waits for a second poll to exist (lines 143-158). The buffer persists to localStorage under `resource-trend-history` (`STORAGE_KEY`, line 61) with `MAX_AGE_MS = 30 * MS_PER_MINUTE` (30 minutes): older payloads are discarded on load, points without finite timestamps are filtered (the legacy-payload guard, lines 66-88).
- **The shared trendHistory helper** (`web/src/components/cards/trendHistory.ts`): `appendTrendPoint` (line 28) bounds the buffer by both age (points older than 24 h drop) and count (`MAX_HISTORY_POINTS = 500`); `useTrendPointsInRange` (line 52) recomputes the visible window per minute so the chart is not redrawn on every render; `trendPointsInRange` (line 38) applies the range-filling rule - the last point before the window is carried in at the window edge, and a stale tail is extended to now.
- **Demo gating**: `useCardDemoState({ requires: 'agent', hasCachedData: lastRefresh !== null })` identifies demo mode (the card renders the same structure over whatever cluster data the store holds; the trend lines simply reflect it).
- **Card framework**: `useCardLoadingState` reports loading/refresh/demo/failure state to the card framework; `LazyEChart` defers the echarts vendor chunk.
- **Provider priority**: single source - the cluster store; the card has no fetch of its own.

## Props / Configuration

The memoized component (`memo(function ResourceTrend())`) takes no props. Its effective controls:

| Setting | Default | Behavior |
| :--- | :--- | :--- |
| View | `all` | Header buttons Overview (CPU + pods) / Compute (CPU + memory) / Workloads (pods + nodes) (`MetricView`, lines 36-38, rendered at lines 313-323). |
| Time range | `1h` | A `<select>` offering 15m / 1h / 6h / 24h (`TIME_RANGE_OPTIONS`, lines 32-37) - the full set, because the `trendHistory` buffer holds up to 24 h (the contrast with ClusterMetrics' #6048 rule, which restricts its selector to the 60 minutes its own buffer covers). |
| Cluster filter | all | `useLocalClusterFilter()` (no explicit storage key - the hook's default) intersecting the global `useGlobalFilters` selection; unreachable clusters excluded everywhere. |

| Dashboard file | Card ID | Size (width x height) | Position (x, y) |
| :--- | :--- | :--- | :--- |
| `cost.ts` line 18 | `resource-trend-1` | 6 x 3 | Automatic |
| `templates.ts` line 543 (live-trends template) | - | 6 x 3 | Automatic |

No other shipped dashboard config file places this card.

## UI States

- **Loading**: a centered pulsing "Loading..." when `isLoading && history.length === 0` (lines 268-273) - the gate runs AFTER all hooks to keep hook order stable (the React #310 comment at line 267).
- **No data**: with an empty history, a TrendingUp icon with "No data" (lines 344-349).
- **Collecting**: with exactly one point, "Collecting data..." plus the next-interval hint - the chart needs two points to draw a line.
- **Demo**: `isDemoMode` rides `useCardLoadingState` as `isDemoData` (the framework's demo badge).
- **Failure**: `isFailed`/`consecutiveFailures` ride `useCardLoadingState` for the card framework's error surface; the card has no inline error branch.
- **Stats strip**: four tiles (CPUs blue, Mem green, Pods purple, Nodes yellow) showing the current totals, with a `-` placeholder when no reachable cluster reports data (`hasReachableClusters`, lines 123-125 and 326-343); memory renders as G/T above 1024 GB.
- **Chart**: `LazyEChart` with the SVG renderer (`opts={{ renderer: 'svg' }}`), per-view line set with the second line dashed, units appended to tooltip rows (#23822 - the formatter maps cores/GB to translated strings at lines 225-236), and a `role="img"` aria-label naming the visible lines (line 352).

## Logic & Patterns

1. **The two-buffer contrast with ClusterMetrics.** This card's own localStorage buffer (`resource-trend-history`, 30-minute `MAX_AGE_MS` on load) hands its points to the shared `trendHistory` machinery, whose retention window is 24 h with a 500-point cap - so the persisted seed survives reloads for half an hour while the in-memory buffer can span a full day. ClusterMetrics (#26793) keeps its own 60-point/60-minute buffer and restricts its selector to what that buffer covers (#6048); this card offers all four ranges because `trendHistory` holds up to 24 h. The two pages together teach the repository's two answers to "how long should a card remember".
2. **Change-only sampling with a real seed** (lines 126-141, 143-158): a point is appended only when one of the four totals changed, so a quiet fleet does not grow the buffer; but the first real point is seeded immediately (not waiting for a change), so the chart exists from the first poll. The seed effect and the append effect are separate `useEffect`s reading the same `historyRef`.
3. **Three-layer cluster filtering** (lines 106-121): the global `useGlobalFilters` selection first, then the card-local `useLocalClusterFilter()` selection, then `reachable !== false` - unreachable clusters are excluded from the totals, the stats strip and the chart alike. The filter dropdown's available list applies only the first two layers.
4. **The hook-order discipline** (the comment block at lines 160-166): the visible-lines `useMemo` runs unconditionally before any early return, because moving the loading gate above it caused React error #310 ("Rendered more hooks than during the previous render") when the loading state flipped. A newcomer reordering the early returns will reintroduce that crash; the comment is the guard.
5. **The ghost hook.** The card HAS a declarative config - `web/src/config/cards/resource-trend.ts` (`dataSource: { type: 'hook', hook: 'useResourceTrend' }` at line 16) - but that hook has no implementation anywhere in the tree; the name exists only as a demo-data stub (`registerHooks/demoData.ts` line 442, `{ name: 'useResourceTrend', data: DEMO_RESOURCE_TREND }`). The registry renders the bespoke component (`cardRegistry.core.ts` line 180 maps `resource_trend: ResourceTrend`), so the config's chart spec (line chart, `cpu`/`memory` dataKeys, AMBER/BLUE colors), empty state and loading state are unread metadata: a doc change to them changes nothing the user sees. The same divergence class the EventSummary, EventsTimeline, ClusterMetrics, AppStatus, GitOpsDrift and SecurityIssues pages document.
6. **The live-badge convergence.** `resource_trend` IS one of the 21 members of the core registry's `liveDataCards` set (`cardRegistry.core.ts` line 243 block), so the config's `isLive: true` matches the badge the card renders - the inverse of the divergence the series' other pages record, and worth naming so a reader does not assume every `isLive` is inert.

## Notes (Optional)

- **Registration anchors** (`cardRegistry.core.ts`): `safeLazy` import at line 65; `CARD_COMPONENTS` at line 180; chunk preloader at line 290 (`resource_trend: () => import('./ResourceTrend')`); `defaultWidths: resource_trend: 8` at line 345. Manifest `resource_trend` at zero-based sorted index 293 of 367 in `card-registry-manifest.json`.
- **Config divergences worth knowing**: the config's `defaultWidth: 8` matches the registry's; the config's chart colors (AMBER/BLUE) differ from the rendered `getChartColor` palette; the config's dataKeys (`cpu`, `memory`) differ from the component's (`cpuCores`, `memoryGB`).
- **i18n**: the card uses `useTranslation()` with `cards:resourceTrend.*` keys (loading, noData, collecting, nextInterval, cpu, cpuCores, memoryGB, pods, nodes, tooltipCpuCores, tooltipMemoryGB) plus `common.pods`/`common.nodes`; the view-selector labels (Overview/Compute/Workloads) are raw English.
- **Tests to read**: `web/src/components/cards/__tests__/ResourceTrend.test.tsx` (5 its: crash-free render, loading-state report, demo/non-demo render, cluster data available) and `web/src/components/cards/__tests__/trendHistory.test.tsx` for the shared helper's own suite.
- **Companion docs**: [ClusterMetrics.md](ClusterMetrics.md) for the 60-minute sibling buffer and the #6048 selector rule; [AppStatus.md](AppStatus.md) for the grouping specimen. `docs/components/TEMPLATE.md` defines the section structure this page follows.

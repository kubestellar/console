# KVCacheMonitor

## Purpose
High-definition visualization of KV cache levels across the inference pods of a selected llm-d stack. The card tracks cache utilization, hit rates, capacity, and eviction pressure per pod (or per role in aggregated mode) so operators can spot throughput bottlenecks in LLM inference: a KV cache near capacity forces evictions and re-computation of attention key-value pairs, which shows up here as high utilization with a falling hit rate. The one-line product description lives in `web/src/components/cards/cardDescriptions.ts` (`kvcache_monitor` row).

## Data Sources
- **Primary context**: `useOptionalStack` (from `web/src/contexts/StackContext`) — the card reads the stack the user selected in the stack selector; no stack means no data.
- **Live metrics**: `usePrometheusMetrics(selectedStack?.cluster, selectedStack?.namespace)` (`web/src/hooks/usePrometheusMetrics.ts`) — polls per-pod vLLM metrics (`vllm:kv_cache_usage_perc` and friends) through the agent's `/prometheus/query` proxy endpoint. When a pod has a Prometheus reading, its `kvCacheUsage` becomes the utilization number; the rest of the shape is derived in `KVCacheMonitor.utils.ts` (`createAggregatedRoleStat`, `pushDisaggregatedRoleStats`).
- **Demo mode**: `useCardDemoState({ requires: 'stack' })` and `useReportCardDataState` (from `web/src/components/cards/CardDataContext`). With no stack selected and demo mode on, stats come from `generateKVCacheStats()` in `web/src/lib/llmd/mockData.ts`; the card shows the demo badge (`showDemoBadge`).
- **Expanded mode**: `useCardExpanded` (from `CardWrapper`) — the expanded layout reserves more height.
- **Refresh cadence**: `KV_CACHE_UPDATE_INTERVAL_MS = 3_000` (`web/src/lib/constants/network.ts`) — the component re-derives stats on a 3-second interval and keeps the last 20 average-utilization samples for the trend sparkline.
- **Provider priority**: Prometheus (via agent proxy) → simulated values (live stack, no metrics) → demo data (no stack).

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The component takes no props. All state comes from context: the selected stack, demo mode, and expanded mode. |

## UI States
- **Empty (no stack, no demo)**: a centered overlay with a spinner and the `llmd.selectStackMonitor` / `llmd.useStackSelector` strings ("Select a stack to monitor" / "Use the stack selector above", `web/src/locales/en/cards.json`).
- **Demo**: same gauges fed by `generateKVCacheStats()`; a yellow "demo" badge renders next to the stack name (`KVCacheMonitorHeader.tsx`).
- **View modes**: `gauges` (default), `horseshoe`, and `heatmap` (`ViewMode` in `KVCacheMonitor.types.ts`); the header toggles between them (`llmd.toggleHorseshoe`, `llmd.toggleHeatmap`).
- **Aggregation modes**: `aggregated` (one gauge per role: Prefill, Decode, Unified) vs `disaggregated` (one gauge per replica, names like `P-<component>-<index>`); header strings `llmd.agg` / `llmd.perPod` (`llmd.showOnePerRole`, `llmd.showOnePerReplica` tooltips).
- **Detail panel**: clicking a gauge opens a portal-based panel (`KVCacheMonitorDetailPanel.tsx`) positioned next to the gauge with per-metric sparklines (`util`, `hitRate` — at least one metric must stay selected); scrolling or clicking the same gauge closes it.

## Logic & Patterns
- **Stats generation**: `generateMonitorStats` (`KVCacheMonitor.utils.ts`) is the single entry point. Aggregated mode collapses each role's pods into one stat (average Prometheus utilization across matched pods, capacity = replicas × per-role capacity); disaggregated mode emits one stat per replica, using that pod's Prometheus reading when present.
- **History**: `updatePodHistory` keeps a per-pod `util` / `hitRate` history map for the detail panel; the card-level average-utilization history (last 20 samples) feeds `TrendSparkline`.
- **Aggregates and trend**: `calculateAggregateMetrics` (average utilization, total used / capacity, average hit rate) drives the `SummaryStats` row; `calculateTrend` is the last-minus-previous delta of the average-utilization history.
- **Layout math**: `getGaugeGridClass` / `getGaugeSize` / `getHorseshoeGridClass` / `getHorseshoeSize` size the grid and gauges from the stat count and expanded mode, with density breakpoints (`GRID_BREAKPOINT_*` constants).
- **Heatmap thresholds**: utilization bands at 25 / 50 / 75 / 90 percent (`LOW_UTIL_THRESHOLD` … `CRITICAL_UTIL_THRESHOLD`) plus a `HEATMAP_LEGEND` for the heatmap view.
- **Accessibility**: gauge buttons are keyboard-focusable and the aggregation toggle is a `role="tablist"` with arrow-key roving focus (`moveFocusByKey`).
- **Registration**: card type `kvcache_monitor` in `web/src/components/cards/cardRegistry.aiml.ts` (lazy-loaded from `./llmd`), title "KV Cache Monitor" in `cardTitles.ts`, present in `card-registry-manifest.json`. Placed by the `llm-d Monitoring` dashboard (`web/src/config/dashboards/llmd-monitoring.ts`, route `/llm-d-monitoring`) and the AI/ML dashboard (`web/src/config/dashboards/ai-ml.ts`).

## Notes (Optional)
- **Tests to read for behavior**: `web/src/components/cards/llmd/__tests__/KVCacheMonitor.test.tsx` (component), `KVCacheMonitor.utils.test.ts` (stat generation, history, layout math — also at `web/src/components/cards/llmd/KVCacheMonitor.utils.test.ts`), `KVCacheMonitor.types.test.ts`, `KVCacheMonitorChart.test.tsx`, `KVCacheMonitorDetailPanel.test.tsx`, `KVCacheMonitorHeader.test.tsx`.
- **Simulated fallback is intentional**: when a live stack has no Prometheus metrics for a pod, the card falls back to a sine-wave simulation (`getSimulatedUtilization`) rather than showing nothing; the Prometheus path replaces only the utilization input, so hit-rate and eviction figures remain modeled in that case.

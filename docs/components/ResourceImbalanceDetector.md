# ResourceImbalanceDetector

## Purpose

Use **Resource Imbalance Detector** to see the fleet's utilization skew at a glance: a horizontal bar chart of per-cluster CPU utilization with a dashed fleet-average markline, bars colored by overload or underload, and the detector's insights listed above it. It is the Insights suite's fleet-skew surface and the suite's only card whose detector reads the **cluster list** rather than workloads or events. The one-line catalog description lives in [cardDescriptions.ts](../../web/src/components/cards/cardDescriptions.ts) (`resource_imbalance_detector` row, line 313): "Detects CPU/memory utilization skew across the fleet."

The card is card `resource-imbalance-1` of the [Insights dashboard](../../web/src/config/dashboards/insights.ts) (second row, 6 × 4, beside Config Drift Heatmap, route `/insights`). The component is [ResourceImbalanceDetector.tsx](../../web/src/components/cards/insights/ResourceImbalanceDetector.tsx) (190 lines), a bespoke card; a config-driven entry also exists (`resource_imbalance_detector` in [cardConfigRegistry.ts](../../web/src/config/cards/cardConfigRegistry.ts) line 447, config [resource-imbalance-detector.ts](../../web/src/config/cards/resource-imbalance-detector.ts), config test [resource-imbalance-detector.test.ts](../../web/src/config/cards/__tests__/resource-imbalance-detector.test.ts)).

## Data Sources

The card fetches nothing itself. It reads one slice of the Insights suite's shared client-side engine.

- **Primary hook**: `useMultiClusterInsights()` ([useMultiClusterInsights.ts](../../web/src/hooks/useMultiClusterInsights.ts)) - runs the suite's heuristic detectors (`buildInsights` in [analysis.ts](../../web/src/lib/insights/analysis.ts)) over the clusters from `useClusters` and the cached events, warning events, deployments, and pod issues, then groups the result by category. This card reads `insightsByCategory['resource-imbalance']` plus `isLoading`, `isRefreshing`, `isDemoData`, `isFailed`, and `consecutiveFailures`.
- **Detector**: `detectResourceImbalance(clusters)` ([analysis.ts](../../web/src/lib/insights/analysis.ts), line 304) - see the imbalance rule under Logic & Patterns. Output is not capped per category here: at most two insights are possible (cpu and memory), far below `MAX_INSIGHTS_PER_CATEGORY = 10` ([constants.ts](../../web/src/lib/insights/constants.ts)).
- **AI enrichment**: `useInsightEnrichment` ([useInsightEnrichment.ts](../../web/src/hooks/useInsightEnrichment.ts)) - merged at the hook level: when the kc-agent is connected, the suite's insights are posted to the agent's `/insights/enrich` endpoint (and `insights_enriched` WebSocket messages are merged back), so an insight's `source` can become `ai` with `remediation`, `confidence`, and `provider`.
- **Demo mode**: `isDemoData` is true in demo mode or when the suite's caches sit on their demo fallback. Insights then come from `getDemoInsights()` ([demoData.ts](../../web/src/lib/insights/demoData.ts), lines 33-52): one cpu insight (`demo-resource-imbalance-cpu`, `source: 'ai'`, confidence 82, provider claude) over five clusters with an 87% vs 22% spread, carrying the full per-cluster `metrics` map the chart reads - the only demo insight in the suite that exercises the AI-enriched badge path in this category.
- **Cluster filter**: `useGlobalFilters()` - `selectedClusters` and `isAllClustersSelected` go to `filterInsightsByCluster` ([insightSortUtils.ts](../../web/src/components/cards/insights/insightSortUtils.ts)), which keeps the insights that affect at least one selected cluster, or all of them when no filter is set. The chart's bars are filtered separately and directly on `selectedClusters` (see Logic & Patterns).

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | `export function ResourceImbalanceDetector()` takes no props. All data comes from `useMultiClusterInsights` and `useGlobalFilters`. |

Local state: `modalInsight` (the insight open in the detail modal) and the sort state from `useInsightSort`: `sortBy` (default `severity`), `sortDirection` (default `asc`), and `limit` (default `5`, or `'unlimited'`).

Constants in the component file: `GRID_*` pixel margins for the chart grid, `CHART_LABEL_MAX_LEN = 15` / `CHART_LABEL_TRUNCATE_LEN = 12` for Y-axis cluster labels, `OVERLOADED_THRESHOLD_PCT = 75` and `UNDERLOADED_THRESHOLD_PCT = 30` for bar coloring.

## UI States

- **Loading**: the card passes `isLoading && !hasData` to `useCardLoadingState` (from [CardDataContext](../../web/src/components/cards/CardDataContext.tsx)) together with `hasAnyData`, `isRefreshing`, `isDemoData`, `isFailed`, and `consecutiveFailures`, so the card wrapper shows the skeleton, refresh animation, demo badge, and failure state. The card does not use the hook's return value.
- **Empty**: when not loading and the filtered imbalance list is empty, a centered `Scale` icon with "No resource imbalance detected" and "All clusters are within normal utilization range" (mirrored in the config's `emptyState`, which reads "Cluster resource utilization is balanced").
- **Controls row**: `CardControlsRow` wired to `useInsightSort`, with the sort options Severity, Clusters, Time, and Title (`INSIGHT_SORT_OPTIONS`), a direction toggle, and the item limit.
- **Insight rows**: each row is `role="button"` with `tabIndex={0}` and an `aria-label`, opening [InsightDetailModal.tsx](../../web/src/components/cards/insights/InsightDetailModal.tsx) on click, Enter, or Space (the suite-wide accessibility pattern). A row shows `InsightSourceBadge` (an `AI` badge or a heuristic `Zap` badge, plus the confidence when present), a severity `StatusBadge` (red for `critical`, yellow for `warning`, blue otherwise), the title, the description, and a chevron on hover.
- **Bar chart**: rendered only when chart data exists (h-48, `LazyEChart`, SVG renderer). One horizontal bar per cluster, sorted descending by utilization, colored `getChartColor(5)` above `OVERLOADED_THRESHOLD_PCT` 75, `getChartColor(2)` below `UNDERLOADED_THRESHOLD_PCT` 30, `getChartColor(3)` between. A dashed `markLine` at the rounded fleet average labeled `Avg <n>%`. The X axis is fixed 0-100 with `%` labels; Y labels truncate cluster names longer than 15 characters to 12 plus `...`; the tooltip reads `<name>: <value>%`. Grid, tick, and tooltip styling come from the shared `CHART_*` constants ([ui.ts](../../web/src/lib/constants/ui.ts)).
- **AI remediation**: when an insight carries a `remediation` (AI-enriched), a blue "AI Suggestion" box with the text, one per insight.

## Logic & Patterns

- **Imbalance rule** (`detectResourceImbalance`): clusters are filtered to healthy ones with `cpuCores > 0`; at least 2 are required. Per-cluster CPU utilization percent is `cpuUsageCores || cpuRequestsCores` over `cpuCores` (the `knownUtilization` helper leaves clusters without a value out - unknown, not 0%). A cluster more than `RESOURCE_IMBALANCE_THRESHOLD_PCT` (30, [constants.ts](../../web/src/lib/insights/constants.ts) line 7) **above** the fleet average is overloaded, one more than 30 below is underloaded. If either set is non-empty, the cpu insight is emitted (id `resource-imbalance:cpu`, severity `critical` when any overloaded cluster exceeds `CPU_CRITICAL_THRESHOLD_PCT` 85, else `warning`) with a `metrics` map of cluster -> pct. The same shape runs for memory (`memoryUsageGB || memoryRequestsGB` over `memoryGB`, id `resource-imbalance:memory`, needs 2+ clusters with known memory).
- **Chart data** (component): built from the **first** sorted insight's `metrics`, filtered again to the selected clusters (the chart does not use `isAllClustersSelected` - an empty selection means all), names truncated per the label constants, sorted descending by value. The markline average is the rounded mean of the visible bars.
- **Sorting** (`useInsightSort`): severity order is critical, warning, info. The other comparators are affected-cluster count, `detectedAt` time, and title.
- **Registration**: card type `resource_imbalance_detector` in [cardRegistry.misc.ts](../../web/src/components/cards/cardRegistry.misc.ts) (component at line 213, chunk preloader at line 358, `defaultWidths: 6` at line 443); title "Resource Imbalance Detector" in [cardTitles.ts](../../web/src/components/cards/cardTitles.ts) (line 353); catalog row in [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) (line 364, visualization `gauge`); manifest `cardTypes` index **290 of 367** in [card-registry-manifest.json](../../web/src/components/cards/card-registry-manifest.json).

## Notes

- **i18n**: the component uses no `useTranslation` - all labels are English literals (the same is true of the suite's other cards). The config entry's `emptyState` strings are English literals too.
- **Tests**: [insightsClusterFilter.test.tsx](../../web/src/components/cards/insights/__tests__/insightsClusterFilter.test.tsx) (imports the card at line 22, `resource-imbalance` case at line 36) covers the cluster filter on the rendered card; `detectResourceImbalance` cases in [analysis.test.ts](../../web/src/lib/insights/__tests__/analysis.test.ts) (line 248 onward: fewer than 2 healthy clusters, balanced clusters, CPU imbalance, critical severity past 85%, unhealthy clusters skipped); config suite [resource-imbalance-detector.test.ts](../../web/src/config/cards/__tests__/resource-imbalance-detector.test.ts).

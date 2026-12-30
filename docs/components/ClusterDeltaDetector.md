# ClusterDeltaDetector

## Purpose

Use **Cluster Delta Detector** to see, for one shared workload at a time, exactly *which* dimensions differ between every pair of clusters running it: image version, replica count, and status, each graded by significance. Where Config Drift Heatmap counts drifting workload *pairs* per cluster pair, this card is the comparison surface — a grouped bar chart of the numeric deltas plus a significance-graded list of the non-numeric ones. The one-line catalog description lives in [cardDescriptions.ts](../../web/src/components/cards/cardDescriptions.ts) (`cluster_delta_detector` row, line 310): "Detects differences between clusters sharing the same workloads."

The card is card `cluster-delta-1` of the [Insights dashboard](../../web/src/config/dashboards/insights.ts) (third row, 8 × 4, beside Restart Correlation Matrix, route `/insights`). The component is [ClusterDeltaDetector.tsx](../../web/src/components/cards/insights/ClusterDeltaDetector.tsx) (252 lines), a bespoke card; a config-driven entry also exists (`cluster_delta_detector` in [cardConfigRegistry.ts](../../web/src/config/cards/cardConfigRegistry.ts) line 444, config [cluster-delta-detector.ts](../../web/src/config/cards/cluster-delta-detector.ts), config test [cluster-delta-detector.test.ts](../../web/src/config/cards/__tests__/cluster-delta-detector.test.ts)).

## Data Sources

The card fetches nothing itself. It reads one slice of the Insights suite's shared client-side engine.

- **Primary hook**: `useMultiClusterInsights()` ([useMultiClusterInsights.ts](../../web/src/hooks/useMultiClusterInsights.ts)) - runs the suite's heuristic detectors (`buildInsights` in [analysis.ts](../../web/src/lib/insights/analysis.ts)) over the clusters from `useClusters` and the cached events, warning events, deployments, and pod issues, then groups the result by category. This card reads `insightsByCategory['cluster-delta']` plus `isLoading`, `isRefreshing`, `isDemoData`, `isFailed`, and `consecutiveFailures`.
- **Detector**: `detectClusterDeltas(deployments, clusters)` ([analysis.ts](../../web/src/lib/insights/analysis.ts), line 98) - see the delta rule under Logic & Patterns. The category is capped at `MAX_INSIGHTS_PER_CATEGORY = 10` ([constants.ts](../../web/src/lib/insights/constants.ts)), sorted by delta count before the cut.
- **AI enrichment**: `useInsightEnrichment` ([useInsightEnrichment.ts](../../web/src/hooks/useInsightEnrichment.ts)) - merged at the hook level (line 121 of `useMultiClusterInsights.ts`): when the kc-agent is connected, the suite's insights are posted to the agent's `/insights/enrich` endpoint (and `insights_enriched` WebSocket messages are merged back), so an insight's `source` can become `ai` with `remediation` and `confidence`.
- **Demo mode**: `isDemoData` is true in demo mode or when the suite's caches sit on their demo fallback. Insights then come from `getDemoInsights()` ([demoData.ts](../../web/src/lib/insights/demoData.ts), lines 106-121): one cluster-delta insight (`demo-cluster-delta-1`, `default/api-server` across `eks-prod-us-east-1` and `gke-staging`) with 3 deltas — Image Version (`high`), Replica Count 5 vs 3 (`medium`), Status running vs deploying (`medium`).
- **Cluster filter**: `useGlobalFilters()` - `selectedClusters` and `isAllClustersSelected` go to `filterInsightsByCluster` ([insightSortUtils.ts](../../web/src/components/cards/insights/insightSortUtils.ts)), which keeps the insights that affect at least one selected cluster, or all of them when no filter is set.

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | `export function ClusterDeltaDetector()` takes no props. All data comes from `useMultiClusterInsights` and `useGlobalFilters`. |

Local state: `selectedInsight` (the workload chip index, default 0) and `modalInsight` (the insight open in the detail modal), plus the sort state from `useInsightSort`: `sortBy` (default `severity`), `sortDirection` (default `asc`), and `limit` (default `5`, or `'unlimited'`).

Constants in the component file: `CLUSTER_COLORS` (an 8-color bar palette, the #6873 fix for more than 2 clusters), `SIGNIFICANCE_COLORS` (`high` red, `medium` yellow, `low` neutral), `CHART_HEIGHT_SM` for the chart height.

## UI States

- **Loading**: the card passes `isLoading && !hasData` to `useCardLoadingState` (from [CardDataContext](../../web/src/components/cards/CardDataContext.tsx)) together with `hasAnyData`, `isRefreshing`, `isDemoData`, `isFailed`, and `consecutiveFailures`, so the card wrapper shows the skeleton, refresh animation, demo badge, and failure state. The card does not use the hook's return value.
- **Empty**: when not loading and the filtered cluster-delta list is empty, a centered `GitCompare` icon with "No cluster deltas detected" and "Shared workloads are consistent across clusters" (mirrored in the config's `emptyState`).
- **Controls row**: `CardControlsRow` wired to `useInsightSort`, with the sort options Severity, Clusters, Time, and Title (`INSIGHT_SORT_OPTIONS`), a direction toggle, and the item limit.
- **Workload selector**: when more than one insight is in the limited list, a row of chips (one per workload, labeled by its `relatedResources` key or title) switches `selectedInsight`.
- **Header row**: `InsightSourceBadge` (an `AI` badge or a heuristic `Zap` badge, plus the confidence when present), a severity `StatusBadge` (red for `critical`, yellow for `warning`, blue otherwise), and the insight description.
- **Legend**: all clusters named in numeric deltas (not just the first two, #6873), each a colored square matching its bar series.
- **Bar chart**: numeric deltas (replica counts) render through `LazyEChart` (SVG renderer, `CHART_HEIGHT_SM`) — one bar series per cluster, grouped by dimension, bars colored from `CLUSTER_COLORS` by cluster index with rounded tops; axis labels, grid, and tooltip come from the shared `CHART_*` constants. Shown only when at least one numeric delta exists and at least 2 clusters carry numeric values.
- **Non-numeric list**: string deltas (image versions, statuses) render as significance-graded bordered rows (`SIGNIFICANCE_COLORS`), each with the dimension name, a `StatusBadge` for the significance (red `high`, yellow `medium`, gray `low`), and the two clusters' values side by side (`clusterA` in blue, `clusterB` in yellow).
- **AI remediation**: when the insight carries a `remediation` (AI-enriched), a blue "AI Suggestion" box with the text.
- **Detail modal**: "View details" (a hover-revealed chevron link) opens [InsightDetailModal.tsx](../../web/src/components/cards/insights/InsightDetailModal.tsx).

## Logic & Patterns

- **Delta rule** (`detectClusterDeltas`): deployments are grouped by `namespace/name`. A group needs deployments on 2+ clusters; every pair of clusters in the group is then compared on three dimensions — **Image Version** (`high` when both images are set and differ; an unset image on either side is not a delta), **Replica Count** (`high` at >= `DELTA_SIGNIFICANCE_HIGH_PCT` 50% relative difference, `medium` at >= `DELTA_SIGNIFICANCE_MEDIUM_PCT` 20%, else `low`), and **Status** (`high` when either side is `failed`, else `medium` when they differ). The insight id is `cluster-delta:<namespace>/<name>`; severity is `warning` when any delta is `high`, else `info`; `affectedClusters` is every cluster in the group; the category is capped at `MAX_INSIGHTS_PER_CATEGORY = 10` sorted by delta count (most deltas first).
- **Numeric vs non-numeric split** (component): a delta whose both values are numbers feeds the grouped bar chart; a delta with either value a string feeds the significance-graded list. The chart's cluster list (`allClusters`) collects every cluster named in a numeric delta, so the legend and the bar series stay in sync (#6873).
- **Sorting** (`useInsightSort`): severity order is critical, warning, info. The other comparators are affected-cluster count, `detectedAt` time, and title.
- **Registration**: card type `cluster_delta_detector` in [cardRegistry.misc.ts](../../web/src/components/cards/cardRegistry.misc.ts) (`safeLazy` from the `./insights` bundle at line 16, registry entry at line 143, chunk preloader at line 288, `defaultWidths: 6` at line 384); title "Cluster Delta Detector" in [cardTitles.ts](../../web/src/components/cards/cardTitles.ts) (line 350); catalog row in [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) (line 361, visualization `table`); manifest `cardTypes` index **36 of 367** in [card-registry-manifest.json](../../web/src/components/cards/card-registry-manifest.json).

## Notes

- **i18n**: the component uses no `useTranslation` — all labels are English literals (the suite lead, Cross-Cluster Event Correlation, is the same). The sort option labels in `insightSortUtils.ts` are English literals too.
- **Tests**: [insightsClusterFilter.test.tsx](../../web/src/components/cards/insights/__tests__/insightsClusterFilter.test.tsx) (imports the card at line 19; the cluster filter across four Insights cards); `detectClusterDeltas` cases in [analysis.test.ts](../../web/src/lib/insights/__tests__/analysis.test.ts) (lines 125-167: empty input, fewer than 2 clusters, image delta, replica significance, status warning) and the co-located [analysis.test.ts](../../web/src/lib/insights/analysis.test.ts); config suite [cluster-delta-detector.test.ts](../../web/src/config/cards/__tests__/cluster-delta-detector.test.ts).

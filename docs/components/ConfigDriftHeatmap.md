# ConfigDriftHeatmap

## Purpose

Use **Config Drift Heatmap** to see which pairs of clusters run the same workload with a different image or replica count. The card draws a cluster-pair matrix (a `<table>`, not a chart) where each cell counts the drifting workloads between two clusters, and lists the drift insights below it. The one-line catalog description lives in `cardDescriptions.ts` (`config_drift_heatmap` row, line 309): "Cluster-pair matrix showing degree of configuration drift."

The card is card 3 of the [Insights dashboard](../../web/src/config/dashboards/insights.ts) (card ID `config-drift-1`, 6 × 4, second row next to Resource Imbalance, route `/insights`). The component is [ConfigDriftHeatmap.tsx](../../web/src/components/cards/insights/ConfigDriftHeatmap.tsx), a bespoke card, not config-driven.

## Data Sources

The card fetches nothing itself. It reads one slice of the Insights suite's shared client-side engine.

- **Primary hook**: `useMultiClusterInsights()` ([useMultiClusterInsights.ts](../../web/src/hooks/useMultiClusterInsights.ts)) - runs the suite's heuristic detectors (`buildInsights` in [analysis.ts](../../web/src/lib/insights/analysis.ts)) over the clusters from `useClusters` and the cached events, warning events, deployments, and pod issues (`useCachedData`), then groups the result by category. This card reads `insightsByCategory['config-drift']` plus `isLoading`, `isRefreshing`, `isDemoData`, `isFailed`, and `consecutiveFailures`.
- **Detector**: `detectConfigDrift(deployments)` ([analysis.ts](../../web/src/lib/insights/analysis.ts), line 249) - see the drift rule under Logic & Patterns. The category is capped at `MAX_INSIGHTS_PER_CATEGORY = 10` ([constants.ts](../../web/src/lib/insights/constants.ts)): past 10, `limitInsights` keeps the most severe, then those that affect the most clusters.
- **AI enrichment**: `useInsightEnrichment` ([useInsightEnrichment.ts](../../web/src/hooks/useInsightEnrichment.ts)) - when the kc-agent is connected, it posts the insights to the agent's `/insights/enrich` endpoint (and listens for `insights_enriched` messages on a WebSocket) and merges the answers back: the insight's `source` becomes `ai`, it gains `remediation`, `confidence`, and `provider`, its description is replaced, and its severity can be raised but never lowered.
- **Demo mode**: `isDemoData` is true in demo mode, or when the events, deployments, and pod-issue caches are all on their demo fallback. Insights then come from `getDemoInsights()` ([demoData.ts](../../web/src/lib/insights/demoData.ts)), whose single config-drift insight (`demo-config-drift-1`, `default/api-server` across 4 clusters) carries no `driftPairs` and an AI-style remediation.
- **Cluster filter**: `useGlobalFilters()` - `selectedClusters` and `isAllClustersSelected` go to `filterInsightsByCluster` ([insightSortUtils.ts](../../web/src/components/cards/insights/insightSortUtils.ts)), which keeps the insights that affect at least one selected cluster, or all of them when no filter is set.

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | `export function ConfigDriftHeatmap()` takes no props. All data comes from `useMultiClusterInsights` and `useGlobalFilters`. |

Local state: `selectedInsight` (the insight open in the detail modal) and the sort state from `useInsightSort`: `sortBy` (default `severity`), `sortDirection` (default `asc`), and `limit` (default `5`, or `'unlimited'`).

Constants in the component file: `MAX_HEATMAP_CLUSTERS = 12`, `COLUMN_HEADER_MAX_LEN = 8` / `COLUMN_HEADER_TRUNCATE_LEN = 6`, `ROW_LABEL_MAX_LEN = 10` / `ROW_LABEL_TRUNCATE_LEN = 8`, `HIGH_DRIFT_THRESHOLD = 0.7`, `MEDIUM_DRIFT_THRESHOLD = 0.3`.

## UI States

- **Loading**: the card passes `isLoading && !hasData` to `useCardLoadingState` (from [CardDataContext](../../web/src/components/cards/CardDataContext.tsx)) together with `hasAnyData`, `isRefreshing`, `isDemoData`, `isFailed`, and `consecutiveFailures`, so the card wrapper shows the skeleton, refresh animation, demo badge, and failure state. The card does not use the hook's return value.
- **Empty**: when not loading and the filtered config-drift list is empty, a centered `Diff` icon with `configDrift.noDriftDetected` ("No config drift detected") and `configDrift.consistentConfig` ("Shared workloads have consistent configuration").
- **Controls row**: `CardControlsRow` wired to `useInsightSort`, with the sort options Severity, Clusters, Time, and Title (`INSIGHT_SORT_OPTIONS`), a direction toggle, and the item limit.
- **Heatmap**: shown only when at least 2 clusters are left. Rows and columns are the clusters, the diagonal is a neutral `bg-secondary/30` cell, and each other cell shows the drift count for that pair, printed when above 0, with a `title` tooltip of the form `<row> ↔ <col>: <n> drift items`. Column headers longer than 8 characters show the first 6 plus `..`, row labels longer than 10 show the first 8 plus `..`, and both carry the full name in `title`. Cells have a pointer cursor and a hover ring but no click handler.
- **Legend**: four chips, `configDrift.inSync` (green), `configDrift.lowDrift` (orange), `configDrift.medium` (yellow), `configDrift.high` (red).
- **Drift details list**: below a border, capped at `max-h-32` with scrolling. Each row is a `role="button"` with `tabIndex={0}` that opens `InsightDetailModal` on click, Enter, or Space. A row shows `InsightSourceBadge` (an `AI` badge or a heuristic `Zap` badge, plus the confidence when present), a severity `StatusBadge` (yellow for `warning`, blue for anything else), the title, the affected-cluster count, and a chevron on hover. When the insight has a `remediation`, a blue "AI Suggestion" box with the text follows the row.
- **Detail modal**: [InsightDetailModal.tsx](../../web/src/components/cards/insights/InsightDetailModal.tsx), with Overview, Evidence, and Remediation tabs.
- **Demo**: the demo insight lists no pairs, so the card compares all 4 of its clusters. That gives 6 pairs with a count of 1, which is also the matrix maximum, so all 12 off-diagonal cells are red.

## Logic & Patterns

- **Drift rule** (`detectConfigDrift`): deployments are grouped by `namespace/name`. A group with fewer than 2 deployments is skipped. A group is flagged when its deployments use more than one distinct image (empty images ignored) or more than one replica count. Severity is `warning` when the images differ, else `info`. The insight id is `config-drift:<namespace>/<name>` and `relatedResources` holds the workload key.
- **Drift pairs** (`findDriftPairs`, analysis.ts line 235): every pair of deployments in the group that sit on a cluster is compared, and the pair is recorded in `driftPairs` when both images are set and differ, or when the replica counts differ. A deployment with no image only drifts on replicas.
- **Pairs without `driftPairs`**: for an insight that does not list pairs (the demo insight, for example), the card uses `allPairs(affectedClusters)`, every pair of its affected clusters.
- **Matrix build**: the cluster list comes from the sorted and limited insights (the same list the details show, 5 by default), keeps only the clusters in `useGlobalFilters().selectedClusters` (the selected clusters, or every cluster `useClusters` knows when no filter is set; an empty list drops nothing), and is cut to the first 12. Each insight then adds 1 to every pair it names whose two clusters are both in that list. `getPairKey` sorts the two names, so `a ↔ b` and `b ↔ a` share one count.
- **Color thresholds** (`getDriftColor`): `maxDrift` is the largest cell count, at least 1. A count of 0 is green (`bg-green-500/20`). Otherwise the intensity is `count / maxDrift`: above `HIGH_DRIFT_THRESHOLD` (0.7) red (`bg-red-500/30`), above `MEDIUM_DRIFT_THRESHOLD` (0.3) yellow (`bg-yellow-500/25`), else orange (`bg-orange-500/15`). Colors are relative to the busiest pair, not absolute counts.
- **Sorting** (`useInsightSort`): severity order is critical, warning, info. The other comparators are affected-cluster count, `detectedAt` time, and title.
- **Registration**: card type `config_drift_heatmap` in [cardRegistry.misc.ts](../../web/src/components/cards/cardRegistry.misc.ts) (line 141, `safeLazy` from the `./insights` bundle at line 17, `chunkPreloaders` entry at line 280, `defaultWidths: 6` at line 373); title "Config Drift Heatmap" in [cardTitles.ts](../../web/src/components/cards/cardTitles.ts) (line 349); manifest `cardTypes` index **53 of 364** in [card-registry-manifest.json](../../web/src/components/cards/card-registry-manifest.json).

## Notes

- **i18n**: unlike the suite lead (Cross-Cluster Event Correlation, which does not call `useTranslation`), this card uses `useTranslation('cards')` for the `configDrift` block in [en/cards.json](../../web/src/locales/en/cards.json) (line 3296, 6 keys: `noDriftDetected`, `consistentConfig`, `inSync`, `lowDrift`, `medium`, `high`). No other locale carries the block, so they fall back to English (`fallbackLng: 'en'`). Some strings stay as English literals in the component: the cell tooltip ("drift items"), the "clusters" count, the "AI Suggestion" badge, and the row `aria-label`. The sort option labels in `insightSortUtils.ts` are English literals too.
- **The limit shapes the heatmap**: since the matrix is built from the limited list, raising the limit can add clusters and counts to the heatmap, not only rows to the list.
- **Tests**: [ConfigDriftHeatmap.test.tsx](../../web/src/components/cards/insights/__tests__/ConfigDriftHeatmap.test.tsx) (same-config pairs show 0, one count per workload when both image and replicas differ, order-independent counts, an unknown image is not drift, unselected clusters are left out, all pairs when none are listed); [insightsClusterFilter.test.tsx](../../web/src/components/cards/insights/__tests__/insightsClusterFilter.test.tsx) (the cluster filter across four Insights cards, this one included); [lib/insights/\_\_tests\_\_/analysis.test.ts](../../web/src/lib/insights/__tests__/analysis.test.ts) and [lib/insights/analysis.test.ts](../../web/src/lib/insights/analysis.test.ts) (detector cases, including the `config-drift:default/api` id); [analysis.limit.test.ts](../../web/src/lib/insights/analysis.limit.test.ts) (the per-category cap, including the `config-drift:default/image` id).

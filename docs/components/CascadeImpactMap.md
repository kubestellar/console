# CascadeImpactMap

## Purpose

Use **Cascade Impact Map** to see whether an issue in one cluster propagated to others: each insight renders as a left-to-right chain of nodes - the cluster, resource, event, and time of each hop - so a shared root cause reads as one row instead of scattered warnings. The one-line catalog description lives in [cardDescriptions.ts](../../web/src/components/cards/cardDescriptions.ts) (`cascade_impact_map` row, line 311): "Visualizes how issues cascade across clusters over time."

The card is card `cascade-impact-1` of the [Insights dashboard](../../web/src/config/dashboards/insights.ts) (fourth row, 12 × 4, full width, route `/insights`). The component is [CascadeImpactMap.tsx](../../web/src/components/cards/insights/CascadeImpactMap.tsx) (146 lines), a bespoke card; a config-driven entry also exists (`cascade_impact_map` in [cardConfigRegistry.ts](../../web/src/config/cards/cardConfigRegistry.ts) line 445, config [cascade-impact-map.ts](../../web/src/config/cards/cascade-impact-map.ts), config test [cascade-impact-map.test.ts](../../web/src/config/cards/__tests__/cascade-impact-map.test.ts)).

## Data Sources

The card fetches nothing itself. It reads one slice of the Insights suite's shared client-side engine.

- **Primary hook**: `useMultiClusterInsights()` ([useMultiClusterInsights.ts](../../web/src/hooks/useMultiClusterInsights.ts)) - runs the suite's heuristic detectors (`buildInsights` in [analysis.ts](../../web/src/lib/insights/analysis.ts)) over the clusters from `useClusters` and the cached events, warning events, deployments, and pod issues, then groups the result by category. This card reads `insightsByCategory['cascade-impact']` plus `isLoading`, `isRefreshing`, `isDemoData`, `isFailed`, and `consecutiveFailures`.
- **Detector**: `detectCascadeImpact(events)` ([analysis.ts](../../web/src/lib/insights/analysis.ts), line 172) - see the chain rule under Logic & Patterns. Output is capped by recency (`limitInsightsByRecency`), not severity.
- **AI enrichment**: `useInsightEnrichment` ([useInsightEnrichment.ts](../../web/src/hooks/useInsightEnrichment.ts)) - merged at the hook level: when the kc-agent is connected, the suite's insights are posted to the agent's `/insights/enrich` endpoint (and `insights_enriched` WebSocket messages are merged back), so an insight's `source` can become `ai` with `remediation` and `confidence`.
- **Demo mode**: `isDemoData` is true in demo mode or when the suite's caches sit on their demo fallback. Insights then come from `getDemoInsights()` ([demoData.ts](../../web/src/lib/insights/demoData.ts), line 75 onward): `demo-cascade-1` (`source: 'ai'`, confidence 91, provider claude, severity critical), a 3-node chain openshift-prod -> eks-prod-us-east-1 -> gke-staging (FailedMount -> Unhealthy -> CrashLoopBackOff) with a remediation naming the root cause.
- **Cluster filter**: `useGlobalFilters()` - unlike the suite's lead cards this filtering is **inline** in the component, not the shared `filterInsightsByCluster` ([insightSortUtils.ts](../../web/src/components/cards/insights/insightSortUtils.ts)): `selectedClusters.length === 0` means all, otherwise an insight is kept when any of its `affectedClusters` is selected.

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | `export function CascadeImpactMap()` takes no props. All data comes from `useMultiClusterInsights` and `useGlobalFilters`. |

Local state: `modalInsight` (the insight open in the detail modal) and the sort state from `useInsightSort`: `sortBy` (default `severity`), `sortDirection` (default `asc`), and `limit` (default `5`, or `'unlimited'`).

Constants in the component file: `SEVERITY_COLORS` and `SEVERITY_DOT_COLORS` (`critical` red, `warning` yellow, `info` blue) for the chain-node tint and dot.

## UI States

- **Loading**: the card passes `isLoading && !hasData` to `useCardLoadingState` (from [CardDataContext](../../web/src/components/cards/CardDataContext.tsx)) together with `hasAnyData`, `isRefreshing`, `isDemoData`, `isFailed`, and `consecutiveFailures`, so the card wrapper shows the skeleton, refresh animation, demo badge, and failure state. The card does not use the hook's return value.
- **Empty**: when not loading and the filtered cascade list is empty, a centered `Workflow` icon with "No cascade patterns detected" and "Issues are not propagating across clusters" (mirrored in the config's `emptyState`).
- **Controls row**: `CardControlsRow` wired to `useInsightSort`, with the sort options Severity, Clusters, Time, and Title (`INSIGHT_SORT_OPTIONS`), a direction toggle, and the item limit.
- **Insight rows**: each row is `role="button"` with `tabIndex={0}` and an `aria-label`, opening [InsightDetailModal.tsx](../../web/src/components/cards/insights/InsightDetailModal.tsx) on click, Enter, or Space (the suite-wide accessibility pattern). A row shows `InsightSourceBadge` (an `AI` badge or a heuristic `Zap` badge, plus the confidence when present), a severity `StatusBadge` (red for `critical`, yellow otherwise), the title, the description, and a chevron on hover.
- **Cascade chain**: when the insight carries a `chain`, a horizontally scrollable row of nodes joined by `ArrowRight` connectors. Each node is tinted by `SEVERITY_COLORS[link.severity]` with a colored dot, the cluster name, the resource, the event with a yellow `AlertTriangle` icon, and the timestamp formatted `toLocaleTimeString` (hour, minute, second). The demo chain's nodes carry warning, warning, and critical severities.
- **AI remediation**: when an insight carries a `remediation` (AI-enriched), a blue "AI Suggestion" box with the text.

## Logic & Patterns

- **Chain rule** (`detectCascadeImpact`): Warning events with a cluster and `lastSeen` are sorted by time. Each unused event seeds a chain; the seed's window extends with later warnings in **other** clusters within `CASCADE_DETECTION_WINDOW_MS` (15 minutes, [constants.ts](../../web/src/lib/insights/constants.ts) line 6) that are causally related to the seed - `isCausallyRelated` ([helpers.ts](../../web/src/lib/insights/helpers.ts) line 33): the same reason family per `REASON_TO_FAMILY`, or the same workload prefix on the involved objects. A chain needs `MIN_CORRELATED_CLUSTERS` (2) nodes to become an insight (id `cascade-impact:<seed ts>`, severity `critical` at `CRITICAL_CLUSTER_THRESHOLD` 3 chain nodes else `warning`, title "Possible cascade across N clusters", description naming the seed cluster and event and the spread within 15 minutes). Consumed events are marked used, so no event joins two chains.
- **Sorting** (`useInsightSort`): severity order is critical, warning, info. The other comparators are affected-cluster count, `detectedAt` time, and title.
- **Registration**: card type `cascade_impact_map` in [cardRegistry.misc.ts](../../web/src/components/cards/cardRegistry.misc.ts) (component at line 137, chunk preloader at line 282, `defaultWidths: 6` at line 378); title "Cascade Impact Map" in [cardTitles.ts](../../web/src/components/cards/cardTitles.ts) (line 351); catalog row in [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) (line 362, visualization `status`); manifest `cardTypes` index **22 of 367** in [card-registry-manifest.json](../../web/src/components/cards/card-registry-manifest.json).

## Notes

- **i18n**: the component uses no `useTranslation` - all labels are English literals (the same is true of the suite's other cards).
- **Tests**: `detectCascadeImpact` cases in [analysis.test.ts](../../web/src/lib/insights/__tests__/analysis.test.ts) (line 176 onward: fewer than 2 warnings, a same-family chain across clusters within the window, no cascade beyond the window); config suite [cascade-impact-map.test.ts](../../web/src/config/cards/__tests__/cascade-impact-map.test.ts). The card component itself has no render test (it is not imported by `insightsClusterFilter.test.tsx`) - the page records this rather than implying coverage.

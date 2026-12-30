# RestartCorrelationMatrix

## Purpose

Use **Restart Correlation Matrix** for restart-pattern triage: it splits pod restarts into the two patterns that point at different owners - a **horizontal** pattern (the same workload restarting across clusters, likely an application bug) and a **vertical** pattern (many different workloads restarting in one cluster, likely an infrastructure issue). The one-line catalog description lives in [cardDescriptions.ts](../../web/src/components/cards/cardDescriptions.ts) (`restart_correlation_matrix` row, line 315): "Detects horizontal (app bug) vs vertical (infra issue) restart patterns."

The card is card `restart-correlation-1` of the [Insights dashboard](../../web/src/config/dashboards/insights.ts) (third row, 4 × 4, beside Cluster Delta Detector, route `/insights`). The component is [RestartCorrelationMatrix.tsx](../../web/src/components/cards/insights/RestartCorrelationMatrix.tsx) (166 lines), a bespoke card; a config-driven entry also exists (`restart_correlation_matrix` in [cardConfigRegistry.ts](../../web/src/config/cards/cardConfigRegistry.ts) line 450, config [restart-correlation-matrix.ts](../../web/src/config/cards/restart-correlation-matrix.ts), config test [restart-correlation-matrix.test.ts](../../web/src/config/cards/__tests__/restart-correlation-matrix.test.ts)).

## Data Sources

The card fetches nothing itself. It reads one slice of the Insights suite's shared client-side engine.

- **Primary hook**: `useMultiClusterInsights()` ([useMultiClusterInsights.ts](../../web/src/hooks/useMultiClusterInsights.ts)) - runs the suite's heuristic detectors (`buildInsights` in [analysis.ts](../../web/src/lib/insights/analysis.ts)) over the clusters from `useClusters` and the cached events, warning events, deployments, and pod issues, then groups the result by category. This card reads `insightsByCategory['restart-correlation']` plus `isLoading`, `isRefreshing`, `isDemoData`, `isFailed`, and `consecutiveFailures`.
- **Detector**: `detectRestartCorrelation(podIssues)` ([analysis.ts](../../web/src/lib/insights/analysis.ts), line 363) - see the two-pattern rule under Logic & Patterns. The category is capped at `MAX_INSIGHTS_PER_CATEGORY = 10` via `limitInsights` ([constants.ts](../../web/src/lib/insights/constants.ts)).
- **AI enrichment**: `useInsightEnrichment` ([useInsightEnrichment.ts](../../web/src/hooks/useInsightEnrichment.ts)) - merged at the hook level: when the kc-agent is connected, the suite's insights are posted to the agent's `/insights/enrich` endpoint (and `insights_enriched` WebSocket messages are merged back), so an insight's `source` can become `ai` with `remediation` and `confidence`.
- **Demo mode**: `isDemoData` is true in demo mode or when the suite's caches sit on their demo fallback. Insights then come from `getDemoInsights()` ([demoData.ts](../../web/src/lib/insights/demoData.ts), lines 53-64 and 65-74): one app-bug insight (`demo-restart-app-bug`, `ns/api-server` restarting across 3 clusters with 26 total restarts, carrying a remediation) and one infra-issue insight (`demo-restart-infra-issue`, 4 different workloads restarting in `vllm-gpu-cluster`, severity critical, no remediation).
- **Cluster filter**: `useGlobalFilters()` - unlike the suite's other cards this filtering is **inline** in the component, not the shared `filterInsightsByCluster` ([insightSortUtils.ts](../../web/src/components/cards/insights/insightSortUtils.ts)): `selectedClusters.length === 0` means all, otherwise an insight is kept when any of its `affectedClusters` is selected.

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | `export function RestartCorrelationMatrix()` takes no props. All data comes from `useMultiClusterInsights` and `useGlobalFilters`. |

Local state: `modalInsight` (the insight open in the detail modal) and the sort state from `useInsightSort`: `sortBy` (default `severity`), `sortDirection` (default `asc`), and `limit` (default `5`, or `'unlimited'`).

## UI States

- **Loading**: the card passes `isLoading && !hasData` to `useCardLoadingState` (from [CardDataContext](../../web/src/components/cards/CardDataContext.tsx)) together with `hasAnyData`, `isRefreshing`, `isDemoData`, `isFailed`, and `consecutiveFailures`, so the card wrapper shows the skeleton, refresh animation, demo badge, and failure state. The card does not use the hook's return value.
- **Empty**: when not loading and the filtered restart list is empty, a centered `RefreshCcw` icon with "No restart correlations detected" and "Pod restarts are within normal patterns" (mirrored in the config's `emptyState`).
- **Controls row**: `CardControlsRow` wired to `useInsightSort`, with the sort options Severity, Clusters, Time, and Title (`INSIGHT_SORT_OPTIONS`), a direction toggle, and the item limit.
- **Two pattern groups**: insights are split by their id (`app-bug` vs `infra-issue` substring). The Application Bug Pattern group has a yellow `Bug` icon header with "Same workload failing across clusters"; the Infrastructure Issue Pattern group has a red `Server` icon header with "Many workloads failing in one cluster". Rows in the app-bug group sit on yellow-tinted cards, infra rows on red-tinted ones.
- **Insight rows**: each row is `role="button"` with `tabIndex={0}` and an `aria-label`, opening [InsightDetailModal.tsx](../../web/src/components/cards/insights/InsightDetailModal.tsx) on click, Enter, or Space (the suite-wide accessibility pattern). A row shows `InsightSourceBadge` (an `AI` badge or a heuristic `Zap` badge, plus the confidence when present), a severity `StatusBadge` (red for `critical`, yellow otherwise), the title, the description, and a chevron on hover. App-bug rows carry yellow affected-cluster badges; infra rows carry gray related-resource badges (up to 10 resources, from the detector's slice).
- **AI remediation**: when an insight carries a `remediation` (AI-enriched), a blue "AI Suggestion" box with the text.

## Logic & Patterns

- **Two-pattern rule** (`detectRestartCorrelation`): pod issues are kept when `restarts >= RESTART_CORRELATION_THRESHOLD` (3, [constants.ts](../../web/src/lib/insights/constants.ts) line 8) and they carry a cluster; the pod name is stripped to its workload prefix via `workloadFromPodName` ([helpers.ts](../../web/src/lib/insights/helpers.ts) line 26) so the pods of one Deployment or StatefulSet group together, and restarts are summed per workload per cluster. The **app-bug** branch emits one insight per workload present on `APP_BUG_MIN_CLUSTERS` (2) or more clusters (id `restart-correlation:app-bug:<workload>`, severity `critical` past `RESTART_CRITICAL_THRESHOLD` 20 total restarts else `warning`), with `affectedClusters` and `relatedResources: [workload]`. The **infra-issue** branch counts distinct workloads per cluster and emits one insight per cluster with `INFRA_ISSUE_MIN_WORKLOADS` (3) or more (id `restart-correlation:infra-issue:<cluster>`, severity `critical` at `INFRA_CRITICAL_WORKLOADS` 5 else `warning`, `affectedClusters: [cluster]`, up to 10 `relatedResources`).
- **Split by id** (component): `appBugInsights` and `infraInsights` are filtered on the id substring, so the two branches of the detector land in their own visual group.
- **Sorting** (`useInsightSort`): severity order is critical, warning, info. The other comparators are affected-cluster count, `detectedAt` time, and title.
- **Registration**: card type `restart_correlation_matrix` in [cardRegistry.misc.ts](../../web/src/components/cards/cardRegistry.misc.ts) (component at line 214, chunk preloader at line 359, `defaultWidths: 6` at line 444); title "Restart Correlation Matrix" in [cardTitles.ts](../../web/src/components/cards/cardTitles.ts) (line 355); catalog row in [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) (line 366, visualization `table`); manifest `cardTypes` index **296 of 367** in [card-registry-manifest.json](../../web/src/components/cards/card-registry-manifest.json).

## Notes

- **i18n**: the component uses no `useTranslation` - all labels are English literals (the same is true of the suite's other cards).
- **Tests**: `detectRestartCorrelation` cases in [analysis.test.ts](../../web/src/lib/insights/__tests__/analysis.test.ts) (line 296 onward: below threshold, app-bug pattern across clusters, workloads sharing a name prefix not mixed up, StatefulSet pod grouping, infra-issue pattern); config suite [restart-correlation-matrix.test.ts](../../web/src/config/cards/__tests__/restart-correlation-matrix.test.ts). The card component itself has no render test (it is not imported by `insightsClusterFilter.test.tsx`) - the page records this rather than implying coverage.

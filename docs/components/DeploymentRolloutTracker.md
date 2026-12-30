# DeploymentRolloutTracker

## Purpose

Use **Deployment Rollout Tracker** to watch a workload's rollout across the fleet during a version change: which clusters already run the newest image, which are still pending, and which failed - as a per-cluster progress bar list, a bar chart, and a summary insight in one card. The one-line catalog description lives in [cardDescriptions.ts](../../web/src/components/cards/cardDescriptions.ts) (`deployment_rollout_tracker` row, line 316): "Tracks deployment rollout progress across clusters."

The card is card `rollout-tracker-1` of the [Insights dashboard](../../web/src/config/dashboards/insights.ts) (fifth row, 8 × 4, route `/insights`). The component is [DeploymentRolloutTracker.tsx](../../web/src/components/cards/insights/DeploymentRolloutTracker.tsx) (248 lines), a bespoke card; a config-driven entry also exists (`deployment_rollout_tracker` in [cardConfigRegistry.ts](../../web/src/config/cards/cardConfigRegistry.ts) line 451, config [deployment-rollout-tracker.ts](../../web/src/config/cards/deployment-rollout-tracker.ts), config test [deployment-rollout-tracker.test.ts](../../web/src/config/cards/__tests__/deployment-rollout-tracker.test.ts)).

## Data Sources

The card fetches nothing itself. It reads one slice of the Insights suite's shared client-side engine.

- **Primary hook**: `useMultiClusterInsights()` ([useMultiClusterInsights.ts](../../web/src/hooks/useMultiClusterInsights.ts)) - runs the suite's heuristic detectors (`buildInsights` in [analysis.ts](../../web/src/lib/insights/analysis.ts)) over the clusters from `useClusters` and the cached events, warning events, deployments, and pod issues, then groups the result by category. This card reads `insightsByCategory['rollout-tracker']` plus `isLoading`, `isRefreshing`, `isDemoData`, `isFailed`, and `consecutiveFailures`.
- **Detector**: `trackRolloutProgress(deployments)` ([analysis.ts](../../web/src/lib/insights/analysis.ts), line 433) - see the rollout rule under Logic & Patterns. The category is capped at `MAX_INSIGHTS_PER_CATEGORY = 10` via `limitInsights` ([constants.ts](../../web/src/lib/insights/constants.ts)).
- **AI enrichment**: `useInsightEnrichment` ([useInsightEnrichment.ts](../../web/src/hooks/useInsightEnrichment.ts)) - merged at the hook level: when the kc-agent is connected, the suite's insights are posted to the agent's `/insights/enrich` endpoint (and `insights_enriched` WebSocket messages are merged back), so an insight's `source` can become `ai` with `remediation` and `confidence`.
- **Demo state (unique among Insights cards)**: beside the engine's `isDemoData`, the card ORs `useCardDemoState({ requires: 'backend' })`'s `showDemoBadge` into the demo flag it reports to `useCardLoadingState` ([CardDataContext](../../web/src/components/cards/CardDataContext.tsx)) - the `requires: 'backend'` branch of the centralized demo decision, so the badge also appears when the backend API is the unavailable half. Demo insights come from `getDemoInsights()` ([demoData.ts](../../web/src/lib/insights/demoData.ts), line 122 onward): `demo-rollout-1`, "3/5 clusters on api-server:v2.1.0. 1 pending, 1 failed.", with the full per-cluster `_progress`/`_status` metrics map.
- **Cluster filter**: `useGlobalFilters()` - like the suite's other non-lead cards this filtering is **inline** in the component, not the shared `filterInsightsByCluster` ([insightSortUtils.ts](../../web/src/components/cards/insights/insightSortUtils.ts)): `selectedClusters.length === 0` means all, otherwise an insight is kept when any of its `affectedClusters` is selected.

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | `export function DeploymentRolloutTracker()` takes no props. All data comes from `useMultiClusterInsights` and `useGlobalFilters`. |

Local state: `selectedRollout` (the chip index, default 0), `modalInsight` (the insight open in the detail modal), and the sort state from `useInsightSort`: `sortBy` (default `severity`), `sortDirection` (default `asc`), and `limit` (default `5`, or `'unlimited'`).

Constants in the component file: `GRID_*` pixel margins for the chart grid, the per-status colors `COMPLETE_COLOR` green, `PROGRESS_COLOR` blue, `FAILED_COLOR` red, `PENDING_COLOR` gray (raw chart/SVG values, each carrying an `ai-quality-ignore` marker), and `FULL_PROGRESS_PCT = 100`.

## UI States

- **Loading**: the card passes `isLoading && !hasData` to `useCardLoadingState` together with `hasAnyData`, `isRefreshing`, `isDemoData: showDemoBadge || isDemoData` (see Data Sources), `isFailed`, and `consecutiveFailures`, so the card wrapper shows the skeleton, refresh animation, demo badge, and failure state.
- **Empty**: when not loading and the filtered rollout list is empty, a centered `Rocket` icon with "No active rollouts detected" and "All deployments are at consistent versions" (mirrored in the config's `emptyState`).
- **Controls row**: `CardControlsRow` wired to `useInsightSort`, with the sort options Severity, Clusters, Time, and Title (`INSIGHT_SORT_OPTIONS`), a direction toggle, and the item limit.
- **Rollout selector**: when more than one insight is in the limited list, a row of chips (labeled by the first `relatedResources` entry or the title) switches `selectedRollout`; the selected chip is blue-tinted.
- **Selected insight header**: `InsightSourceBadge` (an `AI` badge or a heuristic `Zap` badge, plus the confidence when present), a severity `StatusBadge` (red for `critical`, yellow for `warning`, blue otherwise), the title, and the description.
- **Per-cluster progress list**: one row per affected cluster with a status icon (`CheckCircle2` green complete, `AlertTriangle` red failed, `Clock` gray pending, `Rocket` blue in-progress), the cluster name, a progress bar tinted by `getProgressColor(status)`, and a right-aligned percent.
- **Bar chart**: the same per-cluster progress as a horizontal bar chart (h-32, `LazyEChart`, SVG renderer) with bars colored by `getProgressColor`, a fixed 0-100 X axis with `%` labels, and Y labels from the cluster names; grid, tick, and tooltip styling come from the shared `CHART_*` constants ([ui.ts](../../web/src/lib/constants/ui.ts)).
- **AI remediation and details**: when the insight carries a `remediation` (AI-enriched), a blue "AI Suggestion" box with the text; a "View details" link opens [InsightDetailModal.tsx](../../web/src/components/cards/insights/InsightDetailModal.tsx).

## Logic & Patterns

- **Rollout rule** (`trackRolloutProgress`): deployments are grouped by `namespace/name`; a group needs deployments on 2+ clusters and 2+ distinct images to qualify. The newest image is picked by a semver tag parse of the image reference (registry, port, and digest dropped; the tag's `v1.2.3` parsed to a number array and compared), falling back to a reverse string sort when no image parses. Per cluster the `metrics` map carries `<cluster>_progress` (0-100, the share of replicas that run the new image **and** are ready - during a rolling update `updatedReplicas` limits the count, so old-but-ready pods do not read as progress) and `<cluster>_status` (`ROLLOUT_STATUS_*` 0-3: pending, in-progress, complete, failed; a failed deployment reads 0 progress and failed status regardless of its image). The top-level metrics also carry `completed`/`pending`/`failed`/`total` counts. Severity is `warning` when any cluster failed, else `info`; id `rollout-tracker:<namespace>/<name>`.
- **Status derivation** (component): a cluster's status label comes from its `_status` metric when present (`['pending', 'in-progress', 'complete', 'failed']` indexed by the 0-3 value), else falls back to the progress percent (100 complete, above 0 in-progress, else pending).
- **Sorting** (`useInsightSort`): severity order is critical, warning, info. The other comparators are affected-cluster count, `detectedAt` time, and title.
- **Registration**: card type `deployment_rollout_tracker` in [cardRegistry.misc.ts](../../web/src/components/cards/cardRegistry.misc.ts) (component at line 151, chunk preloader at line 296, `defaultWidths: 6` at line 391); title "Deployment Rollout Tracker" in [cardTitles.ts](../../web/src/components/cards/cardTitles.ts) (line 356); catalog row in [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) (line 367, visualization `status`); manifest `cardTypes` index **82 of 367** in [card-registry-manifest.json](../../web/src/components/cards/card-registry-manifest.json).

## Notes

- **i18n**: the component uses no `useTranslation` - all labels are English literals (the same is true of the suite's other cards).
- **Tests**: `trackRolloutProgress` cases in [analysis.test.ts](../../web/src/lib/insights/__tests__/analysis.test.ts) (line 349 onward: empty input, single-cluster workload, image-difference rollout with completed/pending counts, warning severity when a cluster failed); config suite [deployment-rollout-tracker.test.ts](../../web/src/config/cards/__tests__/deployment-rollout-tracker.test.ts). The card component itself has no render test (it is not imported by `insightsClusterFilter.test.tsx`) - the page records this rather than implying coverage.

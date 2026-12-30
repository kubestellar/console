# CrossClusterEventCorrelation

## Purpose

Use **Cross-Cluster Event Correlation** to see when warning events fired across multiple clusters at the same time - the lead card of the [Insights dashboard](../../web/src/config/dashboards/insights.ts) (card ID `event-correlation-1`, 12 × 4, the dashboard's first card, route `/insights`, dashboard name "Insights", 30s auto-refresh per `DASHBOARD_DEFAULT_REFRESH_INTERVAL_MS` in [constants.ts](../../web/src/config/dashboards/constants.ts)). It answers the question single-cluster dashboards cannot: "did these clusters have a shared problem, or independent ones?" The one-line catalog description lives in [cardDescriptions.ts](../../web/src/components/cards/cardDescriptions.ts) (`cross_cluster_event_correlation` row, "Unified timeline showing correlated warning events across multiple clusters.").

The Insights dashboard as a whole is the product's client-side cross-cluster pattern-detection surface; this is its only timeline chart and its top full-width row.

## Data Sources

- **Insights**: [`useMultiClusterInsights()`](../../web/src/hooks/useMultiClusterInsights.ts) - the correlation engine, a client-side hook that runs 7 heuristic algorithms over cached data (the event-correlation detector below); the card reads `insightsByCategory['event-correlation']`, plus the shared `isLoading`/`isRefreshing`/`isDemoData`/`isFailed`/`consecutiveFailures` loading-state inputs. When the kc-agent is connected, insights are enriched with AI explanations and remediation suggestions through [useInsightEnrichment](../../web/src/hooks/useInsightEnrichment.ts) (a debounced POST to the agent's `/insights/enrich` endpoint, module-level singleton state; a disconnected agent degrades to heuristic-only with no error UI).
- **The detector** ([`detectEventCorrelations`](../../web/src/lib/insights/analysis.ts)): takes the cached cluster events, keeps only `Warning` events with a cluster and `lastSeen`, sorts by time, and walks event-anchored windows of `EVENT_CORRELATION_WINDOW_MS` (5 minutes) - the window starts at an event, not a fixed clock boundary, "so that two warnings seconds apart are matched wherever they fall". A window whose distinct clusters are fewer than `MIN_CORRELATED_CLUSTERS = 2` is skipped (the start pointer advances by one so a later event can still match); a matching window becomes one insight titled "N clusters had simultaneous warnings" with `severity: 'critical'` at `CRITICAL_CLUSTER_THRESHOLD` affected clusters else `'warning'`, the joined reason strings in the description, up to 5 deduplicated `relatedResources`, and an id bucketed to the window so it does not churn per timestamp. Output is capped by recency (`limitInsightsByRecency`).
- **Timeline chart**: [`useCachedWarningEvents()`](../../web/src/hooks/useCachedData.ts) - the card's own second data source. It buckets the same warning events into 2-minute buckets (`TIMELINE_BUCKET_MS`), keeps the last `MAX_TIMELINE_BUCKETS = 30` (one hour), and renders one stacked smooth line+area series per cluster in `CROSS_CLUSTER_EVENT_PALETTE` colors through [LazyEChart](../../web/src/components/charts/LazyEChart.tsx) (SVG renderer, `notMerge`).
- **Cluster filter**: `useGlobalFilters()` - `filterInsightsByCluster(insights, selectedClusters, isAllClustersSelected)` narrows the insight list and the chart data to the selected clusters (an empty selection means all).
- **Provider priority**: cached warning events (both halves read the same cache) → the client-side detector → optional agent AI enrichment on top; demo mode swaps the insight set for the engine's demo insights.

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The component takes no props. |

The card has a hybrid identity: a declarative config entry exists ([cross-cluster-event-correlation.ts](../../web/src/config/cards/cross-cluster-event-correlation.ts), `content.type: 'custom'`, `dataSource.hook: 'useMultiClusterInsights'`, `defaultWidth: 12`, `isLive: true`), but the dashboard places the component directly, so the config is not the rendering path. There is no search and no pagination; sorting and limit come from the shared insight controls.

## UI States

- **Empty**: when not loading, the raw correlation list is empty and the chart has no buckets - a centered `Activity` icon with "No cross-cluster event correlations detected" and "Warning events are isolated to individual clusters".
- **Controls**: `CardControlsRow` with the shared insight sort options (`INSIGHT_SORT_OPTIONS`: Severity, Clusters, Time, Title via [insightSortUtils.ts](../../web/src/components/cards/insights/insightSortUtils.ts)), sort direction, and the limit selector; `useInsightSort` holds the state.
- **Timeline chart**: the stacked per-cluster warning-event chart (h-40) with axis-only grid lines, a dashed split line, and an axis-trigger tooltip; rendered only when bucket data exists.
- **Legend**: one color swatch per cluster in the chart.
- **Detected Correlations**: one row per correlation insight - `InsightSourceBadge` (source + confidence), a severity `StatusBadge` (red for critical, yellow otherwise), the title, the description, and a blue "AI Suggestion" remediation block when the enrichment provided one. Each row is `role="button"` with `tabIndex={0}`, an `aria-label`, and Enter/Space handlers (the suite-wide accessibility pattern), and opens the shared `InsightDetailModal` on click.
- **Loading states**: `useCardLoadingState({ isLoading: isLoading && !hasData, ... })` where `hasData` is correlation insights OR warning events present - the card keeps its content while refreshing.

## Logic & Patterns

- **Two views of one cache**: the chart and the insight list are independent derivations over the same cached warning events - the chart shows per-cluster volume over time, the list shows the detector's cross-cluster windows. A burst visible in the chart does not necessarily produce a listed correlation (it needs two clusters within 5 minutes).
- **Array safety**: every list access is guarded (`(warningEvents || [])`, `(correlationInsights || [])`, `(clusterNames || [])`), the codebase-wide rule.
- **i18n**: all of the card's strings are English inline literals (the empty state, the "Detected Correlations" label, the aria-labels); unlike most cards it does not call `t()` at all.
- **Registration**: card type `cross_cluster_event_correlation` in [cardRegistry.misc.ts](../../web/src/components/cards/cardRegistry.misc.ts) (line 145, `safeLazy` import from the `./insights` bundle at line 284, `defaultWidths: 6` at line 377); title "Cross-Cluster Event Correlation" in [cardTitles.ts](../../web/src/components/cards/cardTitles.ts) (line 346); manifest `cardTypes` index **71 of 364** in [card-registry-manifest.json](../../web/src/components/cards/card-registry-manifest.json).

## Notes

- **i18n gap (finding, do not fix here)**: every user-visible string in this card is an untranslated English literal - the suite's other cards route through `t()`. Filling the locale block is separate work.
- **No direct test file**: the card has no `CrossClusterEventCorrelation.test.tsx`; the detector itself is tested in [analysis.test.ts](../../web/src/lib/insights/analysis.test.ts) and [analysis.limit.test.ts](../../web/src/lib/insights/analysis.limit.test.ts), the sort/filter utils in [insightSortUtils.test.ts](../../web/src/components/cards/insights/insightSortUtils.test.ts) and [insightsClusterFilter.test.tsx](../../web/src/components/cards/insights/__tests__/insightsClusterFilter.test.tsx), but the component's render paths (chart bucketing, empty state, modal open) are uncovered.
- **"AI Suggestion" is agent-sourced, not model-in-card**: the remediation text comes from the enrichment hook's agent call when connected; the heuristic detector alone produces insights without remediation.

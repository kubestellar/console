# ResourceUtilization

## Purpose
Horizontal bar chart that ranks benchmark experiments on one metric at one request rate, and marks the best. The heading inside the card is "Experiment Comparison".

## Data Sources
- **Primary hook**: `useCachedBenchmarkReports` (`web/src/hooks/useBenchmarkData.ts`), shared with the other llm-d Benchmarks cards. Streamed reports from `GET /api/benchmarks/reports/stream` win when present; otherwise the cache fetcher calls `GET /api/benchmarks/reports` (cache key `benchmark-reports`, hourly refresh). `demoWhenEmpty` is `false`, so an empty live response stays empty instead of switching to demo data (#3328).
- **Grouping**: `groupByExperiment` and `getFilterOptions` (`web/src/lib/llmd/benchmarkDataUtils.ts`).
- **Card state reporting**: `useReportCardDataState` (`web/src/components/cards/CardDataContext`).
- **Provider priority**: SSE stream → REST (`/api/benchmarks/reports`) → demo reports.

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The component takes no props. The tab and filters are local state and reset when the card remounts. |

## UI States
- **Loading / failed / demo**: handled by `CardWrapper` from the reported state.
- **Empty**: "No data for QPS …", for example after choosing a category that was not tested at the selected request rate.
- **Filters**: experiment category and request rate. The default, "Peak QPS", is the highest rate any experiment in the category was tested at.
- **Tabs**: Throughput (default, tokens per second), TTFT p50, TPOT p50, and p99 Latency (milliseconds).
- **Best marker**: a badge with the best experiment's name and value, plus a star and a gold border on its bar.
- **Freshness**: an inline `RefreshIndicator` shows the last update time.

## Logic & Patterns
- **Ranking**: highest first for throughput, lowest first for the latency metrics.
- **Grouping and averaging**: the same as [LatencyBreakdown](LatencyBreakdown.md), without the sequence length filters, so each bar averages every sequence length tested at that rate.
- **Registration**: card type `resource_utilization` in `web/src/components/cards/cardRegistry.aiml.ts` (lazy-loaded, default width 12). Placed by the llm-d Benchmarks dashboard (`web/src/config/dashboards/llmd-benchmarks.ts`, route `/llm-d-benchmarks`) as `bench-resource-1` (12 × 4).

## Notes (Optional)
- **No resource metrics**: despite the title, the card shows throughput and latency, not GPU, memory, or power use. GPU utilization and power for one run are on the [BenchmarkHero](BenchmarkHero.md) card.
- **Bars can be missing at Peak QPS**: only experiments tested at exactly that rate are shown. If one experiment was tested at a higher rate than the rest, its bar appears alone.
- **Missing latency can rank first**: a report without the selected latency counts as 0 ms, which sorts as the best.
- **The legend does not match the bar colors**: it lists the config types (`standalone`, `disaggregated`, `scheduling`), but bars are colored per experiment. The tooltip shows each bar's config type.
- **Demo data has no variant names**: demo experiments have an empty name, and each demo run has its own request rate. The default view is therefore a single unlabeled bar with no "Best" badge.
- **Tests**: `web/src/lib/llmd/__tests__/benchmarkDataUtils.test.ts` (grouping) and `web/src/components/cards/llmd/__tests__/ResourceUtilization.test.tsx`.

# ThroughputComparison

## Purpose
Line chart of output throughput against request rate, one line per benchmark experiment. Operators use it to see how far each serving configuration scales before throughput levels off. The chart heading is "Throughput Scaling", and its one-line product description is the `throughput_comparison` row in `web/src/components/cards/cardDescriptions.ts`.

## Data Sources
- **Primary hook**: `useCachedBenchmarkReports` (`web/src/hooks/useBenchmarkData.ts`), shared with the other llm-d Benchmarks cards. Streamed reports from `GET /api/benchmarks/reports/stream` win when present; otherwise the cache fetcher calls `GET /api/benchmarks/reports` (cache key `benchmark-reports`, hourly refresh). `demoWhenEmpty` is `false`, so an empty live response stays empty instead of switching to demo data (#3328).
- **Grouping**: `groupByExperiment` and `getFilterOptions` (`web/src/lib/llmd/benchmarkDataUtils.ts`).
- **Card state reporting**: `useCardLoadingState` (`web/src/components/cards/CardDataContext`).
- **Provider priority**: SSE stream → REST (`/api/benchmarks/reports`) → demo reports.

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The component takes no props. Filters are local state and reset when the card remounts. |

## UI States
- **Loading / failed / demo**: handled by `CardWrapper` from the reported state.
- **Empty**: "No data available for selected filters".
- **Filters**: experiment category, input sequence length (ISL), and output sequence length (OSL).
- **Peak badge**: the highest throughput of any experiment under the current filters, in tokens per second. It does not name the experiment.
- **Tooltip**: every experiment's throughput at that request rate, highest first.

## Logic & Patterns
- **Metric**: the mean output token rate of each run.
- **Grouping, averaging, and line names**: the same as [LatencyBreakdown](LatencyBreakdown.md). Reports are grouped by experiment ID, and reports with the same request rate are averaged.
- **Registration**: card type `throughput_comparison` in `web/src/components/cards/cardRegistry.aiml.ts` (lazy-loaded, default width 12). Placed by the llm-d Benchmarks dashboard (`web/src/config/dashboards/llmd-benchmarks.ts`, route `/llm-d-benchmarks`) as `bench-throughput-1` (12 × 4).

## Notes (Optional)
- **Totals, not per GPU**: throughput is for the whole run. The [HardwareLeaderboard](HardwareLeaderboard.md) and [ParetoFrontier](ParetoFrontier.md) cards divide by the number of GPUs, so their figures differ for multi-GPU runs.
- **Peak is an average**: the badge uses the averaged points, so a single run can be higher.
- **Shared with LatencyBreakdown**: the X axis spacing, name collisions, and unnamed demo experiments described in its [notes](LatencyBreakdown.md#notes-optional) apply here too.
- **Tests**: `web/src/lib/llmd/__tests__/benchmarkDataUtils.test.ts` (grouping) and `web/src/components/cards/llmd/__tests__/ThroughputComparison.test.tsx`.

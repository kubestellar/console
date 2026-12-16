# PerformanceTimeline

## Purpose
Heatmap of benchmark performance by sequence length: input length (ISL) across, output length (OSL) down. Operators use it to see which request sizes a deployment handles well. The heading inside the card is "Sequence Length Impact".

## Data Sources
- **Primary hook**: `useCachedBenchmarkReports` (`web/src/hooks/useBenchmarkData.ts`), shared with the other llm-d Benchmarks cards. Streamed reports from `GET /api/benchmarks/reports/stream` win when present; otherwise the cache fetcher calls `GET /api/benchmarks/reports` (cache key `benchmark-reports`, hourly refresh). `demoWhenEmpty` is `false`, so an empty live response stays empty instead of switching to demo data (#3328).
- **Report details**: `extractExperimentMeta` and `getFilterOptions` (`web/src/lib/llmd/benchmarkDataUtils.ts`).
- **Card state reporting**: `useReportCardDataState` (`web/src/components/cards/CardDataContext`).
- **Provider priority**: SSE stream → REST (`/api/benchmarks/reports`) → demo reports.

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The component takes no props. The tab and filters are local state and reset when the card remounts. |

## UI States
- **Loading / failed / demo**: handled by `CardWrapper` from the reported state.
- **Empty**: "No data for selected filters".
- **Filters**: experiment category and request rate (QPS).
- **Tabs**: Throughput (default, tokens per second), TTFT p50, TPOT p50, and p99 Latency (milliseconds).
- **Cells**: the average value for that ISL and OSL, or a dash when no report has the combination. Hovering a cell shows the value and how many reports were averaged.

## Logic & Patterns
- **Cell value**: the plain average over every matching report. With the default filters this mixes models, hardware, and serving configurations.
- **Colors**: each value is placed between the lowest and highest cell on screen. Green is the best end, yellow the middle, and red the worst. For latency, lower is better. When all cells are equal, they share one neutral color.
- **Excluded reports**: those with no ISL or OSL.
- **Registration**: card type `performance_timeline` in `web/src/components/cards/cardRegistry.aiml.ts` (lazy-loaded, default width 12). Placed by the llm-d Benchmarks dashboard (`web/src/config/dashboards/llmd-benchmarks.ts`, route `/llm-d-benchmarks`) as `bench-timeline-1` (12 × 5).

## Notes (Optional)
- **Not a timeline**: despite the title, and the `performance_timeline` text in `cardDescriptions.ts`, the card has no time axis and no regression detection.
- **The legend matches the cells on every tab** (fixed in #25953): red is always the worst end and green the best, with "Low"/"High" on the Throughput tab and "Worst"/"Best" on the latency tabs. Before that fix the latency labels were swapped.
- **Colors are relative**: they compare the cells on screen, so a small difference can still span green to red, and changing a filter can change a cell's color.
- **Missing values count as 0**: a report without the selected metric is averaged in as 0.
- **Tests**: `web/src/lib/llmd/__tests__/benchmarkDataUtils.test.ts` (report details) and `web/src/components/cards/llmd/__tests__/PerformanceTimeline.test.tsx`.

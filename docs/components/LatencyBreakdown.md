# LatencyBreakdown

## Purpose
Line chart of latency against request rate, one line per benchmark experiment. Operators use it to see how quickly latency rises as load increases, and which serving configuration holds up best. The chart heading is "Latency Under Load".

## Data Sources
- **Primary hook**: `useCachedBenchmarkReports` (`web/src/hooks/useBenchmarkData.ts`), shared with the other llm-d Benchmarks cards. Streamed reports from `GET /api/benchmarks/reports/stream` win when present; otherwise the cache fetcher calls `GET /api/benchmarks/reports` (cache key `benchmark-reports`, hourly refresh). `demoWhenEmpty` is `false`, so an empty live response stays empty instead of switching to demo data (#3328).
- **Grouping**: `groupByExperiment` and `getFilterOptions` (`web/src/lib/llmd/benchmarkDataUtils.ts`).
- **Card state reporting**: `useCardLoadingState` (`web/src/components/cards/CardDataContext`).
- **Provider priority**: SSE stream → REST (`/api/benchmarks/reports`) → demo reports.

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The component takes no props. The tab and filters are local state and reset when the card remounts. |

## UI States
- **Loading / failed / demo**: handled by `CardWrapper` from the reported state.
- **Render errors**: caught by `DynamicCardErrorBoundary` (`cardId="LatencyBreakdown"`).
- **Empty**: "No data available for selected filters".
- **Filters**: experiment category, input sequence length (ISL), and output sequence length (OSL).
- **Tabs**: TTFT p50 (default), TPOT p50, p99 Latency, ITL p50, and Request p50, all in milliseconds.
- **Warning badge**: names the experiment whose latency grows most between its lowest and highest request rate, when that growth is above 50%. It follows the selected tab.
- **SLA line**: a dashed line at 100 ms on the TTFT tab and 5,000 ms on the p99 tab. It appears only when some value is above half the limit. Both limits are constants in the component.

## Logic & Patterns
- **Grouping**: an experiment is the report's experiment ID (`run.eid`), split at the first `/` into a category and a variant. Reports with no request rate, ISL, or OSL are dropped.
- **Averaging**: within an experiment, reports with the same request rate are averaged into one point. Use the ISL and OSL filters to avoid averaging different sequence lengths.
- **Line names**: the variant, shortened. For example, `setup_standalone_` variants become `Standalone …` and `setup_modelservice_` variants become `PD …`. An experiment ID without a `/` is used whole.
- **Gaps**: lines connect across request rates that an experiment did not test (`connectNulls`).
- **Registration**: card type `latency_breakdown` in `web/src/components/cards/cardRegistry.aiml.ts` (lazy-loaded, default width 12). Placed by the llm-d Benchmarks dashboard (`web/src/config/dashboards/llmd-benchmarks.ts`, route `/llm-d-benchmarks`) as `bench-latency-1` (12 × 4).

## Notes (Optional)
- **No breakdown by stage**: the `latency_breakdown` text in `cardDescriptions.ts` mentions prefill, decode, and network stages. The card shows the five metrics above and has no per-stage split.
- **Even spacing on the X axis**: request rates are categories, so the distance between two points does not reflect the difference in rate.
- **Missing values count as 0**: a report without the selected metric is averaged in as 0 ms, which pulls the line down.
- **Lines with the same name overwrite each other**: values are stored by the short variant name, so two experiments from different categories that share a name collide. Pick one category to separate them.
- **Demo lines are almost flat**: the demo reports cover three setups (`llm-d-scheduler`, `prefill-decode`, and `standalone`) at 10, 20, and 30 QPS, but the generated latency does not depend on the request rate. Each rate also belongs to one sequence length, so an ISL or OSL filter leaves only one or two points per line.
- **Tests**: `web/src/lib/llmd/__tests__/benchmarkDataUtils.test.ts` (grouping) and `web/src/components/cards/llmd/__tests__/LatencyBreakdown.test.tsx`.

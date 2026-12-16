# BenchmarkHero

## Purpose
Headline summary of one llm-d benchmark run: its model, hardware, and serving configuration, four key metrics, and how they compare with a standalone (plain vLLM) run. It also holds the time range selector for all the llm-d Benchmarks cards. The card is titled "Latest Benchmark" (`cardTitles.ts`); its one-line product description is the `benchmark_hero` row in `web/src/components/cards/cardDescriptions.ts`.

## Data Sources
- **Primary hook**: `useCachedBenchmarkReports` (`web/src/hooks/useBenchmarkData.ts`), shared with the other llm-d Benchmarks cards. Streamed reports from `GET /api/benchmarks/reports/stream` win when present; otherwise the cache fetcher calls `GET /api/benchmarks/reports` (cache key `benchmark-reports`, hourly refresh). `demoWhenEmpty` is `false`, so an empty live response stays empty instead of switching to demo data (#3328).
- **Time range**: `resetBenchmarkStream` from the same file clears the streamed reports and reconnects with a new `since` value.
- **Card state reporting**: `useCardLoadingState` (`web/src/components/cards/CardDataContext`).
- **Provider priority**: SSE stream → REST (`/api/benchmarks/reports`) → demo reports.

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The component takes no props. |

## UI States
- **Loading / failed / demo**: handled by `CardWrapper` from the reported state.
- **Empty**: "No benchmark data available", with no time range selector.
- **Top row**: model, hardware, a config badge (`standalone`, `scheduling`, or `disaggregated`, colored from `CONFIG_COLORS`), then the engine tool and version, start date, and duration.
- **Time range**: 30, 60, 90, or 120 days, All time (the default), or Custom, which opens a days field with a Go button.
- **Metric tiles**: Output Throughput, TTFT p50, TPOT p50, and request latency p50, each with a change figure when there is a value to compare with.
- **Bottom strip**: request total, failures (red above zero), GPU utilization, power draw, and GPU count.

## Logic & Patterns
- **Which run is shown**: among runs with a `prefill` stack component, the one with the highest mean output token rate. If there are none, the first report.
- **Comparison run**: the first other report with the same model and accelerator whose engine tool is `vllm`.
- **Change figures**: percent difference from the comparison run. The sign is not shown: green with an up arrow means better, red with a down arrow means worse or unchanged. For the three latency metrics, lower is better. A metric that is missing from either run has no change figure.
- **Config badge**: `standalone` when a stack component has the `replica` role or the experiment ID contains `standalone`; otherwise `disaggregated` when there is a `prefill` role or the ID contains `modelservice`; otherwise `scheduling`.
- **GPU figures**: the first sample of the first metric whose name contains `gpu_util` or `gpu_power`. A missing metric shows 0.
- **Registration**: card type `benchmark_hero` in `web/src/components/cards/cardRegistry.aiml.ts` (lazy-loaded, default width 12). Placed by the llm-d Benchmarks dashboard (`web/src/config/dashboards/llmd-benchmarks.ts`, route `/llm-d-benchmarks`) as `bench-hero-1` (12 × 3).

## Notes (Optional)
- **"Latest" is the fastest run, not the newest**: the run is picked by throughput, and its date is not considered. Use the time range to limit the choice to recent runs.
- **The time range affects every benchmark card**: they share one stream, so changing it here reloads the data for all of them.
- **The comparison can mix workloads**: the comparison run is matched on model and hardware only, not on sequence length or request rate.
- **No comparison run**: the change figures are hidden.
- **Tests**: `web/src/components/cards/llmd/__tests__/BenchmarkHero.test.tsx`.

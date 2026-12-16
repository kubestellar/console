# HardwareLeaderboard

## Purpose
Sortable ranking of llm-d benchmark runs. Each row is one run, with its hardware, model, serving configuration, throughput per GPU, latency figures, a combined score, and the throughput gain over a standalone (plain vLLM) run on the same hardware and model. Operators use it to compare accelerators and to see whether llm-d scheduling or prefill/decode disaggregation pays off. The one-line product description is the `hardware_leaderboard` row in `web/src/components/cards/cardDescriptions.ts`.

## Data Sources
- **Primary hook**: `useCachedBenchmarkReports` (`web/src/hooks/useBenchmarkData.ts`), shared with the other llm-d Benchmarks cards. Streamed reports from `GET /api/benchmarks/reports/stream` win when present; otherwise the cache fetcher calls `GET /api/benchmarks/reports` (cache key `benchmark-reports`, hourly refresh). `demoWhenEmpty` is `false`, so an empty live response stays empty instead of switching to demo data (#3328).
- **Card state reporting**: `useReportCardDataState` (`web/src/components/cards/CardDataContext`) forwards the demo, failure, loading, refresh, and last-updated state to `CardWrapper`.
- **Row building**: `generateLeaderboardRows` (`web/src/lib/llmd/benchmarkMockData.pareto.ts`) runs on the points from `extractParetoPoints`, the same extraction the [ParetoFrontier](ParetoFrontier.md) card uses. Reports with no inference engine, no aggregate results, or zero throughput are dropped. Despite the `benchmarkMockData` file name, live reports go through this code too.
- **Provider priority**: SSE stream → REST (`/api/benchmarks/reports`) → demo reports.

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The component takes no props. Sort, search, and model filter are local state and reset when the card remounts. |

## UI States
- **Loading / failed / demo**: handled by `CardWrapper` from the reported state.
- **Empty**: there is no separate message. With no rows (no reports, or a search with no match) the card shows "0 configs" and the table header only.
- **Header**: the row count, a search box, a sort menu with a direction button, and a model dropdown ("All Models" plus each model in the data).
- **Config badge**: `standalone` (amber), `scheduling` (blue), or `disaggregated` (green), from `CONFIG_COLORS`. Rows that are not `standalone` also get a faint blue background.
- **Score color**: green from 70, yellow from 50, gray below.
- **Advantage**: green when positive, red when zero or negative, and a dash when there is no baseline.
- **Pagination**: 10 rows per page, with 20 and 50 as options. The controls appear only when the rows need more than one page.

## Logic & Patterns
- **Columns**:

  | Column | Source in the report | Unit |
  | :--- | :--- | :--- |
  | Throughput/GPU | Mean output token rate divided by the accelerator count | tokens/s |
  | TTFT p50 | Median time to first token | ms |
  | TPOT p50 | Median time per output token | ms |
  | p99 Latency | p99 request latency | ms |

- **Score**: 0 to 100, higher is better. Each part compares the run with the best run in the loaded data: `40 × throughput / best throughput + 35 × best TTFT / TTFT + 25 × best p99 / p99`. A missing latency scores 0 for its part. TPOT is shown but is not part of the score.
- **Scores are relative**: the best values come from all loaded reports, before the search and model filter. Filtering does not change a score, but loading other reports can.
- **Config detection** (`extractParetoPoints`): `standalone` when a stack component has the `replica` role, the experiment ID contains `standalone`, or the engine tool is `vllm`; otherwise `disaggregated` when the stack has both `prefill` and `decode` roles or the experiment ID contains `modelservice`; otherwise `scheduling`.
- **Advantage**: the throughput-per-GPU difference, in percent, from the first `standalone` run with the same hardware and model.
- **Filtering**: the model dropdown applies first, then the search, which matches hardware, model, or config (case-insensitive).
- **Sorting**: score, highest first, by default. Clicking a column header, or pressing Enter or Space on it, sorts by that column highest first; a second press reverses it. The sort menu keeps the current direction.
- **Registration**: card type `hardware_leaderboard` in `web/src/components/cards/cardRegistry.aiml.ts` (lazy-loaded from the `./llmd` bundle, default width 12), listed in `card-registry-manifest.json`. Placed by the llm-d Benchmarks dashboard (`web/src/config/dashboards/llmd-benchmarks.ts`, route `/llm-d-benchmarks`) as `bench-leaderboard-1` (12 × 5).

## Notes (Optional)
- **Rank follows the current sort, not the score**: rows are renumbered after filtering and sorting, and the top three always get medals. The first click on a latency column sorts highest first, so the medals then mark the slowest runs; click again to put the fastest first.
- **Advantage can compare different workloads**: the baseline is matched on hardware and model only, not on input/output sequence length (ISL/OSL), and the table does not show the sequence length. Check the workload in the Performance Explorer before relying on the percentage.
- **"configs" counts runs**: the same hardware, model, and config appears once per benchmark report, for example once for each sequence length.
- **Tests to read for behavior**: `web/src/lib/llmd/benchmarkMockData.pareto.test.ts` and `web/src/lib/llmd/__tests__/benchmarkMockData.test.ts` (rows, score, advantage), `web/src/components/cards/llmd/__tests__/HardwareLeaderboard.test.tsx` (sortable headers).

# ParetoFrontier

## Purpose
Interactive performance explorer for llm-d benchmark reports. The card plots every benchmark run as a point (one connected series per hardware type: H100, H200, A100, L40S, …) and overlays a dashed Pareto frontier, so operators can see which hardware and serving configurations give the best throughput for a given latency, cost, or power budget. Ten chart presets switch the axes between throughput, latency, interactivity, cost, power, and GPU-scaling views. The card is titled "Performance Explorer" (`cardTitles.ts`), and its one-line product description is the `pareto_frontier` row in `web/src/components/cards/cardDescriptions.ts`.

## Data Sources
- **Primary hook**: `useCachedBenchmarkReports` (`web/src/hooks/useBenchmarkData.ts`) — cache key `benchmark-reports`, hourly refresh (`refreshInterval: 3_600_000`). Streamed reports from `GET /api/benchmarks/reports/stream` win when present; otherwise the cache fetcher calls `GET /api/benchmarks/reports` (both routes registered in `pkg/api/routes_integrations.go`). The hook supplies demo data (`DEMO_REPORTS`) through `isDemoFallback`; `demoWhenEmpty` is `false`, so an empty live response stays empty instead of switching to demo data (#3328).
- **Card state reporting**: `useReportCardDataState` (from `web/src/components/cards/CardDataContext`) — forwards `isDemoData`, `isFailed`, `consecutiveFailures`, `isLoading`, `isRefreshing`, `hasData`, and `lastUpdated` to `CardWrapper`, which renders the shared loading, failure, demo, and freshness chrome.
- **Point extraction**: `extractParetoPoints` (`web/src/lib/llmd/benchmarkMockData.pareto.ts`) turns each report into a `ParetoPoint`. It takes the `inference_engine` stack component, reads p50 TTFT, p50 TPOT, p99 request latency, and mean output-token rate from `results.request_performance.aggregate`, divides throughput by the accelerator count, and drops reports with no engine, no aggregate block, or zero throughput.
- **Power and cost**: `powerPerGpuKw` and `tcoPerGpuHr` are not measured. They are looked up per accelerator model in `HARDWARE_SPECS` (`benchmarkMockData.generators.ts`), with a fallback of 0.5 kW and $2.00/hr for unknown hardware.
- **Provider priority**: SSE stream → REST (`/api/benchmarks/reports`) → demo reports.

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config.chartType` | `string` | `undefined` | Optional initial chart preset. Resolved by `resolveInitialChartKey` (`ParetoFrontier.presets.ts`) via a substring match against the preset keys; falls back to `throughputVsLatency`. |

## UI States
- **Loading / failed / demo**: handled by `CardWrapper` from the state reported through `useReportCardDataState`; the demo badge shows when `isDemoFallback` is true.
- **Render errors**: the exported `ParetoFrontier` wraps the inner component in `DynamicCardErrorBoundary` (`cardId="ParetoFrontier"`).
- **Filters row**: four dropdowns (`FilterDropdown` in `ParetoFrontier.controls.tsx`) — Model, ISL / OSL, Framework (each with an "All" option, values built from the loaded points), and Y-Axis Metric (the chart preset, no "All" option).
- **Header**: preset title plus a subtitle listing active filters (or "All configurations"), with Download PNG and Reset zoom buttons.
- **Info pills**: presets with an `infoPills` function show per-hardware assumptions above the chart — "All in Power/GPU" (kW) for the per-MW presets and "TCO $/GPU/hr" for the cost presets.
- **Legend panel** (right side): one button per hardware type; clicking it hides that series and dims the button (`opacity-25`). A "Pareto Frontier" legend entry appears when the frontier has more than one point and Hide Non-Optimal is off. A "Reset filter" link clears the three data filters and the hidden-hardware set (it keeps the chosen preset and toggles).
- **Toggles**: Hide Non-Optimal (default off), Hide Labels (default off; labels show the GPU count for multi-GPU points), High Contrast (default **on**; larger markers, black borders, stronger lines).
- **Zoom hint**: bottom line "Scroll to zoom · Drag to pan · Double-click to reset" (`paretoFrontier.scrollToPan` in `web/src/locales/en/cards.json`). Zoom uses ECharts `inside` dataZoom on both axes.

## Logic & Patterns
- **Filter chain**: `allPoints` → model (`getModelShort`) → ISL/OSL (`seqLen`) → framework → `filtered`. `computeParetoFrontier(filtered)` runs on the filtered set; Hide Non-Optimal then keeps only points whose `uid` is on the frontier.
- **Frontier definition**: `computeParetoFrontier` sweeps points from highest to lowest throughput per GPU and keeps each point whose p50 TTFT is lower than every higher-throughput point seen so far (maximize throughput, minimize TTFT).
- **Chart presets** (`CHART_PRESETS` in `ParetoFrontier.presets.ts`, default `throughputVsLatency`):

  | Key | X axis | Y axis |
  | :--- | :--- | :--- |
  | `throughputVsLatency` | End-to-end Latency (ms) | Token Throughput per GPU |
  | `throughputVsInteractivity` | Interactivity (tok/s/user = 1000 / TPOT p50) | Token Throughput per GPU |
  | `throughputPerMw` | Interactivity | Token Throughput per All in Utility MW |
  | `costPerMTok` | Interactivity | Cost per Million Tokens ($) |
  | `costVsLatency` | End-to-end Latency (ms) | Cost per Million Tokens ($) |
  | `throughputPerDollar` | Interactivity | Throughput per Dollar (tok/s/$) |
  | `p99VsThroughput` | Token Throughput per GPU | p99 Latency (ms) |
  | `tpotVsThroughput` | Token Throughput per GPU | Time per Output Token p50 (ms/tok) |
  | `gpuScaling` | GPU Count | Token Throughput per GPU |
  | `throughputPerMwVsLatency` | End-to-end Latency (ms) | Token Throughput per All in Utility MW |

- **Series grouping**: points are grouped by `getHardwareShort(hardware)` and sorted by the preset's X value, so each hardware type draws as a connected smooth line with circle markers. Colors come from `HARDWARE_COLORS` (gray `#6b7280` for unlisted hardware).
- **Chart option**: `useParetoFrontierChartOption` (`web/src/components/cards/llmd/useParetoFrontierChartOption.ts`) builds the ECharts option — one `line` series per visible hardware type, the dashed red frontier series (silent, `z: 10`), a tooltip with throughput/GPU, TTFT p50, TPOT p50, p99 latency, GPU count, ISL/OSL, power/GPU and TCO/GPU/hr, and axis names from the preset.
- **PNG export**: Download PNG calls `getDataURL({ type: 'png', pixelRatio: 2 })` on the ECharts instance and saves `pareto-<presetKey>.png` through `downloadDataUrl` (`web/src/lib/download`). Export errors are swallowed on purpose (#6226).
- **Registration**: card type `pareto_frontier` in `web/src/components/cards/cardRegistry.aiml.ts` (lazy-loaded from the `./llmd` bundle, default width 12), listed in `card-registry-manifest.json`, project tag `kubestellar` in `web/src/config/cards/cardProjectTags.ts`. Placed by the llm-d Benchmarks dashboard (`web/src/config/dashboards/llmd-benchmarks.ts`, route `/llm-d-benchmarks`) as `bench-pareto-1`, full width (12 × 8).

## Notes (Optional)
- **"End-to-end Latency" is TTFT**: the presets labelled "End-to-end Latency" read `ttftP50Ms` (p50 time to first token), not full request latency. The p99 request latency appears only in `p99VsThroughput` and the tooltip.
- **The frontier is always throughput vs. TTFT**: it is computed once per filter state on those two metrics, then drawn in whatever axes the current preset uses. On presets other than `throughputVsLatency` the dashed line marks the throughput/TTFT-optimal runs, which need not be the optimal edge of the plotted metrics; Hide Non-Optimal uses the same set.
- **`chartType` substring match**: `resolveInitialChartKey` picks the first preset key contained in `chartType`. Because `throughputPerMw` comes before `throughputPerMwVsLatency` and is a substring of it, `chartType: 'throughputPerMwVsLatency'` currently opens the `throughputPerMw` preset.
- **Tests to read for behavior**: `web/src/components/cards/llmd/__tests__/ParetoFrontier.test.tsx` (component), `ParetoFrontier.presets.test.ts` (presets and `resolveInitialChartKey`), `useParetoFrontierChartOption.test.ts` (chart option), and `web/src/lib/llmd/benchmarkMockData.pareto.test.ts` (point extraction and frontier).

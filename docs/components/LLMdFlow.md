# LLMdFlow

## Purpose

Use **llm-d Request Flow** to watch an inference request travel through the selected llm-d stack: from clients, through the gateway, to the Endpoint Picker (EPP), and on to the prefill and decode (or unified) server pods, with animated connections whose dash offset moves in the traffic direction. It is the suite's centerpiece visualization and the card with the most interaction surface: per-node click-to-select metric panels, a metric-type toggle for sparkline comparison, a second layout mode, and a pause control for the animation. The one-line catalog description lives in [cardDescriptions.ts](../../web/src/components/cards/cardDescriptions.ts) (`llmd_flow` row).

The card appears on the [llm-d Monitoring dashboard](../../web/src/config/dashboards/llmd-monitoring.ts) (card ID `mon-flow-1`, 6 × 5, titled "Request Flow") and the [AI/ML Workloads dashboard](../../web/src/config/dashboards/ai-ml.ts) (card ID `llmd-flow-1`, 4 × 5, titled "llm-d Request Flow").

## Data Sources

- **Primary context**: `useOptionalStack` (from [StackContext](../../web/src/contexts/StackContext.tsx)) - the selected `LLMdStack`, its `isRefreshing` flag and `lastRefresh`. With no stack selected and no demo mode the card shows its empty state; with no stack selected in demo mode it renders the fixed demo topology.
- **Prometheus**: [`usePrometheusMetrics(selectedStack?.cluster, selectedStack?.namespace)`](../../web/src/hooks/usePrometheusMetrics.ts) - live per-pod metrics; `buildLiveServerMetrics` prefers the Prometheus reading (`prom?.load`, `queueDepth`, `throughputTps`) for each prefill/decode/unified component that reports one.
- **Simulated fallback**: where Prometheus has no reading, the same builder composes plausible values from a slow sine wave (`WAVE_PERIOD_MS = 5000` in [LLMdFlow.utils.ts](../../web/src/components/cards/llmd/LLMdFlow.utils.ts)) plus `Math.random()` jitter - gateway ~450 RPS, EPP ~448 RPS, prefill ~100, decode ~180. This is the "glowing gauge" simulation the file header names, and it is what runs in demo mode via `generateServerMetrics()` in [mockData.ts](../../web/src/lib/llmd/mockData.ts).
- **Topology**: `buildFlowTopology(selectedStack, isDemoMode)` derives node positions, labels and connections from the stack's own component lists - client → gateway → EPP, then prefill and decode columns when the stack is disaggregated, decode-only, prefill-only, or unified (`server*` nodes), capped at 10 nodes per column.
- **Demo mode**: `useCardDemoState({ requires: 'stack' })`; the card passes `showDemoBadge` (not `isDemoMode`) to `useReportCardDataState`, the suite convention [KVCacheMonitor](KVCacheMonitor.md) and [LLMdAIInsights](LLMdAIInsights.md) also record.
- **Provider priority**: Prometheus reading per component → simulated wave → demo data (no stack selected).

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The component takes no props. All state comes from context (selected stack, demo mode, expanded mode) and local state. |

Local state: `serverMetrics` and `metricsHistory` (per-server rolling windows of 20 samples per metric, appended on every poll), `selectedNode` (the click-to-select metric panel target), `isAnimating` (pause/play), `selectedMetricTypes` (`['rps']` initially; at least one stays selected), and `viewMode` (`'default'` | `'horseshoe'`). The polling interval is `POLL_INTERVAL_FAST_MS = 2000` ([network.ts](../../web/src/lib/constants/network.ts)), run by a single init-guarded effect whose cleanup clears the interval.

## UI States

- **Empty, no stack selected and no demo mode**: a full-cover overlay with a spinner, `llmd.selectStackVisualize` ("Select a stack to visualize the flow") and `llmd.useStackSelector`.
- **Header row**: the selected stack's name, cluster and autoscaler pill (`WVA`/`HPA`/other, current → desired replicas, a "⏸ Scaled to 0" note at zero replicas), plus aggregate throughput (sum of prefill+decode RPS) and average load (green under 70%, yellow above), and the demo badge in demo mode.
- **Controls**: a horseshoe-layout toggle (`llmd.toggleHorseshoe`) and a pause/play button (`common:common.pause`/`play`).
- **Legend**: prefill (purple `#9333ea`), decode (green `#22c55e`), KV transfer (cyan `#06b6d4`) - the `COLORS` map in [LLMdFlowNodes.constants.ts](../../web/src/components/cards/llmd/LLMdFlowNodes.constants.ts); the RPS sparkline color follows the selected node's role color.
- **Default view**: `PremiumNode` per node (glowing gauge + sparkline), `FlowConnection` per edge with directional animated dashes when `isAnimating`; ghost nodes (`ghost*` ids) render de-emphasized.
- **Horseshoe view**: the same nodes in a `HorseshoeFlowNode` arc layout ([LLMdFlowNodes.horseshoe.tsx](../../web/src/components/cards/llmd/LLMdFlowNodes.horseshoe.tsx)).
- **Node metric panel** (framer-motion `AnimatePresence`): opens on node click; shows the server's name, status pill (healthy/degraded/unhealthy), the three metric buttons (load %, queue depth, RPS) whose click toggles which sparklines show, and one `Sparkline` per selected metric type from the node's history window.
- **Expanded mode**: `useCardExpanded` widens the viewBox (`-10 -10 240 120`) and rescales node x-positions by `200/82`.

## Logic & Patterns

- **One derivation point**: `buildFlowTopology` is the only place the node set is decided; the demo branch returns the fixed `NODE_POSITIONS`/`CONNECTIONS` from [LLMdFlowNodes.constants.ts](../../web/src/components/cards/llmd/LLMdFlowNodes.constants.ts), the live branch lays out from the stack's replica counts. Traffic percentages per edge are `Math.round(100 / count)` (decode egress from EPP is `20 / count`).
- **Name remapping**: `getMetricsForNode`/`getHistoryForNode` map display labels back to metric names (`Gateway` → `Istio Gateway`, `EPP` → `EPP Scheduler`) so the topology ids and the metrics array stay decoupled.
- **History windows**: each poll appends to per-name `{rps, load, queue}` arrays capped at the last 20 samples (`slice(-19)` plus the new value); the sparklines read these, so a paused card keeps its history and a resumed one continues it.
- **Init guard**: `flowMetricsInitRef` makes the polling effect run once per mount instead of once per dependency change (`generateLiveMetrics` is recreated every render); the interval is cleaned up on unmount.
- **Registration**: card type `llmd_flow` in [cardRegistry.aiml.ts](../../web/src/components/cards/cardRegistry.aiml.ts) (line 122, `safeLazy` import from the `./llmd/monitor` bundle at line 228, `defaultWidths: 6`); title "llm-d Request Flow" in [cardTitles.ts](../../web/src/components/cards/cardTitles.ts) (line 224); manifest `cardTypes` index **202 of 364** in [card-registry-manifest.json](../../web/src/components/cards/card-registry-manifest.json).

## Notes

- **Metrics are part-simulated (finding, do not fix here)**: when Prometheus reports nothing for a component (or no stack is selected in demo mode), the numbers on screen come from the sine-wave simulation, not from the cluster - the card does not distinguish a real reading from a simulated one anywhere a visitor can see. The simulation is deliberate demo polish, but a reader using the RPS/load numbers to reason about a live stack should know which arm produced them.
- **Expanded rescale is hand-tuned**: the `200/82` x-scale and the swapped viewBox are hardcoded for the expanded layout rather than derived from the node bounds.
- **i18n**: the `llmd` block in [en/cards.json](../../web/src/locales/en/cards.json) covers the card's keys (128 keys suite-wide, including `selectStackVisualize` and `toggleHorseshoe`); two strings in the metric panel ("Click metrics above to compare") remain English-only inline literals.
- **Tests**: [LLMdFlow.test.tsx](../../web/src/components/cards/llmd/__tests__/LLMdFlow.test.tsx) renders without crashing; [LLMdFlowNodes.test.tsx](../../web/src/components/cards/llmd/__tests__/LLMdFlowNodes.test.tsx) covers the node subcomponents.

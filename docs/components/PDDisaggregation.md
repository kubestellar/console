# PDDisaggregation

## Purpose

The **P/D Disaggregation** card shows how an llm-d stack splits inference across two groups of pods. Prefill pods process the prompt and build the key-value (KV) cache. Decode pods use that cache to generate tokens one at a time. Each tile shows the queue depth for one replica. Check that Prometheus has data for the pods you compare before diagnosing a bottleneck.

## Data Sources

- `useOptionalStack()` supplies the selected stack. [PDDisaggregation.tsx](../../web/src/components/cards/llmd/PDDisaggregation.tsx) creates one server entry per prefill or decode replica and looks up the corresponding pod by name.
- [usePrometheusMetrics](../../web/src/hooks/usePrometheusMetrics.ts) queries the stack's cluster and namespace. If a pod has no matching record, the card simulates its metrics. If Prometheus returns only some metrics for a pod, the missing fields stay at zero. Both cases can occur without a Demo badge.
- [PDDisaggregation.data.ts](../../web/src/components/cards/llmd/PDDisaggregation.data.ts) defines `ServerStats` with an ID, name, role, load, queue depth, throughput, latency in milliseconds and GPU memory percentage. The fallback function `generateServerStats()` creates three prefill and two decode servers. In demo mode, [StackProvider](../../web/src/contexts/StackContext.tsx) selects `llm-inference` when there is no valid saved selection. Each of its two prefill components has two replicas, and each of its two decode components has three. The card therefore shows four prefill and six decode tiles.
- The card copies the latest server list on mount and every two seconds (`POLL_INTERVAL_FAST_MS`). An empty list falls back to generated stats. The display still depends on the stack's serving mode.

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | Stack selection, demo state and the expanded layout come from context. |

The [AI/ML dashboard](../../web/src/config/dashboards/ai-ml.ts) places the card at `/ai-ml` in a 6 × 4 slot named `pd-disagg-1`. The [registry](../../web/src/components/cards/cardRegistry.aiml.ts) maps `pd_disaggregation` to this component. The same key identifies its [title](../../web/src/components/cards/cardTitles.ts), [description](../../web/src/components/cards/cardDescriptions.ts) and [manifest entry](../../web/src/components/cards/card-registry-manifest.json).

## UI States

- **No stack selected.** The [stack demo rule](../../web/src/components/cards/CardDataContext.tsx) enables generated data and the Demo badge, even when global demo mode is off. This keeps the stack-selection prompt hidden. That prompt requires both an empty selection and `shouldUseDemoData` set to false.
- **Stack selected.** The card uses the stack's components and shows its name. The inline Demo label follows `shouldUseDemoData`, which is false here. The wrapper's `showDemoBadge` flag follows global demo mode.
- **Unified serving.** A stack with `hasDisaggregation` set to false shows “Unified Serving Mode” in place of the split view. When the flag is absent, the card checks for at least one server of each role.
- **Split view.** Purple prefill tiles appear on the left and green decode tiles on the right. Animated cyan packets in the center illustrate the KV cache handoff. Expanding the card gives each side two columns of tiles.

## Logic & Patterns

The card rounds each replica's throughput to a whole number and its latency to whole milliseconds. For each role, it sums the rounded throughput values and averages the rounded latencies, then rounds the average again. For example, 40.1 ms and 40.6 ms become 40 ms and 41 ms. Their mean of 40.5 ms displays as 41 ms. An empty group contributes zero.

| Display | How the card derives it |
| :--- | :--- |
| Prefill TTFT | Time to first token. The card converts each pod's `ttftP50` from seconds to milliseconds. |
| Decode TPOT | Time per output token, using `tpotP50` with the same conversion. |
| Queue and throughput | Queue depth comes from `requestsWaiting`. The replica tiles and both role totals show throughput in tokens per second (`tokens/s`). For live readings, `throughputTps` measures the rate of token generation. |
| Load and GPU Mem | Both bars use the rounded `kvCacheUsage × 100` when metrics are available. They represent the same reading. |
| KV transfer | With both roles present, the card creates a packet every 800 ms between two randomly chosen servers. Each active packet contributes 150 KB/s to the simulated rate, even with live Prometheus data. |

[ServerCard](../../web/src/components/cards/llmd/PDDisaggregation.ServerCard.tsx) changes the load dot and bar from the role color to warning above 70%. GPU Mem uses success through 70%, warning above 70% through 85%, and error above 85%.

## Notes

- [PDDisaggregation.test.tsx](../../web/src/components/cards/llmd/__tests__/PDDisaggregation.test.tsx) checks that the component renders with mocked hooks. It does not assert the metric values or badge rules.
- [PDDisaggregation.throughput-unit.test.tsx](../../web/src/components/cards/llmd/__tests__/PDDisaggregation.throughput-unit.test.tsx) checks the `tokens/s` label on a replica tile and both summary totals.
- See [KV Cache Monitor](KVCacheMonitor.md) for cache utilization by pod or role.

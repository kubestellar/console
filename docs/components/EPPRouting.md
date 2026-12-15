# EPP Routing

## Purpose

The EPP Routing card shows the routing topology between incoming requests, the endpoint picker (EPP), and the prefill and decode endpoints of an llm-d inference stack. It helps users see how requests move through the stack and how load and request-rate metrics change across the nodes in that path.

## Data Sources

- **Primary Hook**: `useEPPRoutingData` builds the topology nodes, links, summary metrics, metric history, and interaction state for the card.
- **Support Hooks**:
  - `useOptionalStack` supplies the selected `LLMdStack` and its refresh state.
  - `useCardDemoState` and `useReportCardDataState` supply demo-mode state and report the card data state.
  - `usePrometheusMetrics` supplies per-pod `kvCacheUsage` and `throughputTps` values when the selected stack provides pod names.
  - `useCardExpanded` supplies the expanded-mode layout state.
- **Rendering**: `EPPRoutingMetrics.Sparkline.tsx` renders the recent metric history shown in the selected-node detail panel.
- **Provider Priority**: The card reads the selected stack from `StackContext`, uses the built-in demo topology only when demo mode is active and no stack is selected, and reads per-pod metrics from Prometheus when a pod mapping is available.

The `LLMdStack` type comes from `useStackDiscovery`, and the selected stack instance is read from `StackContext`.

## State / Configuration

The entries below are read from context or stored in the hook's local state, not passed as React props. The exported `EPPRouting` component itself accepts no props.

| Setting | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `props` | `none` | `not applicable` | The exported `EPPRouting` component accepts no props and renders `EPPRoutingContent` directly. |
| `selectedStack` | `LLMdStack \| null` | `null` | The card reads the selected stack from `StackContext` and builds live topology nodes from that value. |
| `viewMode` | `'default' \| 'horseshoe'` | `'default'` | The card stores the view mode locally and switches it with the horseshoe button. |
| `selectedMetricTypes` | `MetricType[]` | `['load']` | The card stores the visible node metrics locally and lets the detail panel show `load`, `rps`, or both. |
| `showParticles` | `boolean` | `true` | The card stores the particle animation state locally and toggles it from the header. |

## UI States

- **Loading**: The card does not define a separate loading skeleton, and it reports the refresh state through `useReportCardDataState`.
- **Empty**: The card shows a spinner and prompts the user to select a stack when `showEmptyState` is true, which happens when no stack is selected and demo mode is not active.
- **Error**: The component wraps its content in `DynamicCardErrorBoundary` with `cardId` set to `EPPRouting`.
- **Demo**: The header shows the demo badge when a stack is selected and `isDemoMode` is true.
- **Expanded**: Expanded mode scales node x-coordinates and widens the SVG viewBox so the topology uses the larger card area.
- **Selected node**: Clicking a node opens a detail panel with `load` and `rps` toggles and the recent metric history for that node.

## Logic & Patterns

- **Filtering**: The card does not provide a text filter, and it derives the visible nodes from the selected stack and demo state.
- **Sorting**: The card does not sort nodes, and prefill, decode, and unified server nodes follow component and replica order with up to ten nodes per group.
- **Data Transformation**: `buildRawNodes` adds Requests and EPP nodes, then adds disaggregated prefill and decode nodes, unified server nodes, or autoscaler ghost nodes.
- **Data Transformation**: `buildLinks` adds the Requests-to-EPP link and the EPP-to-endpoint links, and it adds prefill-to-decode handoff links when both prefill and decode nodes are present.
- **Data Transformation**: The card maps Prometheus `kvCacheUsage` to load percentage and `throughputTps` to RPS, and it generates fallback values when no pod sample is available.
- **Data Transformation**: `buildSummaryMetrics` reports a fixed total of 450 RPS together with the prefill and decode request totals and their percentages.
- **Interaction**: Hovering a link highlights it, clicking a node selects it, and the header toggles the horseshoe view and the particle animation.
- **AI Integration**: The card does not add `CardAIActions` or another card-level AI action.

## Notes (Optional)

- **Performance**: Metrics refresh every `POLL_INTERVAL_FAST_MS`, and the history keeps the latest twenty samples for each node.
- **Edge Cases**: When no stack components are present but an autoscaler exists, the card shows up to three ghost nodes labeled `(scaled to 0)`.
- **Registration**: The card type `epp_routing` is registered in `cardRegistry.aiml.ts`, titled `EPP Routing` in `cardTitles.ts`, listed in `card-registry-manifest.json`, and given a default width of six columns.

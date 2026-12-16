
# HardwareHealth

## Purpose
Monitors hardware device disappearances across connected Kubernetes clusters, particularly on SuperMicro/HGX systems. The card provides critical and warning alert counts, a node inventory, and tools for inspecting, snoozing, and clearing hardware alerts. It tracks GPUs, NICs, NVMe drives, InfiniBand devices, and hardware or driver capabilities.

Registration: card type `hardware_health` maps to `HardwareHealthCard` in `web/src/components/cards/cardRegistry.core.ts` (default width 6). Title "Hardware Health" in `cardTitles.ts`; icon `MonitorCheck` with `text-green-400` in `cardIcons.ts`; description in `cardDescriptions.ts`; listed in `card-registry-manifest.json`.

The companion declarative configuration, `web/src/config/cards/hardware-health.ts`, places the card in the `cluster-health` category with default dimensions 6x3 and `isLive: true`. Its declared icon is `Cpu` with `text-red-400`, which differs from the card icon registry.

Dashboard placements:
- Main (`main.ts`): `default-hardware`, 6x3, positioned at x: 6, y: 0.
- GPU Reservations (`gpu.ts`): `hardware-health-1`, 6x3.
- AI/ML (`ai-ml.ts`): `hardware-health-1`, 6x3.
- Clusters (`clusters.ts`): `hardware-health-1`, 6x3.
- Cluster Admin (`cluster-admin.ts`): `ca-hw-1`, 6x3, positioned at x: 0, y: 13.

Files:
- `HardwareHealthCard.tsx`: component composition and clear-alert error banner.
- `useHardwareHealthCard.ts`: data fetching, filtering, sorting, pagination, and alert management state.
- `HardwareHealthCardHeader.tsx`: summary tiles, view tabs, search, cluster filter, sorting, snooze controls, and fetch retry.
- `HardwareHealthCardContent.tsx`: alert and inventory rows, empty states, pagination, and refresh indicator.
- `HardwareHealthCard.utils.ts`: hostname extraction, device labels and icons, device totals, sorting constants.
- `HardwareHealthCard.types.ts`: `SortField` and `ViewMode` types.

## Data Sources

- **Primary hook**: `useCachedHardwareHealth` (`web/src/hooks/useCachedGPU.ts`, exposed through `useCachedData`). Cache key `hardware-health`, refresh category `pods` (30-second refresh), `persist: true` for IndexedDB persistence. Initial data contains empty alerts and inventory arrays, zero nodes, and a null `lastUpdate`. Demo data comes from `HW_DEMO_DATA` in `web/src/hooks/useCachedData/demoData.ts`.

- **Device endpoints**: `fetchHardwareHealth` makes parallel GET requests through `agentFetch` to the local kc-agent's `/devices/alerts` and `/devices/inventory` endpoints. Both requests share an `AbortController` using `AI_PREDICTION_TIMEOUT_MS`. The responses are combined into `HardwareHealthData` containing `alerts`, `inventory`, `nodeCount`, and `lastUpdate`.

- **Partial failures**: either endpoint can succeed independently. The fetcher throws `Device endpoints unavailable` when neither response has a successful HTTP status. A non-empty inventory response takes precedence over the node count returned by the alerts endpoint.

- **Provider**: the local agent supplies live hardware data, while the shared cache handles persisted data and demo fallback. The component does not implement a separate backend REST or SSE fetching path. Fetching is not disabled when the agent is unavailable, allowing failures to be tracked and subsequent fetches to recover when the agent connects.

- **Cluster list**: `useClusters` from `web/src/hooks/useMCP` provides `deduplicatedClusters`, including aliases used to map raw cluster names to their primary names.

- **Snooze state**: `useSnoozedAlerts` (`web/src/hooks/useSnoozedAlerts.ts`) stores alert snoozes in localStorage under `kubestellar-snoozed-alerts`. Module-level state and listeners share updates between hook consumers.

- **Drill-down**: `useDrillDownActions().drillToNode(cluster, nodeName, { issue })` for alerts, and `drillToNode(cluster, nodeName)` for inventory rows.

- **Demo detection and loading state**: `useCardDemoState({ requires: 'agent' })` determines demo mode. `useCardLoadingState` reports loading, refreshing, data availability, demo mode, failure state, and consecutive failures to `CardWrapper`.

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | - | - | The component takes no props or external scope configuration. |

Card-local defaults:

| Setting | Default |
| :--- | :--- |
| View | `inventory` |
| Inventory sort | `totalDevices` |
| Alert sort fallback | `severity` |
| Sort direction | `desc` |
| Items per page | 5 |
| Current page | 1 |
| Search | Empty string |
| Cluster filter | Empty array (all clusters) |
| Show snoozed alerts | `false` |

## UI States

- **Loading**: the card reports loading to `CardWrapper` when the cached hook is loading and no alerts, inventory, or node count are available. Existing data remains available during background refresh.

- **Summary tiles**: Critical, Warning, and Nodes Tracked. Non-zero critical counts use red styling and non-zero warning counts use yellow styling; zero alert counts use green styling. Clicking Nodes Tracked switches to the Inventory tab.

- **Inventory**: displays hostname, cluster badge, and non-zero GPU, NIC, NVMe, and InfiniBand counts. Boolean capability badges indicate SR-IOV, RDMA, Mellanox, MOFED, and GPU driver availability. Nodes with zero counted devices show explanatory empty-device text. Clicking a node opens node details.

- **Alerts**: critical rows use red styling and other severities use yellow styling. Each row displays the hostname, device type, cluster, previous count, current count, and dropped count. Actions include AI diagnosis, snoozing, unsnoozing, clearing an alert after recovery, and node drill-down.

- **Empty inventory**: displays "No nodes tracked yet" or "No matching nodes" depending on search and cluster filters, with a message about waiting for a device scan.

- **Empty alerts**: displays the all-hardware-healthy message when no filters are applied, or the no-matching-alerts message when search or cluster filtering is active.

- **Fetch errors**: `HardwareHealthCardHeader` displays an inline error banner with a Retry button. `retryError` takes precedence over `fetchError`. The button is disabled during retry and shows a loading label and animated refresh icon.

- **Clear-alert errors**: the parent component displays a separate inline red banner that automatically dismisses after 5 seconds (`CLEAR_ERROR_DISMISS_MS`).

- **Demo and refresh**: a Demo badge appears when explicit demo mode or demo fallback is active. `RefreshIndicator` uses the data's `lastUpdate`, suppresses the timestamp during demo fallback, and uses a five-minute stale threshold.

## Logic & Patterns

- **Hostname normalization**: `extractHostname` handles API-server and service-account paths. It first attempts to use a valid final path segment, then falls back to a regex matching worker, GPU, or compute node names. Otherwise, it preserves the original name.

- **Deduplication**: alerts are deduplicated by canonical hostname and device type; inventory is deduplicated by canonical hostname. Both retain the first occurrence and map cluster aliases to primary names. Nodes Tracked uses the deduplicated inventory length, falling back to the reported node count when the inventory is empty.

- **Automatic view selection**: the card starts in Inventory and switches to Alerts when active alerts exist. Once the user explicitly selects a view, automatic switching is suppressed. Switching views resets the sort field only when the existing field is invalid for the new view.

- **Filtering**: alert search matches hostname, cluster, or device type; inventory search matches hostname or cluster. Search is case-insensitive. The card-local cluster filter uses exact matches against normalized cluster names. Snoozed alerts are excluded by default.

- **Sorting**: alerts support severity, node name, cluster, and device type. Severity ranks are critical (0), warning (1), and unknown (999). Inventory supports node name, cluster, and total devices. Its weighted sort value is `getTotalDevices(devices) + gpuCount * GPU_SORT_WEIGHT`, where `GPU_SORT_WEIGHT` is 100. Both views support ascending and descending order.

- **Device totals**: `getTotalDevices` sums `gpuCount`, `nicCount`, `nvmeCount`, and `infinibandCount`. Boolean capability flags are not included in the total.

- **Pagination**: both views share the current page and page-size state, defaulting to five rows per page. Unlimited mode returns the entire sorted list. Search, cluster filter, sort field, and view changes reset the current page to 1. A separate effect clamps the page when the active view's total page count decreases.

- **Snoozing**: available durations are 5m, 15m, 1h, 4h, and 24h; the hook defaults to 1h. Snoozes are stored by alert ID with creation and expiration timestamps. Expired entries are removed through periodic checks. Snoozed rows show the remaining duration and an unsnooze action. Bulk snoozing targets all filtered, non-snoozed alerts rather than only the current page.

- **Alert clearing**: clearing an alert sends a POST request to the local agent's `/devices/alerts/clear` endpoint with `{ alertId }`, using `FETCH_DEFAULT_TIMEOUT_MS`. Success triggers a refetch; HTTP failure or an unreachable agent produces an inline error. Clearing the alert does not itself recover the missing hardware.

- **Retry**: the retry action invokes `retryFetch()` from the cached hook. The card tracks retry progress separately, clears the previous retry error before each attempt, and displays thrown errors.

- **AI Integration**: alert rows render `CardAIActions` using resource kind `HardwareDevice`, node name, cluster, and alert severity. The issue payload identifies the missing device type and its previous, current, and dropped counts.

- **Accessibility**: Inventory and Alerts use `useTabKeyboardNav` with tablist, tab, and tabpanel semantics. Node and alert drill-down rows support Enter and Space activation. The bulk snooze menu provides keyboard navigation through `useKeyboardNav`.

## Notes (Optional)

- **Hostname collisions**: deduplication keys do not include the cluster name. Distinct nodes in different clusters with identical canonical hostnames may be collapsed into one inventory entry or alert per device type.

- **No direct global cluster filter**: the card uses its own cluster filter rather than reading `useGlobalFilters`. Summary counts and tab badge counts are calculated from the deduplicated data before applying search and local cluster filtering.

- **Severity sort direction**: the default descending direction means warnings sort ahead of critical alerts when sorting by severity. Unknown severities rank last in ascending order but first in descending order.

- **Partial response handling**: the fetcher determines failure using HTTP response status. A successful response with malformed JSON can leave the corresponding data empty without triggering the endpoint-unavailable error.

- **Snoozed empty state**: hiding all snoozed alerts can produce the all-hardware-healthy message even though unresolved alerts remain snoozed.

- **Bulk unsnoozing**: Clear all snoozes is inside the bulk snooze menu, which requires at least one visible, non-snoozed alert. If all alerts are snoozed, users can reveal and individually unsnooze alerts instead.

- **Config-vs-implementation nuance**: the declarative card config names `useHardwareHealth` as its data source and describes a list layout. The rendered component uses `useHardwareHealthCard` and `useCachedHardwareHealth`, with separate Inventory and Alerts views.

- **Tests to read for behavior**:
  - `web/src/components/cards/__tests__/HardwareHealthCard.test.tsx`: loading-state reporting, empty inventory, error and retry state, populated data, alert drill-down, and snapshot coverage.
  - `web/src/components/cards/__tests__/HardwareHealthCardHeader.test.tsx`: summary counts, retry action, error precedence, demo badge, view selection, snooze menu, and search.
  - `web/src/components/cards/__tests__/HardwareHealthCardContent.test.tsx`: empty states, drill-down, snooze and clear actions, device counts, refresh indicator, and pagination.
  - `HardwareHealthCard.utils.test.ts` and `__tests__/HardwareHealthCard.utils.test.ts`: sort constants, hostname extraction, device labels and icons, and device count calculations.
  - `web/e2e/hardware-health-retry.spec.ts`: rendering, retry availability after fetch failure, new fetch attempts, retry loading state, and error reporting after unsuccessful retries.

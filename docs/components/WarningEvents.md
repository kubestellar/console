# WarningEvents

## Purpose

Use **Warning Events** to find recurring Kubernetes problems across clusters. For example, search for `FailedScheduling` and sort by count to see which objects repeatedly failed to schedule. A row represents one event record. Its repeat count tells you how many times that event occurred.

The [card registry](../../web/src/components/cards/cardRegistry.core.ts) lazy-loads [WarningEvents](../../web/src/components/cards/WarningEvents.tsx) with `safeLazy`, registers `warning_events` in `liveDataCards`, provides a chunk preloader and sets the default width to 6. The type also appears in the [card manifest](../../web/src/components/cards/card-registry-manifest.json).

| Dashboard | Card ID | Width × height |
| :--- | :--- | :--- |
| [Pods](../../web/src/config/dashboards/pods.ts) (after Top Pods) | `warning-events-1` | 6 × 3 |
| [Events](../../web/src/config/dashboards/events.ts) | `events-2` | 6 × 4 |
| [Alerts](../../web/src/config/dashboards/alerts.ts) | `warning-events-1` | 6 × 3 |
| [SIEM](../../web/src/config/dashboards/siem.ts) | `siem-warning-events` | 4 × 3 |
| [Risk Register](../../web/src/config/dashboards/risk-register.ts) | `rr-warning-events` | 4 × 3 |
| [Change Control](../../web/src/config/dashboards/change-control.ts) | `cc-warning-events` | 4 × 3 |
| [Incident Response](../../web/src/config/dashboards/incident-response.ts) | `ir-warning-events` | 4 × 3 |
| [Cluster Admin](../../web/src/config/dashboards/cluster-admin.ts) | `ca-warnings-1` | 4 × 3 |

## Data Sources

- [`useCachedWarningEvents`](../../web/src/hooks/useCachedGPU.ts) uses the backend-only `events/warnings` endpoint. The component requests all clusters and namespaces with the `realtime` refresh category and cache key `warningEvents:all:all:<limit>`.
- For a fleet request, `fetchFromAllClustersViaBackend` combines results. The progressive path uses `fetchViaBackendSSE` and caps both partial and final results at the fetch limit. Both paths keep the newest events across all clusters. Callers that specify one cluster use `fetchBackendAPI`.
- Each [`ClusterEvent`](../../web/src/hooks/mcp/types.ts) has a type, reason, message, object, namespace and count. Cluster, first-seen and last-seen timestamps are optional.
- [Demo data](../../web/src/hooks/useCachedData/demoData.ts) includes FailedScheduling, BackOff and FailedCreate events across `prod-east` and `vllm-d`.

## Props / Configuration

The optional `config` prop controls both how many events the card fetches and how many rows it initially shows.

| Setting | Fetch limit | Initial rows per page |
| :--- | ---: | ---: |
| Positive `config.limit` | `limit` | `limit` |
| Positive legacy `config.maxItems` when `limit` is absent or invalid | `maxItems` | `maxItems` |
| Neither value is positive | 100 | 5 |

The hook itself defaults to 50, but the component always passes a limit. On mount and when the configured limit changes, an effect sets the page size. This prevents a saved `unlimited` preference from expanding an unconfigured card.

## UI States

- **Loading** — `useCardLoadingState` can request a three-row list skeleton with a header and search field. Cached events stay visible during a background refresh.
- **Empty** — The shared `showEmptyState` branch displays “No warnings” and a hint. If the component reaches its own empty-list branch, it shows a green check and the localized no-warnings message without filters.
- **No matches** — When events exist but none match the current filters, the controls remain available. Clear the search or cluster selection to see the other warnings.
- **Fetch failure** — In the list view, a red banner reports the failure and consecutive attempt count. The refresh button invokes `refetch` and shows refresh status. The card also reports failures and demo fallback to the wrapper.

## Logic & Patterns

- **Filtering and pagination** — `useCardData` uses the `warning-events` storage key. Search matches reason, message, object and namespace. A separate cluster filter narrows the list. The header and pagination footer use the number of matching records, regardless of repeat counts.
- **Sorting** — Time defaults to newest first, using `lastSeen` and treating a missing timestamp as zero. Count sorts numerically and Reason compares strings.
- **Rows** — Each yellow row shows an alert icon, a reason badge, the object and the message. Counts above one appear as a separate ×N chip. Below the message, the card shows the namespace, the final path segment of the cluster when available, and the relative time from `formatTimeAgo`. Invalid times display “Unknown”.
- **Diagnosis** — `CardAIActions` passes the Event object name, namespace, full cluster, Warning status, reason and message to Diagnose. Repair is disabled with `showRepair={false}`. Clicking the row itself does not open a detail view.

## Notes

- The [declarative configuration](../../web/src/config/cards/warning-events.ts) names `useWarningEvents` and defines separate filters and storage keys. The React card uses `useCachedWarningEvents` directly.
- [Card translations](../../web/src/locales/en/cards.json) supply the title and description. [Common translations](../../web/src/locales/en/common.json) supply the search placeholder, empty-list and no-match messages, repeat chip and plural forms for warnings and fetch attempts. The shared empty-state branch and invalid-time fallback use English literals.
- [Component tests](../../web/src/components/cards/__tests__/WarningEvents.test.tsx) cover loading, empty data, refresh, failures, demo mode and the interaction between configured limits, saved page sizes and `maxItems`.

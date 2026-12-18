# PodIssues

## Purpose

Use **Pod Issues** to find pods that need attention across clusters. For example, search for `OOMKilled`, sort by restarts and open a pod to inspect its failure. The red count in the header covers the whole fleet, even when a filter narrows the list.

The [card registry](../../web/src/components/cards/cardRegistry.core.ts) imports [PodIssues](../../web/src/components/cards/PodIssues.tsx) eagerly and maps both `pod_issues` and `error_count` to it. The default width is 6. The card appears in the [manifest](../../web/src/components/cards/card-registry-manifest.json) and needs no chunk preloader. It is outside the `liveDataCards` set.

| Dashboard | Card ID | Width × height |
| :--- | :--- | :--- |
| [Pods](../../web/src/config/dashboards/pods.ts) (first card) | `pod-issues-1` | 8 × 4 |
| [Main](../../web/src/config/dashboards/main.ts) | `default-3` | 4 × 3 |
| [Compute](../../web/src/config/dashboards/compute.ts) | `compute-5` | 6 × 3 |
| [Cluster Admin](../../web/src/config/dashboards/cluster-admin.ts) | `ca-pods-1` | 4 × 3 |
| [Risk Register](../../web/src/config/dashboards/risk-register.ts) | `rr-pod-issues` | 4 × 3 |
| [Incident Response](../../web/src/config/dashboards/incident-response.ts) | `ir-pod-issues` | 4 × 3 |

The Add Card menu also offers Pod Issues on Main, Compute and [Security](../../web/src/config/dashboards/security.ts).

## Data Sources

- [`useCachedPodIssues()`](../../web/src/hooks/useCachedData/coreIssueHooks.ts) requests all clusters and namespaces (cache key `podIssues:all:all`, [30-second refresh interval](../../web/src/lib/cache/cacheStorage.ts) for `pods`). Each [`PodIssue`](../../web/src/hooks/mcp/types.workloads.ts) carries a name, namespace, status, restart count and issue messages. Cluster and reason are optional.
- The hook tries the local agent first (`fetchPodIssuesViaAgent` for the fleet), then the backend `pod-issues` endpoint via REST or SSE for progressive updates. If neither source is available, the fetcher throws so the cache can retain prior results and retry. Demo mode uses `getDemoPodIssues()`.
- `useClusters()` supplies `deduplicatedClusters` to distinguish an empty fleet from a healthy one. `useCardLoadingState` reports loading, refresh time, demo fallback and failure state to `CardWrapper`.

## Props / Configuration

`PodIssues()` takes no props. The shared [`useCardData` hook](../../web/src/lib/cards/cardSort.ts) manages the list.

| Setting | Default | Behavior |
| :--- | :--- | :--- |
| Cluster filter | All clusters | The cluster selector and page size persist under the `pod-issues` storage key. |
| Sort | Status, ascending | Name and status use string comparisons. Cluster uses `localeCompare` with an empty string for a missing cluster. Restarts compares higher counts first. |
| Page size | 5 | Choose a limit or `unlimited` to hide pagination. Changing filters resets the page. Sorting and data refreshes preserve it. |

## UI States

- **Loading** — A list `CardSkeleton` shows a header and three 80-pixel rows. Existing results stay visible during refresh.
- **Failed with no data** — After loading ends, the error state shows “Failed to load pod data” with the hook error or “Pod API is unavailable”.
- **No issues with clusters configured** — A green check accompanies “All pods healthy” and “No issues detected”.
- **No clusters configured** — The card prompts the user to add clusters. An empty fleet cannot establish pod health.
- **No match** — When the search or cluster filter hides every issue, the list shows “No pod issues match the current filters”. The header count stays the same.
- **Fallback** — If the shared loading hook still requests an empty state, the card displays “No pod issues” and “All pods are healthy”.
- **Loaded** — A red `StatusBadge` reports `rawIssues.length`. A compact `RefreshIndicator` shows refresh activity and the last update. The footer uses the filtered count for pagination and passes any fetch error to `LimitedAccessWarning`.

## Logic & Patterns

1. **Filter the list.** Search matches pod name, namespace, cluster or status. A custom predicate also searches the individual container messages, so a fragment of an error can locate a pod even when its name is unknown.
2. **Read the row.** Each row shows a cluster badge, namespace, pod name, status chip, positive restart count and comma-separated messages. [`getStatusColors`](../../web/src/lib/cards/statusColors.ts) selects the first matching severity for the row, chip and icon. Crash loops and OOM kills map to error, pending and waiting to warning, and running and healthy to success. Negated statuses such as `NotReady` are checked before positive matches.
3. **Identify the cause.** `getIssueIcon` chooses `MemoryStick` for OOM, `ImageOff` for image pulls and `Clock` for Pending. Other statuses use `RefreshCw` with a restart-loop tooltip, or an unknown-status tooltip if the status is missing. Only this last icon spins during refresh.
4. **Open pod details.** Clicking a row calls `drillToPod(cluster, namespace, name, { status, reason, restarts, issues })`. A missing cluster displays as `unknown` and disables drill-down. The first row anchors the `drilldown` tour step.
5. **Start an AI mission.** [`CardAIActions`](../../web/src/lib/cards/CardAIActions.tsx) offers Diagnose and Repair after an API key check. It passes the Pod resource, namespace, status and cluster (falling back to `default`), pairs each message with the pod status, and includes the restart count as additional context.

## Notes

- The YAML card builder uses a separate [declarative configuration](../../web/src/config/cards/pod-issues.ts) for the same hook and actions, with a default size of 6 × 3. The dashboards above use the React component.
- **Translations** — The search field and primary empty and error states use `t()`. The count, sort labels, tooltips and fallback text use English literals. The Chinese cards locale lacks the top-level `podIssues` block.
- [Component tests](../../web/src/components/cards/__tests__/PodIssues.test.tsx) cover loading and empty states, issue details, icons, controls, AI actions, access warnings and the missing-cluster drill-down guard.

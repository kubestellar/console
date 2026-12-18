# DeploymentStatus

## Purpose

Use **Deployment Status** to see every deployment across the connected clusters and spot the ones that need attention: failed rollouts first, then in-flight ones, then healthy ones. Each row carries the replica readiness and rollout progress, so the card is usually where a deployment conversation starts — find the failed deployment, read its image tag and `readyReplicas/replicas` split, and drill into its details or launch an AI diagnosis.

The [card registry](../../web/src/components/cards/cardRegistry.core.ts) imports [DeploymentStatus](../../web/src/components/cards/DeploymentStatus.tsx) eagerly and maps card type `deployment_status` to it (import at line 18, registry entry at line 129, chunk preloader `deployment_status: () => import('./deploy-bundle')` at line 249, default width 6 in the width table at line 300). The card also appears in the checked-in [manifest](../../web/src/components/cards/card-registry-manifest.json) (`cardTypes` index 81 of 361). It is **not** in the registry's `liveDataCards` set — it refreshes on the `deployments` cache category, not a live stream.

| Dashboard | Card ID | Width × height |
| :--- | :--- | :--- |
| [Deployments](../../web/src/config/dashboards/deployments.ts) (first card) | `deployment-status-1` | 8 × 4 |
| [Main](../../web/src/config/dashboards/main.ts) | `default-6` | 6 × 3 at x=0, y=9 |
| [GitOps](../../web/src/config/dashboards/gitops.ts) (first card) | `gitops-1` | 6 × 3 at x=0, y=0 |
| [Workloads](../../web/src/config/dashboards/workloads.ts) (first card) | `workloads-1` | 6 × 3 at x=0, y=0 |
| [Deploy](../../web/src/config/dashboards/deploy.ts) | `deployment-status-1` | 6 × 4 |

The Add Card menu also offers the card on Main, Workloads and GitOps (each dashboard's `availableCardTypes` includes `deployment_status`).

## Data Sources

- **Primary hook**: [`useCachedDeployments()`](../../web/src/hooks/useCachedData/coreResourceHooks.ts) (line 38), called with no cluster and no namespace. Cache key `deployments:all:all`, refresh category `deployments` — a [60-second interval](../../web/src/lib/cache/cacheStorage.ts) via `REFRESH_RATES`. Demo fallback data comes from `getDemoDeployments()`.
- **Fetch priority**: local agent `GET /deployments` first (response validated through `DeploymentsResponseSchema` / `DeploymentSchema`), falling back to the REST API (`getClusterFetcher()` on `deployments`, or `fetchFromAllClusters` when no cluster is named), with SSE progressive streaming (`fetchViaSSE`) when neither an agent nor a backend is reachable. A `null` agent result means "agent unreachable", not "zero deployments" — the hook falls through to the next source instead of caching an empty list (#23107).
- **Record shape**: [`Deployment`](../../web/src/hooks/mcp/types.workloads.ts) (line 58) — `name`, `namespace`, optional `cluster`, `status: 'running' | 'deploying' | 'failed'`, `replicas`, `readyReplicas`, `progress`, optional `image`, and more.
- **Loading state**: `useCardLoadingState` (from [`CardDataContext`](../../web/src/components/cards/CardDataContext.tsx)) turns the hook's `isLoading` / `isRefreshing` / `isDemoFallback` / `isFailed` / `consecutiveFailures` / `lastRefresh` into the skeleton/empty decisions and reports them to `CardWrapper` for the failure badge.

## Props / Configuration

`DeploymentStatus()` takes no props. All scoping is internal and persisted under the `deployment-status` storage key (status chip via `useStatusFilter`, search/cluster/page state via `useCardData`).

| Setting | Default | Behavior |
| :--- | :--- | :--- |
| Status chip | `all` | `all` / `running` / `deploying` / `failed`, each with a live count. Choice persists in localStorage; changing it resets the page. |
| Search | Empty | Placeholder `t('common.searchDeployments')`. Matches `name`, `namespace`, `cluster` (the display filter); the separate count config also matches `image`. |
| Cluster filter | All clusters | `CardClusterFilter` dropdown; a `n/m` badge shows how many of the available clusters are selected. |
| Sort | Status, ascending | Status orders `failed` < `deploying` < `running` (failed first). Name and cluster use `localeCompare`. Direction toggles through `CardControls`. |
| Page size | 5 | `Pagination` with a page-size control; choosing `unlimited` hides the paginator. |

## UI States

- **Loading** — a header skeleton, a pill-row skeleton and three 70-pixel row skeletons fill the card; existing results stay mounted during refresh.
- **Empty fleet** — `CardEmptyState` with a `Layers` icon, "No deployments found" and "Deploy workloads to your clusters to see their status here.", shown when the globally filtered data is empty.
- **Empty after filters** — an inline "No deployments match the current filters" message when the status chip or search empties the page while data exists.
- **Loaded** — the header shows the total count ("`n` deployments"), the cluster indicator when a cluster filter is active, the cluster dropdown, and the sort/page controls.

## Logic & Patterns

1. **Count before you filter.** Status-chip counts come from `useCardFilters` over the *global* (cluster-filtered) list, so each chip shows the true population even while another chip is selected.
2. **Read the row.** Each row leads with a `ClusterBadge`, the namespace and a status icon (green `CheckCircle` running, yellow `Clock` deploying, red `XCircle` failed), then the deployment name, the image tag from `extractImageTag` (`'unknown'` without an image, `'latest'` untagged, long digests truncated — see [`lib/gpu.ts`](../../web/src/lib/gpu.ts) line 31), and "`readyReplicas`/`replicas` ready". A thin progress bar at the bottom of the row fills to `deployment.progress` in the status color. A `ChevronRight` appears on hover.
3. **Open deployment details.** Rows are keyboard-operable (`role="button"`, `tabIndex={0}`, Enter/Space) and click through to `drillToDeployment(cluster, namespace, name, { status, version, replicas, readyReplicas, progress })`. A missing cluster displays as `unknown`.
4. **AI actions on failures.** [`CardAIActions`](../../web/src/lib/cards/CardComponents.tsx) renders on `failed` rows only, passing the Deployment resource, the issue "`readyReplicas`/`replicas` replicas ready" and the image/progress as additional context.
5. **Stable references.** `FILTER_CONFIG`, `CARD_DATA_FILTER_CONFIG` and `CARD_DATA_SORT_CONFIG` are hoisted to module scope (with a code comment explaining why): inline objects passed into `useCardData` invalidated its `useMemo` deps every render and caused "Maximum update depth exceeded" on the Main dashboard's `default-6` card (#6232).

## Notes

- **Declarative config divergence** — [`config/cards/deployment-status.ts`](../../web/src/config/cards/deployment-status.ts) declares a six-column *table* (cluster/namespace/name/ready/total/status, `pageSize: 10`, `defaultSort: 'name'`) and sets `isLive: true`, while the shipped component renders a row *list* with page limit 5, default sort status-failed-first, and is absent from the registry's `liveDataCards` set. The dashboards above use the React component; this page documents what ships.
- **Translations** — the title "Deployment Status" and description "Detailed status of deployments including replicas and conditions." live in [`locales/en/cards.json`](../../web/src/locales/en/cards.json) (titles line 257, descriptions line 439) and the search placeholder in [`locales/en/common.json`](../../web/src/locales/en/common.json) (`common.searchDeployments`, line 3564). Most row, chip and empty-state text is English literals in the component — partial i18n, like [PodHealthTrend](PodHealthTrend.md).
- **Tests** — [`__tests__/DeploymentStatus.test.tsx`](../../web/src/components/cards/__tests__/DeploymentStatus.test.tsx) covers 32 tests across 10 describes: loading, empty, list rendering (including image-tag edge cases), status pills, drill-down arguments, pagination, UI controls and the `useCardLoadingState` integration.

# DeploymentStatus

## Purpose

Use **Deployment Status** to see every deployment in the fleet and how its rollout is going. For example, filter to `failed`, search for a workload by name and click it to open its detail panel with status, image, replicas and progress. The card is the first card of the Deployments dashboard and also sits on the main landing dashboard, so it is often the first place an evaluator looks.

The [card registry](../../web/src/components/cards/cardRegistry.core.ts) lazy-loads [DeploymentStatus](../../web/src/components/cards/DeploymentStatus.tsx) from the shared `deploy-bundle` via `safeLazy` (registry map entry `deployment_status`, chunk preloader at line 249, default width 6 in the width table at line 300). The type also appears in the checked-in [manifest](../../web/src/components/cards/card-registry-manifest.json). It is outside the `liveDataCards` set - it refreshes on the deployments cache, not a live stream.

| Dashboard | Card ID | Width × height |
| :--- | :--- | :--- |
| [Deployments](../../web/src/config/dashboards/deployments.ts) (first card) | `deployment-status-1` | 8 × 4 |
| [Main](../../web/src/config/dashboards/main.ts) | `default-6` | 6 × 3 at x=0, y=9 |
| [GitOps](../../web/src/config/dashboards/gitops.ts) | `gitops-1` | 6 × 3 at x=0, y=0 |
| [Workloads](../../web/src/config/dashboards/workloads.ts) | `workloads-1` | 6 × 3 at x=0, y=0 |
| [Deploy](../../web/src/config/dashboards/deploy.ts) | `deployment-status-1` | 6 × 4 |

The Add Card menu also offers Deployment Status on Main, GitOps and Workloads (`availableCardTypes` in each dashboard config).

## Data Sources

- **Primary hook**: [`useCachedDeployments()`](../../web/src/hooks/useCachedData/coreResourceHooks.ts) with no arguments - all clusters, all namespaces. Cache key `deployments:<cluster|all>:<namespace|all>`, refresh category `deployments`. The hook tries the local agent first, then the backend REST endpoint, then SSE for progressive updates; if no source is available the fetcher throws so the cache keeps prior results and retries.
- **Type**: [`Deployment`](../../web/src/hooks/mcp/types.workloads.ts) - `name`, `namespace`, optional `cluster`, `status: 'running' | 'deploying' | 'failed'`, `replicas`, `readyReplicas`, `progress`, optional `image` and message.
- **Loading state**: `useCardLoadingState` (via `CardDataContext`) reports loading, refresh time, demo fallback and failure state to `CardWrapper`, which renders the shared badges.
- **Filter counts**: a separate `useCardFilters` pass over the raw data (`FILTER_CONFIG`) supplies the live status-chip counts.

## Props / Configuration

`DeploymentStatus()` takes no props at all. All filtering, sorting and pagination is internal and persisted.

| Setting | Default | Behavior |
| :--- | :--- | :--- |
| Status filter | all | Chip row `all / running / deploying / failed`, each with a live count from globally filtered data; active chip is purple. Stored under the `deployment-status` key. |
| Search | (empty) | Matches `name`, `namespace`, `cluster` (`CARD_DATA_FILTER_CONFIG`). |
| Cluster filter | all | `CardClusterFilter` dropdown with an `n/m` selected-of-total indicator. |
| Sort | status, ascending | `statusOrder` puts failed first, then deploying, then running. Also name and cluster. Direction toggles through `CardControls`. |
| Page size | 5 | `Pagination` footer with page-size control; choosing `unlimited` hides the paginator. Changing filters resets the page. |

## UI States

- **Loading** - a custom skeleton: header bar, filter row and three 70-pixel rounded rows. Existing results stay visible during a background refresh.
- **Empty** - `CardEmptyState` (Layers icon, "No deployments found", "Deploy workloads to your clusters to see their status here.") only when the globally filtered list is empty.
- **No matches** - when the status chip or search empties the page while data exists, an inline "No deployments match the current filters" message keeps the controls available.
- **Loaded** - header shows the total count; rows as below.

## Logic & Patterns

1. **Three filter layers.** The status chip pre-filters the array before `useCardData` runs; `useCardData` then applies search and cluster filter; the chip counts come from a `useCardFilters` pass over the unfiltered data, so counts always reflect the whole fleet view.
2. **Read the row.** Cluster badge + namespace + status icon on the first line, deployment name, image tag via [`extractImageTag`](../../web/src/lib/gpu.ts) (`'unknown'` for no image, `'latest'` for untagged, long digests truncated), `readyReplicas/replicas ready`, a colored progress bar (`deployment.progress`, green/yellow/red by status), and a hover-reveal `ChevronRight`. Rows are keyboard-operable (`role="button"`, `tabIndex={0}`, Enter/Space).
3. **Drill down.** Clicking a row calls `drillToDeployment(cluster, namespace, name, { status, version, replicas, readyReplicas, progress })`, where `version` is the extracted image tag.
4. **AI actions on failed rows only.** [`CardAIActions`](../../web/src/lib/cards/CardComponents.tsx) offers Diagnose / Repair / Ask for rows whose status is `failed`, passing the Deployment resource plus a `Failed` issue naming the replicas-ready shortfall and `image` / `progress` context.
5. **Stability pattern.** Both filter configs and the sort config are hoisted to module scope, with a code comment explaining why: passing inline objects into `useCardData` invalidated its `useMemo` deps every render and caused "Maximum update depth exceeded" on the home dashboard's `default-6` card.

## Notes

- **Declarative config divergence**: `web/src/config/cards/deployment-status.ts` declares a six-column table (cluster / namespace / name / ready / total / status, `pageSize: 10`, `defaultSort: 'name'`) and `isLive: true`, while the shipped component renders a row list with page limit 5, default sort status-failed-first, and is absent from the registry's `liveDataCards` set. This page documents what ships (the component); the config serves the YAML card builder.
- **Translations** - title "Deployment Status" and description "Detailed status of deployments including replicas and conditions." live in `web/src/locales/en/cards.json` (titles line 257, descriptions line 439); the search placeholder is `common.searchDeployments` (`common.json` line 3564). Most row and chip text is English literals in the component - partial i18n, like PodHealthTrend.
- [Component tests](../../web/src/components/cards/__tests__/DeploymentStatus.test.tsx) cover 32 tests across 9 describes: loading, empty, list rendering including image-tag edge cases, status pills, drill-down arguments, pagination, UI controls and the `useCardLoadingState` integration.

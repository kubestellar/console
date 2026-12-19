# DeploymentProgress

## Purpose

Use **Deployment Progress** to watch rollouts while they converge. For example, open the Deployments dashboard while a rollout is underway, filter to `deploying` and click a row to open the deployment's detail panel with status, image tag, replica counts and progress. The card is the third card of the Deployments dashboard and also sits on the Deploy dashboard. On a settled fleet its main state is the healthy "All deployments are fully satisfied" summary, so treat that as the primary view, not an edge case.

The [card registry](../../web/src/components/cards/cardRegistry.core.ts) lazy-loads [DeploymentProgress](../../web/src/components/cards/DeploymentProgress.tsx) from the shared `deploy-bundle` via `safeLazy` (registry map entry `deployment_progress` at line 128, chunk preloader at line 248, default width 5 in the width table at line 299). **The card ships in two registries**: it is registered a second time in [cardRegistry.cluster.ts](../../web/src/components/cards/cardRegistry.cluster.ts) (line 69, chunk preloader at line 94, width 5 at line 129), so it is available from both the core and cluster registries. The type also appears in the checked-in [manifest](../../web/src/components/cards/card-registry-manifest.json) (`cardTypes` index 78 of 361). It is outside the `liveDataCards` set - it refreshes on the deployments cache, not a live stream.

| Dashboard | Card ID | Width × height |
| :--- | :--- | :--- |
| [Deployments](../../web/src/config/dashboards/deployments.ts) (third card) | `deployment-progress-1` | 6 × 3 |
| [Deploy](../../web/src/config/dashboards/deploy.ts) | `deployment-progress-1` | 5 × 4 with title "Deployment Progress" |

The card is not offered in any dashboard's Add Card menu (`availableCardTypes`) and is not on Workloads or Main.

## Data Sources

- **Primary hook**: [`useCachedDeployments(cluster, namespace)`](../../web/src/hooks/useCachedData/coreResourceHooks.ts) - the same hook as both suite siblings (Deployment Status, Deployment Issues). Cache key `deployments:<cluster|all>:<namespace|all>`, refresh category `deployments`, agent → REST → SSE progressive fallback. **The derivation is what differs**: the card filters to rollouts still converging (next section).
- **Type**: [`Deployment`](../../web/src/hooks/mcp/types.workloads.ts) - `name`, `namespace`, optional `cluster`, `status: 'running' | 'deploying' | 'failed'`, `replicas`, `readyReplicas`, `progress` (0-100), optional `image` and `age`.
- **Loading state**: `useCardLoadingState` reports loading, refresh, demo fallback and failure state to `CardWrapper`, which renders the shared badges; existing rows stay visible during a background refresh.

## Props / Configuration

`DeploymentProgress` is an unwrapped export (no `DynamicCardErrorBoundary`, unlike its suite sibling DeploymentIssues) that takes an optional `config` prop accepting `cluster` and `namespace` strings for scoping the data hook; unplaced cards run fleet-wide.

| Setting | Default | Behavior |
| :--- | :--- | :--- |
| Status filter | all | Chip row `all / running / deploying / failed`, each with a live count, active chip purple. Applied **before** `useCardData`; changing it resets the page. |
| Search | (empty) | Matches `name`, `namespace`, `cluster` via `CardSearchInput` with the `common.searchDeployments` placeholder. Stored under the `deployment-progress` key. |
| Cluster filter | all | `CardClusterFilter` dropdown with an `n/m` selected-of-total indicator. |
| Sort | status, ascending | `statusOrder` puts failed first, then deploying, then running. Also name and cluster. Direction toggles through `CardControls`. |
| Page size | 5 | `Pagination` footer; `unlimited` hides the paginator. Changing filters resets to page 1. |

## UI States

- **Loading** - `CardWrapper` renders the shared skeleton via `useCardLoadingState`; the component has no custom loading UI. Existing results stay visible during a background refresh.
- **Error with no data** - the raw hook error string centered in the card body when data is empty and the hook carries an error.
- **Empty** - plain "No deployments found" centered when the fleet has no deployments at all.
- **Healthy empty state** - green `CheckCircle` with `t('deploymentProgress.allSatisfied')` ("All deployments are fully satisfied") plus an "N deployments at desired replica count" line, shown when no rollout is converging - on a settled fleet this is the card's main state.
- **Filtered to zero** - "No deployments match the current filters" keeps the controls available while the status chip or search empties the page.
- **Loaded** - header shows the progressing count, status chips with live counts, a `RefreshIndicator` (stale after 5 minutes, `staleThresholdMinutes`), and rows as below.

## Logic & Patterns

1. **The pre-filter is the card's identity.** `progressingDeployments = deployments.filter((d) => (d.readyReplicas ?? 0) < (d.replicas ?? 0))` (line 115) - the card shows **only rollouts still converging**, not the whole fleet; everything downstream (status-chip counts, the list, the "all satisfied" state) runs off that derived list. Status-chip counts are computed from the progressing set *before* the status filter applies, so the chips always reflect the whole progressing view.
2. **Read the row.** Hand-rolled clickable rows (`role="button"`, `tabIndex={0}`, Enter/Space, hover-reveal `ChevronRight`) carry `ClusterBadge` + namespace + status icon, the deployment name, the image tag via [`extractImageTag`](../../web/src/lib/gpu.ts), `readyReplicas/replicas ready`, a colored progress bar (`deployment.progress`, green/yellow/red by status) and an `Age:` line when present.
3. **Drill down.** Clicking a row calls `drillToDeployment(cluster, namespace, name, { status, version, replicas, readyReplicas, progress })`, where `version` is the extracted image tag and the cluster falls back to `'unknown'`.
4. **Stability pattern.** The #6119 comment: filter/sort configs and the `useCardData` config object are hoisted/memoized (module-scope `CARD_DATA_FILTER_CONFIG` / `CARD_DATA_SORT_CONFIG`, `useMemo` for the status-filtered array and the card data config) because inline objects caused "Maximum update depth exceeded" on the deployments card - the same fix family as #6232's DeploymentStatus.

## Notes

- **Declarative config divergence**: `web/src/config/cards/deployment-progress.ts` declares `dataSource.hook: 'useDeploymentProgress'` - a hook that **does not exist** (the component uses `useCachedDeployments`; the common divergence, unlike sibling `deployment_issues` whose config matched) - a four-column list (name/namespace/progress/status, `pageSize: 8`, `defaultWidth: 5`) while the component renders row list with page limit 5, and `isLive: true` while the type is absent from the registry's `liveDataCards` set. This page documents what ships.
- **Freshness quirk**: `lastUpdated` is forced to `null` in demo fallback so a stale "Updated X ago" never shows against demo data (code comment "followup: hide timestamp in demo mode" - the hook can preserve `lastRefresh` from a prior live session).
- **Translations** - title "Deployment Progress" and description "Real-time deployment rollout progress and status." live in `web/src/locales/en/cards.json` (titles line 256, descriptions line 438); `deploymentProgress.allSatisfied` is a one-key family at `common.json` line 3532; search placeholder `common.searchDeployments` at `common.json` line 3564. Most row and chip text is English literals in the component - partial i18n, like DeploymentStatus.
- [Component tests](../../web/src/components/cards/__tests__/DeploymentProgress.test.tsx) cover 7 tests (render, loading-state integration, demo/non-demo, fetch failure, background refresh with cached data, demo fallback reporting), plus an older 2-test smoke file [DeploymentProgress.test.tsx](../../web/src/components/cards/DeploymentProgress.test.tsx) (render, cluster-config prop).

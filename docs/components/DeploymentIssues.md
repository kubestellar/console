# DeploymentIssues

## Purpose

Use **Deployment Issues** to find rollouts that are stuck. For example, search for `ReplicaFailure`, sort by status and click a row to open the deployment's detail panel with its replica shortfall. Rows are the red list an operator reads when a rollout is not converging; the card is the second card of the Deployments dashboard, beside the suite's flagship Deployment Status.

The [card registry](../../web/src/components/cards/cardRegistry.core.ts) lazy-loads [DeploymentIssues](../../web/src/components/cards/DeploymentIssues.tsx) from the shared `deploy-bundle` via `safeLazy` (registry map entry at line 127, chunk preloader at line 247, default width 6 at line 298). **The card ships in two registries**: it is registered a second time in [cardRegistry.cluster.ts](../../web/src/components/cards/cardRegistry.cluster.ts) (line 70, width 6 at line 129), so it is available from both the core and cluster registries. The type also appears in the checked-in [manifest](../../web/src/components/cards/card-registry-manifest.json). It is outside the `liveDataCards` set - it refreshes on the deployments cache, not a live stream.

| Dashboard | Card ID | Width × height |
| :--- | :--- | :--- |
| [Deployments](../../web/src/config/dashboards/deployments.ts) (second card) | `deployment-issues-1` | 4 × 3 |
| [Workloads](../../web/src/config/dashboards/workloads.ts) | `workloads-2` | 6 × 3 at x=6, y=0 |
| [Deploy](../../web/src/config/dashboards/deploy.ts) | `deployment-issues-1` | 6 × 4 |

The Add Card menu also offers Deployment Issues on Workloads (`availableCardTypes`).

## Data Sources

- **Derived, not fetched**: [`useCachedDeploymentIssues(cluster?, namespace?)`](../../web/src/hooks/useCachedData/coreIssueHooks.ts) (line 109) wraps `useCachedDeployments` and derives the issue list client-side - it filters to deployments where `readyReplicas < replicas` (null-safe via `?? 0` / `?? 1`) and maps each to `{ name, namespace: namespace || 'default', cluster, replicas, readyReplicas, reason: getDeploymentIssueReason(status), message }`. The reason is `DeploymentFailed` for `failed`, `Progressing` for `deploying`, and `ReplicaFailure` otherwise. Cache key and fetch priority are the deployments hook's (`deployments:<cluster|all>:<namespace|all>`, agent → REST → SSE progressive).
- **Type**: [`DeploymentIssue`](../../web/src/hooks/mcp/types.workloads.ts) - `name`, `namespace`, optional `cluster`, `replicas`, `readyReplicas`, optional `reason`, optional `message`.
- **Loading state**: `useCardLoadingState` reports loading, refresh, demo fallback and failure state to `CardWrapper`.
- **Optional scoping**: the component reads `config.cluster` / `config.namespace` and passes them to the hook; unplaced cards run fleet-wide.

## Props / Configuration

`DeploymentIssues` is a thin export that wraps `DeploymentIssuesInternal` in a `DynamicCardErrorBoundary` (unlike its suite sibling DeploymentStatus, which is unwrapped - the boundary keeps a card failure from taking down the dashboard grid). The optional `config` prop accepts `cluster` and `namespace` strings for scoping.

| Setting | Default | Behavior |
| :--- | :--- | :--- |
| Search | (empty) | Matches `name`, `namespace`, `cluster`, `reason`, `message`. Stored under the `deployment-issues` key. |
| Cluster filter | all | `CardControlsRow` cluster filter with a selected/total indicator. |
| Sort | status, ascending | Reason string compare; also name and cluster. Direction toggles. |
| Page size | 5 | `CardPaginationFooter`; `unlimited` hides the footer. Changing filters resets the page. |

## UI States

- **Loading** - a list `CardSkeleton` with header and three 100-pixel rows. Existing results stay visible during a background refresh.
- **Failed with no data** - error `CardEmptyState` (AlertTriangle, "Failed to load deployment data", with the hook error or "Deployment API is unavailable"). Note both failure strings use inline defaults rather than cards.json keys.
- **Healthy empty state** - a green `CardEmptyState` (CheckCircle, "All deployments healthy" / "No issues detected") when there is no data at all - the card's most-used state on a healthy fleet.
- **Filtered to zero** - "No deployment issues match the current filters" while the controls stay available.
- **Loaded** - a red `StatusBadge` with the issue count, a `RefreshIndicator` (stale after 5 minutes, `staleThresholdMinutes`), red-tinted rows (blue for the reason `Progressing`), and `LimitedAccessWarning` at the footer when the hook carries an error but data still shows.

## Logic & Patterns

1. **Read the row.** Each red-tinted `CardListItem` (`bg-red-500/10`) carries the reason icon in a red chip, `ClusterBadge` + namespace, the deployment name, a red `StatusBadge` with the reason (chip, row and badge are blue when the reason is `Progressing`, a rollout that is under way), `readyReplicas/replicas ready`, and a truncated message.
2. **Reason icons.** `getIssueIcon` maps the `reason` string - contains `Unavailable` → AlertCircle, `Progressing` → Clock, `ReplicaFailure` → Scale, else AlertTriangle - each with a translated tooltip. The derived hook only ever produces `DeploymentFailed`, `Progressing` or `ReplicaFailure`, so the Unavailable arm serves other callers of the pattern.
3. **Drill down.** Clicking a row calls `drillToDeployment(cluster, namespace, name, { replicas, readyReplicas, reason, message })`; rows without a cluster do not drill (the handler returns early).
4. **AI actions on every row.** [`CardAIActions`](../../web/src/lib/cards/CardComponents.tsx) offers Diagnose / Repair / Ask with the Deployment resource (cluster falling back to `default`), the reason as the issue and the replica counts as additional context.
5. **Stability pattern.** The filter/sort configs are hoisted to module scope (#6119): inline objects into `useCardData` caused "Maximum update depth exceeded" on the deployments card, the same fix family as #6232's DeploymentStatus.

## Notes

- **Declarative config**: `web/src/config/cards/deployment-issues.ts` declares `dataSource.hook: 'useCachedDeploymentIssues'` - which **matches** the shipped hook (rare; most cards diverge) - and `pageSize: 5` matching `DEFAULT_PAGE_LIMIT`, but it declares a five-column list (cluster/namespace/name/reason/ready) while the component renders `CardListItem` rows. This page documents what ships.
- **Translations** - title "Deployment Issues" and description "Active deployment problems such as failed rollouts or image pull errors." live in `web/src/locales/en/cards.json` (titles line 258, descriptions line 440), and the `deploymentIssues.*` string family at line 2731 (21 keys including `_one`/`_other` plurals and the crashLoopBackOff/imagePullBackOff/oomKilled/pendingScheduling keys the tests exercise). The two failure-state strings carry inline defaults instead of cards.json keys.
- [Component tests](../../web/src/components/cards/__tests__/DeploymentIssues.test.tsx) cover 11 tests: render, loading-state integration, skeleton, empty, demo mode, undefined-issues safety, non-demo, fetch failure, background refresh with cached data, demo fallback reporting, and filters that match nothing.

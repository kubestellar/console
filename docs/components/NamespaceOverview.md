# NamespaceOverview

## Purpose

Provides a selection-driven health summary for a single Kubernetes namespace. The user picks a cluster and namespace; the card then shows cluster status, a health badge, two clickable stat tiles (Pods with Issues and Deployment Issues), up to three deployment issues and up to three pod issues, and a footer repeating the selected scope. Issue rows and stat tiles drill directly to the corresponding pod or deployment.

Registration: card type `namespace_overview` maps to the `NamespaceOverview` component in `web/src/components/cards/cardRegistry.core.ts` (lazy entry via `safeLazy` at line 51, registry map at line 151, chunk preloader at line 264, default width 6 in the width table at line 317). It also appears in `web/src/components/cards/card-registry-manifest.json` (`cardTypes` index 214 of 361) and is NOT in the `liveDataCards` set.

Dashboard placements:
- Pods (`web/src/config/dashboards/pods.ts`): `namespace-overview-1`, 6x3, last card.
- Data Residency (`web/src/config/dashboards/data-residency.ts`): `dr-namespace-overview`, 4x3, line 14.

Files:
- `web/src/components/cards/NamespaceOverview.tsx`: the card implementation (358 lines, plain function component `NamespaceOverview({ config })`, not memoized and not wrapped in `DynamicCardErrorBoundary` - unlike TopPods).
- `web/src/config/cards/namespace-overview.ts`: declarative card configuration (see Notes on its divergence from the rendered component).

## Data Sources

- **Cluster list**: `useClusters()` from `web/src/hooks/useMCP` supplies `deduplicatedClusters`, per-cluster `reachable`, and the loading, refreshing, failed and consecutive-failure flags.
- **Namespaces**: `useCachedNamespaces(selectedCluster || undefined)` from `web/src/hooks/useCachedData` (defined in `web/src/hooks/useCachedK8sResources.ts` line 261) - cache key `namespaces:<cluster|all>`, refresh category `namespaces`.
- **Pod issues**: `useCachedPodIssues(selectedCluster)` from `web/src/hooks/useCachedData` (`coreIssueHooks.ts` line 28) - cache key `podIssues:<cluster|all>:<namespace|all>`, sorted by restarts descending.
- **Deployment issues**: `useCachedDeploymentIssues(selectedCluster)` (`coreIssueHooks.ts` line 109) - derived, not fetched: wraps `useCachedDeployments` and filters to deployments where `readyReplicas < replicas`, mapping each to `{ name, namespace, cluster, replicas, readyReplicas, reason: 'DeploymentFailed' | 'Progressing' | 'ReplicaFailure', message }`.
- **Global filters**: `useGlobalFilters()` supplies `selectedClusters` and `customFilter`; both narrow the cluster list.
- **Loading and demo state**: `useCardLoadingState` and `useCardDemoState` report combined loading/refreshing/demo/failure state to `CardWrapper`. `isFailed` is true when any of the four sources fails, and `consecutiveFailures` is the maximum across them.

## Props / Configuration

`config?: { cluster?: string; namespace?: string }` provides card-level overrides for the two selectors. Values initialize from `config?.cluster` / `config?.namespace`, falling back to persisted `localStorage` keys `STORAGE_KEY_NS_OVERVIEW_CLUSTER` / `STORAGE_KEY_NS_OVERVIEW_NAMESPACE` (`web/src/lib/constants/storage`, #3115), falling back to `getDefaultClusterSelection(clusters)`. Selections persist on change through `safeSetItem`; choosing a cluster resets the namespace to `''`, and the first namespace auto-selects once a cluster is chosen (#3113).

| Setting | Default | Description |
| :--- | :--- | :--- |
| Cluster selector | Persisted / `config.cluster` / default cluster | `<Select>` over reachable clusters that pass the global cluster filter. |
| Namespace selector | Persisted / `config.namespace` / first namespace | `<Select>` over namespaces for the selected cluster; resets when the cluster changes. |
| Card size | 6 × 3 | Default width 6 in the registry; Data Residency overrides to 4 × 3. |

## UI States

- **Loading**: a two-column skeleton while `showSkeleton` is true.
- **Empty**: `namespaceOverview.noNamespaces` / `connectToClusters` when `showEmptyState` is true.
- **Needs selection**: when either selector is empty, the header badge is gray "Awaiting selection" (`healthPending`) and the body shows `namespaceOverview.selectClusterAndNamespace`.
- **Healthy**: green header badge "Healthy" (`healthHealthy`) and a green check circle with `namespaceHealthy` / `noIssuesDetected` / `allHealthy`.
- **Issues detected**: red header badge "Issues detected" (`healthIssues`) when pod or deployment issues exist in the selected namespace.
- **Error / refresh / demo**: `isFailed` and `consecutiveFailures` are reported to `useCardLoadingState`, so `CardWrapper` shows the failure badge; demo fallback flags from the hooks are reported the same way.

## Logic & Patterns

- **Selection model (the core pattern)**: cluster and namespace `<Select>` controls initialize from config props, then persisted storage, then the default cluster selection. The cluster list is filtered by `useGlobalFilters` (selected-clusters set plus a custom text filter over name and context). Cluster changes clear the namespace; when a cluster is chosen and no namespace is selected, the first namespace is auto-selected (#3113).
- **Namespace scoping**: pod and deployment issues returned for the cluster are filtered client-side to the selected namespace, with array-safety guards against undefined hook returns (#9889).
- **Header badges**: `getClusterState(cluster.reachable, cluster.reachable, undefined, undefined, undefined, clustersRefreshing)` feeds `ClusterStatusBadge`; `StatusBadge` shows three states derived from `needsSelection` (gray "Awaiting selection"), `hasNamespaceIssues` (red "Issues detected"), or otherwise green "Healthy", using `namespaceOverview.healthPending`, `healthIssues`, `healthHealthy` and their `Title` variants.
- **Stats tiles**: two clickable tiles - "Pods with Issues" (count, red-tinted when > 0, `Box` icon, click drills to the first pod issue) and "Deployment Issues" (count, `Activity` icon, click drills to the first deployment issue). Clicks call `useDrillDownActions().drillToPod(selectedCluster, issue.namespace, issue.name)` or `drillToDeployment(...)`.
- **Issues list**: up to 3 deployment issues (AlertTriangle, name, `readyReplicas/replicas` on the right, click drills) followed by up to 3 pod issues (AlertTriangle, name, red `StatusBadge` with status, click drills).
- **Scope badge and footer**: a blue-tinted `ClusterBadge` + `/namespace` strip with a `viewingNamespace` tooltip; the footer repeats the cluster and namespace with `Server` / `Layers` icons.
- **AI integration**: none.

## Notes

- **Declarative config divergence**: `web/src/config/cards/namespace-overview.ts` declares `dataSource.hook: 'useNamespaceOverview'` (a hook that does not exist in the component) and a four-stat grid (Pods / Deployments / Services / ConfigMaps) that the rendered component does not show - it ships two stats (Pods with Issues, Deployment Issues). This page documents the shipped component.
- **Component packaging**: `NamespaceOverview` is a plain function component, not memoized and not wrapped in `DynamicCardErrorBoundary` (unlike TopPods). It is excluded from the `liveDataCards` set because it is a selection-driven summary rather than a live-stream card.
- **Translations**: the card title "Namespace Overview" and description "Summary of resources within a namespace." live in `web/src/locales/en/cards.json`; the `namespaceOverview.*` string family is at line 4408 (23 keys, all translated).
- **Tests to read for behavior**: `web/src/components/cards/__tests__/NamespaceOverview.test.tsx` has 12 tests covering rendering, the cluster/namespace selector behavior, localStorage persistence, auto-select, demo mode, issue filtering, the healthy state and drill-down calls.

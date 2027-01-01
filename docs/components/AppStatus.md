# AppStatus

## Purpose

Use **Workload Status** to read application health as per-app counts across clusters, not per-deployment rows: each row is one application name, its healthy/warning/pending instance counts as three colored indicators, and the cluster badges it is deployed on. Open a dashboard carrying it and scan the yellow and blue counts first (apps needing attention sort to the top by default), then read an app's cluster badges for blast radius. It is the first-INVENTORY-section list-card specimen whose whole transform is folding per-cluster deployment rows into per-app status counts.

The English card title is "Workload Status" (`cardTitles.ts` line 19 in `web/src/components/cards/`; description "Status of workloads across clusters with health indicators." at `cardDescriptions.ts` line 16; `cardIcons.ts` line 24 pairs the Box icon with `text-purple-400`; catalog entry "Workload health overview" with the `donut` visualization at `cardCatalog.ts` line 104).

## Data Sources

- **Deployments**: `useCachedDeployments()` (`web/src/hooks/useCachedData/coreResourceHooks.ts` line 38, cache key `deployments:all:all`, category `deployments`) - the cached deployments feed with demo fallback `getDemoDeployments()` (`web/src/hooks/useCachedData/demoData.ts` line 201, six rows across four clusters: three `running`/ready, three `deploying`/not-ready, so demo mode shows both healthy and pending apps). The hook supplies `isLoading`, `isRefreshing`, `isDemoFallback`, `isFailed`, `consecutiveFailures` and `lastRefresh`.
- **Global filters**: `useGlobalFilters()` (line 65) - `filterByCluster` scopes the fleet, `customFilter` is the global text filter.
- **Card-local cluster filter**: `useLocalClusterFilter({ storageKey: 'app-status' })` (line 72, `web/src/lib/cards/cardFilters.ts` line 86) - a per-card cluster selection persisted under the `kubestellar-card-filter:` prefix.
- **Card framework**: `useCardData` for search/sort/pagination, `useCardLoadingState` for the skeleton/empty report, `useDrillDownActions().drillToDeployment` for row drill-down.
- **Provider priority**: the cached deployments hook (agent, then SSE/REST across clusters); demo data only through the hook's own fallback.

## Props / Configuration

The component takes an (ignored) `config` prop (`interface AppStatusConfig` is an empty placeholder). Its effective controls:

| Setting | Default | Behavior |
| :--- | :--- | :--- |
| Sort | `status` desc | Status / Name / Clusters (`SORT_OPTIONS`, line 16); the status comparator weights `warning x 10 + pending` (line 24), so apps with warnings outrank apps that are merely pending. |
| Search | (none) | `useCardData` search over `searchFields: ['name', 'namespace']` plus a `customPredicate` that also matches cluster names (lines 150-154) - searching a cluster name finds its apps. |
| Items per page | 5 | `defaultLimit: 5` (line 159). |
| Cluster filter | all | Card-local dropdown (storage key `app-status`), applied inside the grouping memo. |

| Placement | Card ID | Size (width x height) |
| :--- | :--- | :--- |
| Demo dashboard (`dashboardUtils.ts` line 120) | `demo-7` | 4 x 2 |
| "Application Monitoring" template (`templates.ts` line 215, first card) | - | 4 x 2 |

No shipped dashboard config file places this card; the `donut` visualization fallback maps to it (`dashboardUtils.ts` line 38), the "app"/"application" NLP pattern resolves to it (`cardConfigData.ts` line 35), and the config-declared default is `4 x 3` (`app-status.ts`).

## UI States

- **Loading**: `CardSkeleton rows={5} type="list" showSearch` when `isLoading && !hasData` (the `useCardLoadingState` report at line 57).
- **Empty fleet**: `CardEmptyState` with the Box icon, "No applications found" / "Deploy applications to see their status across clusters." (lines 174-176).
- **Filtered to nothing**: an in-list "No workloads found" message when the search/filters empty the list but data exists (line 219).
- **Demo**: `isDemoFallback` rides `useCardLoadingState` as `isDemoData` (the framework's demo badge).
- **Failure**: `isFailed`/`consecutiveFailures` ride `useCardLoadingState` for the card framework's error surface; the card has no inline error branch.
- **Row anatomy**: app name with a purple Box icon; an "N clusters" count (total instances); `CardAIActions` (Diagnose/Repair/Ask) only for apps with warning or pending instances; three count indicators - green CheckCircle (healthy), yellow AlertTriangle (warning), blue Clock (pending) - each with a per-instance tooltip; then one `ClusterBadge` per cluster (lines 239-302). A `RefreshIndicator` sits above the list.

## Logic & Patterns

1. **The grouping memo and the two-layer cluster filter** (lines 75-110): `filterByCluster` (the global selection) is applied first, then the card-local filter (`localClusterFilter.length === 0 || localClusterFilter.includes(dep.cluster)`), and only then are the surviving deployments folded into per-name `AppData` entries - so the status counts cover only the selected clusters. Cluster names are normalized by splitting the alias prefix on `/`. This is why `useCardData`'s own filter config declares **no `clusterField`**: the grouped `clusters` field is an array, so the cluster filters must run before grouping, not on the grouped rows.
2. **The status rule** (lines 94-102): `running` with `readyReplicas === replicas` counts healthy; `deploying` or `readyReplicas < replicas` counts pending; `failed` counts warning; everything else counts healthy. Note the precedence: a `failed` deployment with unready replicas counts **pending**, not warning, because the pending arm is tested first.
3. **The first-cluster drill-down trade-off** (#16050): clicking a row (or its keyboard equivalent - the row is a focusable `role="button"` with Enter/Space handling) drills to `drillToDeployment(appClusters[0], namespace, name)`, and `CardAIActions` also targets `appClusters[0]`. An app deployed to many clusters is inspected on its first cluster only; both sites carry the `#16050` future-enhancement comment (a cluster-selector modal). Recorded, not fixed - the same trade-off the issue asks the page to teach.
4. **The ghost hook.** The card HAS a declarative config - `web/src/config/cards/app-status.ts` (`dataSource.hook: 'useAppStatus'` at line 15) - but that hook has no implementation anywhere in the tree; its name exists only as a demo-data stub (`DEMO_APP_STATUS` registered under `'useAppStatus'` at `registerHooks/demoData.ts` line 473, a two-row `{ name, namespace, status, pods, cluster }` shape the rendered component never reads) and a migration-set comment (`cardMigrationSets.ts` line 173). The registry renders the bespoke component (`cardRegistry.core.ts` line 127 maps `app_status: AppStatus`; the legacy `pod_status` id at line 176 maps the same component), and there is no `makeUnifiedEntry('app_status')` - the config's stats-grid content, emptyState, loadingState and `isLive` flag are unread metadata: a doc change to them changes nothing the user sees. The same ghost-hook class the EventSummary, EventsTimeline, ClusterMetrics and ClusterComparison pages document.
5. **The inert `isLive` flag.** `app_status` is in NEITHER the core registry's `demoDataCards` (2 members) NOR its `liveDataCards` set (21 members, `cardRegistry.core.ts` lines 223-250), so the config's `isLive: true` never becomes the badge a card renders - the same divergence the ClusterComparison and HPA Status pages record. Do not "fix" the flag while documenting it; the sibling pages set this precedent.
6. **Partial i18n.** The card uses `useTranslation()` and three `t()` calls: `appStatus.noApps` and `appStatus.deployApps` (empty state, both with inline English fallbacks - neither key exists in any locale file) and `cards:appStatus.viewAppDetailsAria` (the `cards` namespace block at `web/src/locales/en/cards.json` line 4468 carries `viewAppDetailsAria` and `searchPlaceholder`). The remaining user-facing strings - the search placeholder "Search workloads...", the in-list "No workloads found", the row tooltip, the "N clusters" count and the icon tooltips - are raw English. All 8 non-English locales carry no `appStatus` block at all, so even the aria label resolves through `fallbackLng: 'en'`.

## Notes (Optional)

- **Registration anchors** (`cardRegistry.core.ts`): `safeLazy` import at line 25; `CARD_COMPONENTS` at line 127 (legacy `pod_status` at line 176 maps the same component); chunk preloader at line 251; `defaultWidths: app_status: 4` at line 300. Manifest `app_status` at zero-based sorted index 9 of 367 in `card-registry-manifest.json`. The type is also a migration-set member (`cardMigrationSets.ts` line 173, comment `// useAppStatus` - a hook that does not exist).
- **Config divergences worth knowing**: the config's `title: 'Application Status'` differs from the rendered "Workload Status" (`cardTitles.ts` line 19); the config's `icon: 'Package'`/`text-blue-400` differs from the rendered Box/`text-purple-400`; the config's stats-grid (`running`/`pending`/`failed` fields) describes a shape the grouped rows never expose.
- **Tests to read**: `web/src/components/cards/__tests__/AppStatus.test.tsx` (26 its across 11 describes: loading state, empty state, app list rendering, drill-down navigation, demo fallback, deployment grouping, pagination, filter results, search and controls, status indicator rendering), plus the split parts `AppStatus.clusterFilter.test.tsx` (3 its: the cluster-count behavior of the filter dropdown) and `AppStatus.multicluster.test.tsx` (3 its under "Multi-cluster guards (#16050)": undefined deployments, undefined `app.clusters`, empty `app.clusters` - the array-safety guards around the grouping memo and the row renderer).
- **Companion docs**: [ClusterMetrics.md](ClusterMetrics.md) for the suite's time-series specimen; [ClusterHealth.md](ClusterHealth.md) for the fleet health rollup; [ClusterComparison.md](ClusterComparison.md) for the multi-select specimen. `docs/components/TEMPLATE.md` defines the section structure this page follows.

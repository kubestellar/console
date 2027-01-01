# GitOpsDrift

## Purpose

Use **GitOps Drift** to find resources whose live cluster state no longer matches what Git declares: one row per drifted resource, colored by the drift severity, carrying the drift type (modified / missing in cluster / not in Git), the cluster and namespace it belongs to, and the Git version it should match. Open the Deploy or GitOps dashboard and read the red high-severity badge first (its count is the fleet's urgent drift), then scan the left-border colors and the git version chips to see how far each resource wandered. It is the first-INVENTORY-section modal-carrying specimen: the only undocumented first-section card that opens a detail modal from a row, remaps its own severity vocabulary onto the global severity filter, and hands the fix off to an AI mission - three integration points no other card in the section combines.

The English card title is "GitOps Drift" (`cardTitles.ts` line 89 in `web/src/components/cards/`; description at `cardDescriptions.ts` line 72 explains drift vs Flux/ArgoCD sync; `cardIcons.ts` line 68 pairs the GitBranch icon with `text-purple-400`; catalog entry "Configuration drift detection" with the `status` visualization at `cardCatalog.ts` line 186).

## Data Sources

- **Drifts**: `useCachedGitOpsDrifts(cluster, namespace)` (`web/src/hooks/useCachedGitOps.ts` line 315) - a standalone cached hook (kept out of the generated SSE family) with cache key `gitopsDrifts:<cluster|all>:<namespace|all>`, category `gitops`, demo fallback `getDemoGitOpsDrifts()` (`web/src/hooks/useCachedData/demoData.ts` line 510, a two-row fixture: one medium `modified` Deployment on `eks-prod-us-east-1`, one low `modified` ConfigMap on `gke-staging`) and fetcher `fetchGitOpsAPI('drifts', ...)` (`web/src/lib/cache/fetcherUtils.ts` line 536, the `/api/gitops/` REST fetcher). The hook supplies `drifts`, `isLoading`, `isRefreshing`, `error`, `isFailed`, `consecutiveFailures`, `isDemoFallback` and `lastRefresh`.
- **Backend path**: `GET /api/gitops/drifts` (`pkg/api/routes_gitops.go` line 24) served by `ListDrifts` (`pkg/api/handlers/gitops/handler.go` line 264), which snapshots the in-memory drift cache populated by `DetectDrift` (via `rememberDrift`) and filters by the optional `cluster`/`namespace` query params. Entries older than `driftCacheTTL` (30 s, line 65) are evicted on read; with no recent detection the endpoint legitimately returns an empty list (#5950). The `GitOpsDrift` struct (line 50) carries `resource`, `namespace`, `cluster`, `kind`, `driftType` (modified|deleted|added), `gitVersion`, `details` and `severity`.
- **Scoping**: the optional `config.cluster` / `config.namespace` props scope both the cache key and the query params.
- **Global filters**: `useGlobalFilters()` - the severity filter and the custom text filter run BEFORE `useCardData` (see Logic & Patterns).
- **Card framework**: `useCardData` for search/sort/pagination, `useCardLoadingState` for the skeleton/empty report.
- **Provider priority**: backend REST only (no SSE, no agent path) - a card whose data exists only after something ran a drift detection.

## Props / Configuration

The component takes an optional `config` prop (`cluster?`, `namespace?`). Its effective controls:

| Setting | Default | Behavior |
| :--- | :--- | :--- |
| Sort | `severity` asc | Severity / Type / Resource / Cluster (`SORT_OPTIONS_KEYS`, line 22); the severity comparator uses `SEVERITY_ORDER` (`high: 0, medium: 1, low: 2`, line 35), so high sorts first. |
| Search | (none) | `useCardData` search over `searchFields: ['resource', 'kind', 'cluster', 'namespace']` (line 143). |
| Items per page | 5 | `defaultLimit: 5` (line 157). |
| Cluster filter | all | `CardClusterFilter` over `useCardData`'s `clusterField: 'cluster'` filter (storage key `gitops-drift`). |

| Dashboard file | Card ID | Size (width x height) | Position (x, y) |
| :--- | :--- | :--- | :--- |
| `deploy.ts` line 26 | `gitops-drift-1` | 6 x 4 | Automatic |
| `gitops.ts` line 66 | `gitops-2` | 6 x 3 | 6, 0 |

The GitOps dashboard also lists `gitops_drift` in `availableCardTypes` (`gitops.ts` line 107), and five templates place it (`templates.ts` lines 113, 142, 156, 640, 672).

## UI States

- **Loading**: a centered spinner (`Loader2`) when `showSkeleton` (the `useCardLoadingState` report at line 69).
- **Empty fleet**: "No drift detected" / "All resources are in sync" with a green GitBranch icon (lines 168-180, `gitOpsDrift.noDriftDetected` / `inSync`).
- **All filtered out**: the same green block, but the sub-line switches to "All drifts filtered out" (`gitOpsDrift.allFiltered`) when `drifts.length > 0` - the distinct message a reader needs to tell "clean fleet" from "your filter hid everything".
- **Error**: the raw error string centered, only when `error && drifts.length === 0` (lines 162-167).
- **Demo**: `isDemoFallback` rides `useCardLoadingState` as `isDemoData` (the framework's demo badge).
- **Header**: high-severity red `StatusBadge` with AlertTriangle ("N critical") and a total-drifts pill, both derived from the pre-`useCardData` filtered list; a `RefreshIndicator` whose `lastUpdated` is `null` in demo mode (see Logic & Patterns).
- **Row anatomy**: drift-type icon in a tinted chip (modified = RefreshCw yellow, deleted = Minus red, added = Plus blue; `driftTypeConfig`, line 38), resource name with kind beneath, a left border colored by severity (`border-l-red/orange/yellow-500`, line 50), `ClusterBadge` + namespace, optional details line, and the Git version as a purple mono chip. The row is a focusable `role="button"` with Enter/Space activation and opens the detail modal on click.

## Logic & Patterns

1. **The severity mapping onto the global filter** (lines 71-77): the card's own `high|medium|low` drift severities are remapped onto the global severity vocabulary before `useGlobalFilters` filters the list - `high -> [critical, high]`, `medium -> [medium]`, `low -> [low, info]`. A reader who selects only "critical" in the global filter still sees the card's high drifts; a reader who wonders why a "high" drift vanished after selecting only "info" needs exactly this mapping to reason about it.
2. **Pre-card filtering runs outside `useCardData`** (lines 91-121): the global severity filter and the global custom text filter (matching resource/kind/cluster/namespace) are applied in a `useMemo` on the raw `drifts` BEFORE the list enters `useCardData`, which then applies its own card-local search, cluster filter, sort and pagination. Two filter layers, two different vocabularies.
3. **The demo-timestamp suppression rule** (lines 211-218): the `RefreshIndicator` hides `lastUpdated` in demo mode because the cached hook can preserve `lastRefresh` from a prior live session - the inline comment names the misleading "Updated X ago" a reader would otherwise see against demo data. The same rule the NetworkOverview page documents (#6265 family).
4. **The detail modal and the AI-mission hand-off**: clicking a row opens `GitOpsDriftDetailModal` (`web/src/components/cards/deploy/GitOpsDriftDetailModal.tsx`, 180 lines), which shows the drift metadata and the "Sync with AI Mission" action; that action closes the modal and calls `useMissions().startMission` with a `repair`-type mission pre-filled with the resource, drift type, severity, git version and details (lines 66-90). The card's fix path is a mission, not an inline edit - the same integration the AppStatus page records as a trade-off, here carried to its conclusion.
5. **The ghost hook, list kind.** The card HAS a declarative config - `web/src/config/cards/gitops-drift.ts` (`dataSource.hook: 'useGitOpsDrift'` at line 21) - but that hook has no implementation anywhere in the tree; the name exists only as a demo-data stub (`registerHooks/demoData.ts` line 440, `{ name: 'useGitOpsDrift', data: DEMO_GITOPS_DRIFT }`). The component actually uses a different, plural-named hook (`useCachedGitOpsDrifts`) - the added twist of this specimen. The registry renders the bespoke component (`cardRegistry.gitops.ts` line 57 maps `gitops_drift: GitOpsDrift`), so the config's stats/content/emptyState/drillDown blocks are unread metadata: a doc change to them changes nothing the user sees. The same divergence class the EventSummary, EventsTimeline, ClusterMetrics and AppStatus pages document.
6. **Stats read the filtered list, not the sorted one** (line 160): `highSeverityCount` and `totalDrifts` are computed from `severityFilteredDrifts` (pre-`useCardData`), so the header badges reflect the global filters but not the card-local search - a deliberate choice a newcomer can misread as a bug.

## Notes (Optional)

- **Registration anchors** (`cardRegistry.gitops.ts`): `safeLazy` import at line 14 via the shared `deploy-bundle` barrel (line 4 - the one chunk that groups 17 deploy cards); `CARD_COMPONENTS` at line 57; chunk preloader at line 94 (`gitops_drift: () => import('./deploy-bundle')`); `defaultWidths: gitops_drift: 6` at line 118. `gitops_drift` is NOT a member of the gitops domain's `liveDataCards` set (line 75 block, 7 members) nor its `demoDataCards` (empty) - the config's `isLive` flag is unrecorded here. Manifest `gitops_drift` at zero-based sorted index 115 of 367 in `card-registry-manifest.json`.
- **Config divergences worth knowing**: the config's `iconColor: 'text-yellow-400'` differs from the rendered `text-purple-400` (`cardIcons.ts` line 68); the config's stat block describes a single "Drifted" count the rendered header never shows.
- **i18n**: the `gitOpsDrift.*` block carries 18 keys in `en` (`web/src/locales/en/cards.json`), and all 8 non-English locales carry the full 18-key block - one of the better-translated cards in the section.
- **Tests to read**: `web/src/components/cards/GitOpsDrift.test.tsx` (472 lines, 20 its: loading/empty/error states, live data rendering, high-severity badge, modal open/close, the `useCardData` sort config, snapshot, drift list rows, git version rendering) and `web/src/components/cards/deploy/__tests__/GitOpsDriftDetailModal.test.tsx` (45 lines) for the modal.
- **Companion docs**: [AppStatus.md](AppStatus.md) for the section's grouping specimen; [ClusterMetrics.md](ClusterMetrics.md) for the suite's time-series specimen. `docs/components/TEMPLATE.md` defines the section structure this page follows.

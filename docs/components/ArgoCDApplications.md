# ArgoCDApplications

## Purpose
The main GitOps worklist for ArgoCD-managed applications across all managed clusters: every application with its sync status, health status, cluster badge, and last-sync time, plus a trigger-sync action for out-of-sync apps. It is the most feature-complete card of the ArgoCD suite - search, sorting, pagination, cluster filtering, a clickable four-tile stats strip, drill-down navigation, and a toast-reported sync action - and the surface a contributor extending GitOps integration works in. The card config lives in `web/src/config/cards/argocd-applications.ts` (type `argocd_applications`, title "ArgoCD Applications", category `gitops`, icon `GitBranch`, orange accent, default size 6×3).

## Data Sources
- **Primary hook**: `useArgoCDApplications` (`web/src/hooks/useArgoCD.ts`, line 299) - the hook the card config names in its `dataSource`. Waits for `useClusters()` to settle (`enabled: ready` only once cluster names exist), then polls the backend route `/api/gitops/argocd/applications` (registered in `pkg/api/routes_gitops.go`, line 40, as `gitopsHandlers.ListArgoApplications`) through the `useCache` contract (`key: gitops:argocd:applications`, `category: 'gitops'`, `persist: true`). Responses carrying an `isDemoData` indicator are treated as failures so the cache never persists demo payloads (same rule in every fetch helper of the file).
- **Demo fallback**: `getMockArgoApplications` (same file, line 86) generates four example apps per connected cluster name (example GitHub URLs, `SECURITY`-noted as placeholders); `shouldUseImmediateDemoFallback` switches the card to it when the API errors (ArgoCD not installed, 503, network) so `isDemoData` goes true. The fallback is cluster-derived, so a fresh install with two clusters shows eight apps.
- **Sync action**: `useArgoCDTriggerSync` (line 406) calls `triggerArgoSyncAPI`, which POSTs `${LOCAL_AGENT_HTTP_URL}/argocd/sync` (moved off the backend route in #7993 Phase 4 so the annotation-patch fallback runs under the user's own kubeconfig, not the backend pod ServiceAccount); on any error it falls back to a simulated `MOCK_SYNC_DELAY_MS` success in demo mode.
- **Provider priority**: backend REST (`/api/gitops/argocd/applications`) → demo data (`getMockArgoApplications`).

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config.cluster` | `string` | `undefined` | Optional scoping: show only apps on this cluster. |
| `config.namespace` | `string` | `undefined` | Optional scoping: show only apps in this namespace. |

## UI States
- **Loading**: a `Skeleton`-composed layout (header bar, filter chip row, three 60px list rows) rendered while `useCardLoadingState` reports `showSkeleton` (initial load with no data).
- **Empty**: `CardEmptyState` with the `Play` icon and the `argoCDApplications.noApplications` / `deployWithArgoCD` strings ("No ArgoCD applications" / "Deploy applications with ArgoCD to see them here").
- **Demo**: an orange integration banner (`#4201`) when `isDemoData && !hasData` - "ArgoCD Integration / Install ArgoCD to manage GitOps workflows" with a link to the ArgoCD install guide.
- **Error**: the hook surfaces `error` / `isFailed` / `consecutiveFailures` into `useCardLoadingState`; runtime render errors are caught by the `DynamicCardErrorBoundary` wrapper (`cardId="ArgoCDApplications"`).
- **No filter matches**: an inline "No applications match the current filters" line inside the list area (distinct from the data-empty state).

## Logic & Patterns
- **Two-stage filtering**: `baseFiltered` applies the optional config scope (cluster/namespace) - the stats tiles count from it so they stay accurate under any filter - then a card-local status chip (`all` / `outOfSync` / `unhealthy`) is applied on top (`preFiltered`) before the list is handed to `useCardData`. The status chip is deliberately a pre-`useCardData` filter so the hook's page-reset effect never fires for it; the card jumps to page 1 itself on filter change (same pattern as DeploymentStatus, see #9257).
- **Shared card machinery**: `useCardData<ArgoApplication, SortByOption>` (`web/src/lib/cards/cardHooks.ts`) provides search (fields `name`, `namespace`, `cluster`, persisted under `storageKey: 'argocd-applications'`), cluster filter, sorting, and pagination (`defaultLimit: 5`); `useCardLoadingState` (`web/src/components/cards/CardDataContext.tsx`) centralizes skeleton/empty/error decisions; `CardSearchInput`, `CardControlsRow`, `CardPaginationFooter`, `CardStatGrid`, and `CardEmptyState` render the shared shell.
- **Sorting**: `SORT_OPTIONS_KEYS` and `ARGO_SORT_COMPARATORS` (`web/src/components/cards/ArgoCDApplications.config.ts`) - status sorts use severity orders (`syncOrder`: OutOfSync < Unknown < Synced; `healthOrder`: Degraded < Missing < Progressing < Unknown < Healthy) so the worst entries float up, while `name` / `namespace` reuse `commonComparators.string`. Default: `syncStatus` ascending.
- **Status badges**: `syncStatusConfig` (Synced green / OutOfSync yellow / Unknown gray) and `healthStatusConfig` (Healthy green / Degraded red / Progressing blue / Missing orange / Unknown gray) map status strings to icon and color; a contributor editing badge colors or labels changes these two objects only.
- **Sync action**: the "Sync Now" button appears only on `OutOfSync` rows, is disabled while any sync is in flight, and spins per-target (`activeSyncTarget.key` is `cluster/namespace/name`). The result is reported through `useToast` via the `drilldown.argoApp.syncSuccessMessage` / `syncFailedMessage` strings in the `common` namespace (`web/src/locales/en/common.json`).
- **Drill-down**: clicking a row calls `drillToArgoApp` (`web/src/hooks/useDrillDown.actions.ts`, line 214), opening the `argoapp` drill-down view with the app's sync/health status, source, and last-synced time; rows are keyboard-accessible (`role="button"`, Enter/Space handlers).
- **Stats tiles as navigation**: the four tiles (Synced / Out of Sync / Healthy / Unhealthy) are buttons that set the status filter - the tile row is the filter UI, not just a summary.
- **Registration**: card type `argocd_applications` in `web/src/components/cards/cardRegistry.gitops.ts` (component map line 48 via `safeLazy` off the shared `deploy-bundle` chunk, preloader line 85, default width 6); placed by the Deploy dashboard (`web/src/config/dashboards/deploy.ts`, row `argocd-apps-1`, route `/deploy`) and the GitOps dashboard (`web/src/config/dashboards/gitops.ts`, row `gitops-4` and the dashboard's `availableCardTypes`, route `/gitops`) alongside `argocd_sync_status` and `argocd_health`.

## Notes (Optional)
- **Tests to read for behavior**: `web/src/components/cards/ArgoCDApplications.test.tsx` (component: skeleton, empty, demo fallback, live rendering, sync button, drill-down, CardData integration; closes #3450) and the sibling `ArgoCDApplicationSets.test.tsx`.
- **i18n**: all user-visible strings live under `argoCDApplications` in `web/src/locales/en/cards.json` (plus the two drill-down toast messages in `common.json`); the test suite mocks `t` to return keys, so adding a string does not break tests until it is used.
- **Companion docs**: `docs/integrations/argocd.md` is the partner-facing guide (what an ArgoCD user sees, prerequisites); this page is the contributor-facing complement. `docs/components/DrasiReactiveGraph.md` is the most recent completed page following the same shape; `docs/components/TEMPLATE.md` defines the section structure.

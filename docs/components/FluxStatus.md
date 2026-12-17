# FluxStatus

## Purpose
The single consolidated GitOps health view for Flux-managed resources across all connected clusters: one overall verdict (healthy / degraded / not-installed), four metric tiles (Sources, Kustomizations, Helm Releases, Not Ready), and three per-kind resource sections with ready badges and revision reasons. It is the summary surface of the Flux suite - `docs/integrations/flux.md` is its partner-facing counterpart, `KustomizationStatus` and `GitOpsDrift` are the drill-in cards - and a contributor extending Flux coverage works in its self-contained `flux_status/` module (hook, demo data, component, three test suites). The card config lives in `web/src/config/cards/flux-status.ts` (type `flux_status`, title "Flux CD", category `gitops`, icon `GitBranch`, cyan accent, `dataSource: { type: 'hook', hook: 'useFluxStatus' }`, default size 6×4).

## Data Sources
- **Primary hook**: `useFluxStatus` (`web/src/components/cards/flux_status/useFluxStatus.ts`, line 312) - the hook the card config names in its `dataSource`. Goes through the `useCache` contract (`web/src/lib/cache`): `key: 'flux-status'` (the `CACHE_KEY` constant, line 12), `category: 'gitops'`, `persist: true`, `demoData: FLUX_DEMO_DATA`. `useCardLoadingState` (`web/src/components/cards/CardDataContext.tsx`) centralizes skeleton / empty / error decisions, including the rule that `not-installed` counts as data so the card never sticks on the skeleton (test: `treats not-installed as hasAnyData to avoid infinite skeleton`).
- **Fetcher fan-out**: `fetchFluxStatus` (same file, line 271) short-circuits to `INITIAL_DATA` when `areOptionalPollersSuppressed()` (`web/src/lib/constants/network`) is true, otherwise runs six fetches in one `Promise.all`:
  - the four Flux Source kinds - GitRepository, HelmRepository, OCIRepository, Bucket - through the generic custom-resources endpoint `/api/mcp/custom-resources?group=source.toolkit.fluxcd.io&version=<v>&resource=<r>` with `treat404AsEmpty: true` (a 404 means the CRD is not installed on any cluster, which is an empty list, not a failure; test: `treats a 404 as an empty non-failed list (CRD not installed)`). Per-kind API-version nuance: OCIRepository is served at `v1beta2` (`FLUX_SOURCE_API_VERSION_V1BETA2`), the other three Source kinds at `v1` (`FLUX_SOURCE_API_VERSION_V1`; tests pin all four).
  - Kustomizations through `/api/gitops/kustomizations` and HelmReleases through `/api/gitops/helm-releases` (both registered in `pkg/api/routes_gitops.go` as `gitopsHandlers.ListKustomizations` / `ListHelmReleases`).
  - All fetches go through `authFetch` with `AbortSignal.timeout(FETCH_DEFAULT_TIMEOUT_MS)`.
- **Failure semantics**: the hook throws `Unable to fetch Flux status` only when every one of the six fetches failed; any partial success renders.
- **Demo fallback**: `FLUX_DEMO_DATA` (`web/src/components/cards/flux_status/demoData.ts`, line 146) when the cache reports the demo fallback; `isDemoData` is held false while loading.
- **Provider priority**: backend REST (six endpoints above) → demo data (`FLUX_DEMO_DATA`).

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config` | `object` | `undefined` | Not used: the card takes no scope props and always aggregates across all connected clusters. |

## UI States
- **Loading**: a `Skeleton`-composed layout - header bar row, `SkeletonStats` (2-col, 4-col from `@md`), `SkeletonList` of 6 items - rendered while `showSkeleton` is true (initial load with no data).
- **Not installed**: `CardBodyEmpty` with the `GitBranch` icon and the `fluxStatus.notInstalled` / `notInstalledHint` strings ("Flux not detected" plus the resource-kind list). This is also what `buildFluxStatus` derives when zero resources are found.
- **Error**: `CardBodyEmpty` with `AlertTriangle` and the `fluxStatus.fetchError` string ("Failed to fetch Flux status"), shown when `error && showEmptyState`.
- **Demo**: a `demo-badge` span ("Demo") when `isDemoData` is true.
- **Healthy / degraded**: a pill (`CheckCircle` green / `AlertTriangle` yellow) carrying `fluxStatus.healthy` / `fluxStatus.degraded`.

## Logic & Patterns
- **Health derivation**: `buildFluxStatus` (same file, line 237) - zero resources across all three sections = `not-installed`; any not-ready resource = `degraded`; otherwise `healthy`. Each section is summarized by `summarize` (total / ready / notReady).
- **CR status parsing**: `getReadyCondition` extracts the `Ready` condition status and reason from a resource's status block; `getGitRevision` prefers `lastAppliedRevision`, falling back to `artifact.revision`. `isHelmReleaseReady` treats `deployed` and `superseded` as ready.
- **Row rendering**: `ResourceSection` (component-local, `web/src/components/cards/flux_status/index.tsx`) renders each section; the Sources section passes `showKind` so every item carries a kind chip (it mixes four Source kinds, #25272); rows are keyed `kind:cluster:namespace:name` and show a ready badge plus `reason || revision`.
- **Guided missions** (GitOps RFC Track 3, issue #25987): every not-ready row carries a "Guided mission" button that launches a read-only diagnosis mission through `startMission` (`useMissions`). The failure family follows the row's kind: a degraded Source (GitRepository / HelmRepository / OCIRepository / Bucket) launches the dependency-failure family (it blocks every reconciler consuming it); a degraded Kustomization or HelmRelease launches the blocked-reconciliation family. Prompts are built by the shared templates in `web/src/lib/gitops/missionPrompts.ts` (all cluster-supplied fields pass `sanitizeForPrompt`), and the launch fires `emitGitOpsMissionLaunched` (`ksc_gitops_mission_launched`).
- **Registration**: card type `flux_status` in `web/src/components/cards/cardRegistry.gitops.ts` (`safeLazy` off a dedicated `import('./flux_status')` chunk, line 11; component map line 55; chunk preloader line 92; default width 6). Placed by the GitOps dashboard (`web/src/config/dashboards/gitops.ts`, row `gitops-3`, route `/gitops`) and listed in the dashboard's `availableCardTypes`.
- **i18n**: all user-visible strings live under `fluxStatus` in `web/src/locales/en/cards.json`; the component test suite mocks `t` to return keys.

## Notes (Optional)
- **Tests to read for behavior**: the three suites in `web/src/components/cards/flux_status/__tests__/` - `useFluxStatus.test.ts` (hook contract, cache category, health states, demo-flag timing, all four fetchers with their API versions, 404-vs-500 semantics, defaults), `helpers.test.ts` (`getReadyCondition`, `isHelmReleaseReady`, `buildFluxStatus`), and `FluxStatus.test.tsx` (component: skeleton, error, not-installed, healthy/degraded rendering, demo badge, kind chips).
- **Companion docs**: `docs/integrations/flux.md` is the partner-facing guide (what a Flux user sees, prerequisites, quick start); this page is the contributor-facing complement. `docs/flux-status-progress.md` records the card's implementation progress; `docs/components/ArgoCDApplications.md` is the completed sibling GitOps page; `docs/components/TEMPLATE.md` defines the section structure.

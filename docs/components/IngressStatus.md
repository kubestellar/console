# IngressStatus

## Purpose

Use **Ingress Status** to see the Kubernetes Ingress resources across your connected clusters: each row shows a cluster badge, namespace badge, the ingress name (primary, truncated), its hosts, and its ingress class, with a text search and a cluster filter above the list and pagination below it. Ten rows per page. When a cluster has no Ingresses matching the filters, the card shows a `No Ingresses` empty state (Globe icon, info variant) rather than an error.

This is the Services dashboard's second card and the suite's **clean specimen of the fully config-driven class** - the inverse of the suite's lead card ([ServiceStatus.md](ServiceStatus.md)), where a config exists but a bespoke component ignores it. Here the registry builds the renderer **from** the config: [cardRegistry.core.ts](../../web/src/components/cards/cardRegistry.core.ts) line 186 calls `makeUnifiedEntry('ingress_status')` (guarded assignment line 187), which reads the config out of [unifiedEntryConfigs.ts](../../web/src/components/cards/unifiedEntryConfigs.ts) line 39 (`ingress_status: ingressStatusConfig`) and wraps `UnifiedCard` in an adapter (lines 102-110; `UNIFIED_CONTENT_TYPES` includes `list`, line 100). There is **no bespoke component and no `safeLazy` import** for this card type - contrast with `service_status` at line 168, which maps straight to the bespoke component. A reader tracing config-to-render follows one path.

The config itself lives in [ingress-status.ts](../../web/src/config/cards/ingress-status.ts): `type: 'ingress_status'`, `title: 'Ingress Status'`, `category: 'network'`, `description: 'Kubernetes Ingresses across clusters'`, `icon: 'Globe'`, `iconColor: 'text-green-400'`, `defaultWidth: 6`, `defaultHeight: 3`, `dataSource: { type: 'hook', hook: 'useIngresses' }`, `isLive: true` - and **`isDemoData` deliberately omitted** (see Logic & Patterns for the #9357 story). The type sits at zero-based `cardTypes` index **139 of 361** in the checked-in [manifest](../../web/src/components/cards/card-registry-manifest.json) (between `incident_response` and `intoto_supply_chain`), and is a migration-set member ([cardMigrationSets.ts](../../web/src/lib/unified/card/adapters/cardMigrationSets.ts) line 40, comment `// useIngresses`).

| Dashboard | Card ID | Width × height |
| :--- | :--- | :--- |
| [Services](../../web/src/config/dashboards/services.ts) (second card, `/services`, line 15) | `ingress-status-1` | 4 × 3 |
| [Network](../../web/src/config/dashboards/network.ts) (`/network`, lines 69-73) | `network-3` | 6 × 3 at `(0, 3)` |

The Services placement is the **narrowest on that dashboard** - the lead card is 8 × 4, gateway/exports/imports are 6 × 3, this card is 4 × 3 - so the hosts column (`width: 150`, the widest declared column) does most of the row's work. The Network dashboard also lists `ingress_status` in its `availableCardTypes` (line 84). Unlike the lead card, there is **no registry height override**: `ingress_status` is absent from the `defaultHeights` map in [cardRegistry.core.ts](../../web/src/components/cards/cardRegistry.core.ts) (which starts around line 290 and sets `service_status: 6` at line 333, `workload_status: 8` at line 339), so the config's `defaultHeight: 3` and both dashboards' `h: 3` agree. The Network dashboard's stats bar carries an `ingresses` stat (lines 32-37, `summary.totalIngresses`); the Services dashboard's stats bar computes services/load-balancer/endpoints numbers only - that stat belongs to the page, not this card.

## Data Sources

The card's data path has **no divergence**: the hook the config names is the hook the unified path resolves, all the way down.

1. **The named hook is the rendered hook.** `dataSource.hook: 'useIngresses'` names [useIngresses.ts](../../web/src/hooks/mcp/networking/useIngresses.ts) (line 24; split out of `networking.ts` per Auto-QA large-files issue #25884), and the unified path resolves exactly that hook through the hook table: [hookTables.ts](../../web/src/lib/unified/registerHooks/hookTables.ts) line 94 registers `{ name: 'useIngresses', useHook: useIngresses, dataField: 'ingresses', arity: 'cluster+namespace', extra: (result) => ({ isDemoData: result.isDemoFallback }) }` - the `extra` mapping is the second half of the #9357 fix (below). Contrast with the lead card's two-hooks-one-cache-key gotcha.
2. **The hook's three-path fetcher** ([useIngresses.ts](../../web/src/hooks/mcp/networking/useIngresses.ts)): a demo-mode check first (`isDemoMode()` -> `getDemoIngresses()` filtered by scope, setting `isDemoFallback: true`); then the local agent path when a cluster is selected (`agentFetch` on `${getLocalAgentURL()}/ingresses?cluster&namespace` with an `MCP_HOOK_TIMEOUT_MS` abort); then the API fallback (`/api/mcp/ingresses` under the cluster-mode backend branch via `isClusterModeBackend()`, or `LOCAL_AGENT_HTTP_URL` otherwise), skipped entirely when no stored token exists to prevent GA4 auth errors (#9957). Stale-data preservation on failure (#11540) and error-vs-empty surfacing (#11541) are handled with refs (`hasReceivedLiveDataRef`, `hasDataRef`); on error `isDemoFallback` is not flipped (#11640).
3. **Refresh**: the hook registers a mode-transition refetch (`registerRefetch('ingresses:{cluster|all}:{namespace|all}')`, line 154) and re-fetches when demo mode changes. There is **no `useCache` layer and no `REFRESH_RATES` category** for ingresses - dashboard auto-refresh drives re-renders (the Services dashboard's `autoRefreshInterval` is `DASHBOARD_DEFAULT_REFRESH_INTERVAL_MS = 30_000`, [constants.ts](../../web/src/config/dashboards/constants.ts)). Unlike the lead card's hard-TTL freshness clock (60s TTL / 30s stale), this card has **no freshness clock**: no `useFreshnessClock`, no `Cached • Ns ago` pill.

- **Type**: [`Ingress`](../../web/src/hooks/mcp/types.ts) line 238 - `name`, `namespace`, `hosts` required; `cluster?`, `class?`, `address?`, `age?`, `labels?` optional.
- **Go mirror**: [client_services.go](../../pkg/k8s/client_services.go) line 83 (`type Ingress struct`, same field set) and `MultiClusterClient.GetIngresses` at line 211 (context, contextName, namespace). **Name-collision warning**: the same Go file uses `Ingress` a second, unrelated way - line 168 derives a Service's LoadBalancer status from `svc.Status.LoadBalancer.Ingress` (Kubernetes' `LoadBalancerIngress` status entries, a Service field). Do not conflate the Ingress resource with the LB-status field that happens to share the name.
- **Demo data (one set, live-keyed)**: [getDemoIngresses](../../web/src/hooks/useCachedData/demoData.ts) line 453 returns **2 rows** - `main-ingress` (`eks-prod-us-east-1`, `nginx`, two hosts) and `staging-ingress` (`gke-staging`, `nginx`, one host) - and is the set the hook actually serves in demo mode (imported at [useIngresses.ts](../../web/src/hooks/mcp/networking/useIngresses.ts) line 18). Unlike the lead card's two-divergent-sets gotcha, there is exactly one set; the networking demoData file has no ingress fixtures.

## Props / Configuration

The card is rendered by the generic `UnifiedCard` adapter, so there is no bespoke component taking props. Every control comes from the config in [ingress-status.ts](../../web/src/config/cards/ingress-status.ts):

| Setting | Default | Behavior |
| :--- | :--- | :--- |
| Search | (empty) | Text search over `['name', 'namespace', 'cluster', 'hosts']` (config `filters[0]`), placeholder `Search ingresses...`. Storage key: `ingress-status`. |
| Cluster filter | all | Cluster-select dropdown (config `filters[1]`). Storage key: `ingress-status-cluster`. |
| Page size | `10` | `content.pageSize`; the generic list renderer's pagination footer. |
| Columns | 5 | `cluster` (cluster-badge, 100), `namespace` (namespace-badge, 100), `name` (primary, truncate), `hosts` (text, 150), `class` (text, 80). |

**What you see is what the config says** - the inverse of the lead card's columns divergence, where the bespoke row rendered health dots and badges the config could not express. There is no stats row, no row-click drill-down, and no sort options declared (contrast with ServiceStatus's type-rank comparator and stats row); the pagination footer and search come from the generic list renderer.

## UI States

- **Loading** - the config's `loadingState` (list-type, 5 rows, `showSearch: true`) renders through the generic list skeleton.
- **Empty** - the config's `emptyState`: Globe icon, `No Ingresses` title, `No Ingresses found in the selected clusters` message, `info` variant.
- **Demo** - the Demo badge is driven by the hook's `isDemoFallback` propagated through the unified wrapper (see below), not by any static config flag.
- **Live** - **inert**. The config says `isLive: true`, but `ingress_status` is absent from the registry's 21-member `liveDataCards` set ([cardRegistry.core.ts](../../web/src/components/cards/cardRegistry.core.ts) lines 213-236; `service_status` IS a member at line 230), and the Live badge a card shows is computed from `LIVE_DATA_CARDS.has(card.card_type)` ([DashboardCards.tsx](../../web/src/components/dashboard/DashboardCards.tsx) line 63) - so this card's config flag matches nothing. ServiceStatus documents the honored case; this page documents the inert case.

## Logic & Patterns

### The #9357 false-positive Demo-badge fix (the page's centerpiece)

This card is the repo's canonical fix shape for the false-positive Demo badge. The bug: the config originally hard-coded `isDemoData: true`, which showed the Demo badge even when the hook was serving live agent data. The fix spans four sites, all cited in the code:

1. **The config omits `isDemoData` deliberately** - [ingress-status.ts](../../web/src/config/cards/ingress-status.ts) carries a comment naming issue #9357 and the propagation chain (`useIngresses` -> `isDemoFallback` -> `useUnifiedIngresses` -> `isDemoData`).
2. **The hook reports at fetch time** - [useIngresses.ts](../../web/src/hooks/mcp/networking/useIngresses.ts) returns `isDemoFallback: true` only when it actually served demo data (demo-mode branch sets it; live paths clear it; errors leave it untouched, #11640).
3. **The hook table maps it** - [hookTables.ts](../../web/src/lib/unified/registerHooks/hookTables.ts) line 94's `extra: (result) => ({ isDemoData: result.isDemoFallback })`.
4. **The wrapper's hook-wins rule** - [UnifiedCard.tsx](../../web/src/lib/unified/card/UnifiedCard.tsx) line 77: `effectiveIsDemoData = hookIsDemoData !== undefined ? hookIsDemoData : mergedConfig.isDemoData` - the hook report wins over any static config flag, and the config fallback applies only when the hook reports nothing.

Three tests pin the chain ([registerHooks-hooks.part2.test.ts](../../web/src/lib/unified/__tests__/registerHooks-hooks.part2.test.ts) lines 195-232): `useUnifiedIngresses maps ingresses to data`, `useUnifiedIngresses propagates isDemoFallback as isDemoData`, and `useUnifiedIngresses reports isDemoData: false when live`.

### Gotchas

1. **Config-driven, no bespoke component** - `makeUnifiedEntry('ingress_status')` (registry line 186) builds the renderer from the config via [unifiedEntryConfigs.ts](../../web/src/components/cards/unifiedEntryConfigs.ts) line 39; there is no `safeLazy` bespoke import (the inverse of the lead card's wiring).
2. **`isLive: true` is inert** - absent from the 21-member `liveDataCards` set (the Live badge comes from `LIVE_DATA_CARDS.has(card_type)`, [DashboardCards.tsx](../../web/src/components/dashboard/DashboardCards.tsx) line 63).
3. **`isDemoData` deliberately omitted (#9357)** - the config comment, the hook's `isDemoFallback`, the hook table's `extra` mapping, and UnifiedCard's hook-wins rule (line 77) form the canonical false-positive Demo-badge fix.
4. **The named hook is the rendered hook** - `useIngresses` all the way down (hook table line 94); no two-hooks-one-cache-key divergence.
5. **No height override** - absent from the registry's `defaultHeights` map; config `defaultHeight: 3` and both dashboards' `h: 3` agree (the lead card's 6-vs-4 override does not apply).
6. **Narrowest Services placement** - 4 × 3 vs the lead card's 8 × 4; the hosts column (`width: 150`) is the widest declared column.
7. **Also mounts on Network** (`network-3`, 6 × 3 at `(0, 3)`), where the dashboard stats bar carries `summary.totalIngresses`; the Services dashboard's stats bar has no ingress stat.
8. **Name collision in the Go side** - [client_services.go](../../pkg/k8s/client_services.go) uses `Ingress` both for the Ingress resource type (line 83) and for Kubernetes' `LoadBalancer.Ingress` status entries (line 168, a Service field); do not conflate.

## Notes

- **Catalog and i18n**: [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) line 162 (`'Ingress Status'`, `'Ingress resources with hosts, paths, and backend services'`, visualization `table`); [cards.json](../../web/src/locales/en/cards.json) `titles.ingress_status: "Ingress Status"` (line 293), `descriptions.ingress_status` (line 475) - no title divergence.
- **Tests to cite**:
  - [ingress-status.test.ts](../../web/src/config/cards/__tests__/ingress-status.test.ts) - `registerCardConfigTest('ingress-status', moduleExports)` shape check.
  - [registerHooks-hooks.part2.test.ts](../../web/src/lib/unified/__tests__/registerHooks-hooks.part2.test.ts) lines 195-232 - the three #9357 tests (`maps ingresses to data`, `propagates isDemoFallback as isDemoData`, `reports isDemoData: false when live`).
  - [app-dashboard-routes-visual.spec.ts](../../web/e2e/visual/app-dashboard-routes-visual.spec.ts) line 53 pins the `/services` route's visual baseline (and line 46 the `/network` route where the card also mounts). There is no bespoke component test (there is no bespoke component); `network-deep.spec.ts` covers the services surface, not ingresses.

# GatewayStatus

## Purpose

Use **Gateway Status** to see the Gateway API resources across your connected clusters: each row shows a status icon with color, the gateway name, a status chip, its GatewayClass, cluster and namespace badges, addresses, listeners with protocol and port, and attached-route counts. A text search and a cluster filter sit above the list, a sort control (name / cluster / status) beside them, and pagination below. Three summary tiles above the list report total gateways, the `Programmed` count, and total attached routes, computed in-component from the hook's array. When the backend is unreachable the card falls back to demo data and shows install guidance rather than an error.

This is the Services dashboard's third card and the suite's **bespoke + demo-first specimen** - a third wiring class again, after the suite's lead card ([ServiceStatus.md](ServiceStatus.md), hybrid: config exists, bespoke component ignores it) and second card ([IngressStatus.md](IngressStatus.md), fully config-driven: the registry builds the renderer from the config). Here a config exists **and the rendered component is bespoke**: [cardRegistry.misc.ts](../../web/src/components/cards/cardRegistry.misc.ts) line 158 maps `gateway_status: GatewayStatus` (the `safeLazy` import at line 38), line 291 registers the chunk preloader `() => import('./GatewayStatus')`, and the `defaultWidths` map sets `gateway_status: 6` (line 379). There is **no `makeUnifiedEntry('gateway_status')`** in [cardRegistry.core.ts](../../web/src/components/cards/cardRegistry.core.ts) (contrast with `ingress_status` at line 186) and no entry in [unifiedEntryConfigs.ts](../../web/src/components/cards/unifiedEntryConfigs.ts) (contrast with `ingress_status` at line 39). The `demoDataCards` set at line 228 **includes `gateway_status`** - one of only 14 types in that set.

**Registry trap**: [cardRegistry.cluster.ts](../../web/src/components/cards/cardRegistry.cluster.ts) **also** maps `gateway_status` (line 86, plus its own preloader at line 116, width at line 122, and demo-set entry at line 133). That registry is a superseded split with no remaining importer (its `knip-baseline.json` entry calls it a "superseded split of the card registry"); cite [cardRegistry.misc.ts](../../web/src/components/cards/cardRegistry.misc.ts) when tracing this card's wiring, not the cluster split.

The config lives in [gateway-status.ts](../../web/src/config/cards/gateway-status.ts): `type: 'gateway_status'`, `title: 'Gateway Status'`, `category: 'network'`, `description: 'Gateway API resources'`, `icon: 'Router'`, `iconColor: 'text-purple-400'`, `defaultWidth: 6`, `defaultHeight: 3`, `dataSource: { type: 'hook', hook: 'useGatewayStatus' }`, `content: list / pageSize 10 / columns name-class-addresses-status`, and **`isDemoData: true` and `isLive: false`, both deliberately set** - unlike the suite's first two cards (see Logic & Patterns for how both flags stay honest). The type sits at zero-based `cardTypes` index **110 of 361** in the checked-in [manifest](../../web/src/components/cards/card-registry-manifest.json) (between `game_2048` and `github_activity`), and is a migration-set member ([cardMigrationSets.ts](../../web/src/lib/unified/card/adapters/cardMigrationSets.ts) line 146, comment `// useGatewayStatus`, under "GitOps cards").

| Dashboard | Card ID | Width × height |
| :--- | :--- | :--- |
| [Services](../../web/src/config/dashboards/services.ts) (third card, `/services`, line 16) | `gateway-status-1` | 6 × 3 |

The Services dashboard is the card's only placement: it appears on no other dashboard, and it is absent from the Network dashboard's `availableCardTypes` ([network.ts](../../web/src/config/dashboards/network.ts) line 81 lists `network_overview`, `service_status`, `ingress_status`, `network_policy_status` only). The registry's width map (6) and the dashboard's `w: 6` agree; the registry's height is unset for this type, so the dashboard's `h: 3` stands.

## Data Sources

The card's data path is a **two-tier provider chain (REST → demo)** - shorter than both suite siblings: no SSE tier (ServiceStatus chains REST → SSE → agent) and no local-agent path (IngressStatus's hook tries demo mode, then the agent, then the API).

1. **One REST fetch.** The hook the config names, [useGatewayStatus.ts](../../web/src/hooks/useGatewayStatus.ts) (342 lines), issues a single `GET /api/gateway/gateways` with a bearer token (`authHeaders()`) and an `AbortSignal.timeout(FETCH_DEFAULT_TIMEOUT_MS)` (line 272). A 503 response throws (line 275, `HTTP_SERVICE_UNAVAILABLE` - "no k8s client") and lands in the catch arm.
2. **Demo fallback on any failure.** The catch arm (line 298) derives the reachable cluster names from `useClusters()` and serves `getDemoGateways(clusterNames)` (line 122), setting `isDemoData: true` and bumping `consecutiveFailures`. Live data clears both (line 294). In demo mode the hook serves the same data without a request, and it reloads when the mode is switched.
3. **localStorage cache.** `kc-gateway-status-cache` with a **5-minute expiry** (`CACHE_EXPIRY_MS = 300_000`, line 29) hydrates the first paint; `saveToCache` records whether the cached set was demo.
4. **Auto-refresh.** Every **2 minutes** (`REFRESH_INTERVAL_MS` = `DEFAULT_REFRESH_INTERVAL_MS = 120_000`, [network.ts](../../web/src/lib/constants/network.ts) line 318), distinct from the Services dashboard's 30-second page refresh. The timer starts once the cluster list has loaded. The hook reads the clusters through a ref, because `useClusters` returns a new array after each poll and would otherwise restart the timer. The hook also registers a mode-transition refetch (`registerRefetch('gateway-status', ...)`, line 318), which the dashboard refresh button also triggers.
5. **Failure accounting.** `FAILURE_THRESHOLD = 3` consecutive failures sets `isFailed` (line 337); the hook returns `{ gateways, isDemoData, isLoading, isRefreshing, isFailed, consecutiveFailures, lastRefresh, refetch }`.

- **Backend**: [gateway.go handler](../../pkg/api/handlers/k8s/gateway.go) - `ListGateways` (`GET /api/gateway/gateways`, line 46), `ListHTTPRoutes` (line 91), `GetGatewayAPIStatus` (line 136); client [pkg/k8s/gateway.go](../../pkg/k8s/gateway.go) - `ListGateways` (line 43), `ListGatewaysForCluster` (line 92), `parseGatewaysFromList` from unstructured (line 127), `determineGatewayStatus` from conditions (line 400), `isGatewayCRDNotInstalled` (line 21, the 503 path). Types in [gateway_types.go](../../pkg/apis/v1alpha1/gateway_types.go): the `GatewayStatus` enum `Accepted / Programmed / Pending / NotAccepted / Unknown` (lines 56-64), `Gateway` struct (line 67), `Listener` (line 81), `GatewayList` (line 151).
- **Demo data (cluster-derived, not fixed)**: `getDemoGateways(clusterNames)` (line 122) holds 5 templates - `prod-gateway` (istio, Programmed), `api-gateway` (envoy-gateway, Programmed), `internal-gateway` (contour, Accepted), `staging-gateway` (nginx, Pending), `legacy-gateway` (traefik, NotAccepted) - fanned out 1-3 per cluster via a character-code name hash. Addresses are populated only for `Programmed` gateways, `attachedRoutes` is summed from the template's listeners, and `createdAt` is back-dated by `MS_PER_DAY`/`MS_PER_HOUR`. Contrast with IngressStatus's fixed 2-row set: this set's shape depends on which clusters are connected.

## Props / Configuration

The card renders through the bespoke [GatewayStatus.tsx](../../web/src/components/cards/GatewayStatus.tsx) component; the config's `content` block is **not** what the renderer reads (contrast with the config-driven sibling).

| Control | Default | Behavior |
| :--- | :--- | :--- |
| Search | (empty) | `useCardData` text search over `['name', 'namespace', 'cluster', 'gatewayClass', 'status']`, placeholder `Search gateways...`. Storage key: `gateway-status`. |
| Cluster filter | all | Cluster-select dropdown via `CardControlsRow`; shows a `N/M` reachable-clusters pill when filtered. |
| Sort | name, asc | `name` / `cluster` / `status` string comparators (`GATEWAY_SORT_COMPARATORS`). |
| Page size | `5` | `useCardData`'s `defaultLimit: 5` (line 105) - **not** the config's `content.pageSize: 10`. A real config-vs-render divergence: the config says ten rows per page, the component renders five by default and lets the card-controls menu change it. |

The stats grid (three tiles - total gateways, `Programmed` count, total attached routes) is computed in a `useMemo` from the hook's array (line 47), not from any config field. **`CardAIActions` renders only for `NotAccepted` / `Pending` rows** (line 276), passing the gateway as a `Gateway`-kind resource with a status-shaped issue; healthy rows carry no AI affordance.

## UI States

- **Loading** - a bespoke skeleton (header pill plus three rounded rows) while `isLoading`; the component also reports through `useCardLoadingState` (line 66: `isLoading && !hasData`, `isRefreshing`, `hasAnyData`, `isDemoData`, `isFailed`, `consecutiveFailures`) so `CardWrapper` centralizes shimmer and refresh behavior.
- **Error** - `isFailed` (3 consecutive failures) renders an inline error state with an AlertCircle icon and a **Retry** button calling the hook's `refetch`.
- **Demo** - the Demo badge comes from the static registry set **and** the hook's dynamic flag (both directions agree; see Logic & Patterns). When the hook is serving demo data the card additionally renders two install affordances: a purple **Gateway API** banner (line 193) explaining that no Gateway API resources were detected, and a quick-install code block (line 296) with `kubectl apply -f .../v1.2.0/standard-install.yaml` from [externalApis.ts](../../web/src/config/externalApis.ts) `gatewayApiInstallCommand` (line 74, pinning Gateway API **v1.2.0**). Both render only when `isDemoData`.
- **Live** - the Live badge is **off, and honestly so**: `isLive: false` in the config, and `gateway_status` is in neither registry's `liveDataCards` set (misc's 22-member set at line 236 excludes it; core's set likewise) - the inverse of the suite's lead card, whose flag is honored. The badge a card shows is computed from `LIVE_DATA_CARDS.has(card.card_type)` ([DashboardCards.tsx](../../web/src/components/dashboard/DashboardCards.tsx) line 63).

## Logic & Patterns

### The static-demo-set + dynamic-flag badge interplay (the page's centerpiece)

This card is the suite's specimen for a Demo badge that stays honest in both directions:

1. **Static side**: the config's `isDemoData: true` puts `gateway_status` in the merged `DEMO_DATA_CARDS` set ([cardRegistry.index.ts](../../web/src/components/cards/cardRegistry.index.ts) line 78 merges misc's `demoDataCards` into it), and [DashboardCards.tsx](../../web/src/components/dashboard/DashboardCards.tsx) line 62 passes `isDemoData={DEMO_DATA_CARDS.has(card.card_type)}` to the wrapper.
2. **Dynamic side**: the hook's `isDemoData` flips per fetch (true only in demo mode and in the catch arm), and the component consumes the hook's flag directly for its install notices and reports it through `useCardLoadingState`.
3. **Reconciliation**: [cardDisplayState.ts](../../web/src/components/cards/cardDisplayState.ts) line 118 computes `showDemoIndicator = !effectiveIsLoading && (effectiveIsDemoData || (isDemoMode && !childExplicitlyNotDemo))` - a child that explicitly reports its demo state wins over the static set and over global demo mode.

So in demo mode the static set and the dynamic flag agree (badge on, notices on); on the error path the hook's flag is what keeps the notices truthful; and when live data arrives the child's explicit `isDemoData: false` report keeps the badge from outliving the fallback - the failure mode the IngressStatus page documents as the #9357 fix chain, solved here by the child-report-wins rule instead of by config omission.

### Gotchas

1. **Bespoke renderer, config unenforced** - the registry maps `gateway_status` straight to the bespoke component (misc line 158); the config's `content` block (pageSize 10, four columns) describes a renderer that does not exist on this path. Cite misc, not the superseded cluster registry split (its line 86 also maps the type).
2. **`pageSize: 10` vs `defaultLimit: 5`** - the config says ten rows, `useCardData` defaults to five (line 105); the card-controls menu changes the real value.
3. **Two-tier chain only** - REST → demo; no SSE and no local-agent tier, unlike both suite siblings.
4. **Demo set is cluster-derived** - 5 templates fanned out 1-3 per cluster by name hash (line 122), so the demo table's shape varies with the connected clusters; IngressStatus's demo set is fixed at 2 rows.
5. **Stats grid is in-component** - three tiles from a `useMemo` over the hook's array (line 47); nothing in the config declares them.
6. **`CardAIActions` is conditional** - only `NotAccepted` / `Pending` rows (line 276) carry the AI affordance.
7. **Install notices ride the hook flag** - the Gateway API banner and the v1.2.0 quick-install command render off the hook's `isDemoData`, not the static set.
8. **Refresh clocks differ** - the hook auto-refreshes every 2 minutes (`DEFAULT_REFRESH_INTERVAL_MS = 120_000`); the Services dashboard page refreshes every 30 seconds; the cache expires after 5 minutes.

## Notes

- **i18n**: `gatewayStatus.*` block in [cards.json](../../web/src/locales/en/cards.json) (line 2787, 17 keys), `common:common.searchGateways` for the search placeholder.
- **Status mapping**: [statusMappers.ts](../../web/src/lib/cards/statusMappers.ts) `gatewayStatusIcons` (line 17) and `gatewayStatusColors` (line 28) - Programmed/Accepted green, Pending/Unknown clock, NotAccepted red.
- **Tests to cite**: [GatewayStatus.test.tsx](../../web/src/components/cards/GatewayStatus.test.tsx) (175 lines) - `renders skeleton while loading` (line 130), `renders error state when fetch failed` (line 137), `retry button calls refetch` (line 143), `renders happy-path with gateway data` (line 151), `renders without crashing` (line 170).
- **Suite navigation**: lead card [ServiceStatus.md](ServiceStatus.md) (hybrid), second card [IngressStatus.md](IngressStatus.md) (config-driven); this page is the bespoke + demo-first specimen.

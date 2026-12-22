# ServiceTopology

## Purpose

Use **Service Topology** to see your services, clusters, and gateways as one graph: clusters as columns of nodes, services and gateways stacked inside their column, and edges between them for cross-cluster MCS traffic, Gateway API routes, and internal connections. A stats bar above the graph counts clusters, services, gateways, and connections; zoom controls sit top-right; a legend bottom-left names the edge colors (MCS, HTTPRoute, Internal). Clicking or keyboard-selecting a node opens a details panel with its cluster, namespace, and metadata badges (exported, imported, gatewayClass, endpoint count).

This is the Services dashboard's sixth and last card, and the suite's **visualization specimen**: the only card in the suite whose render is a hand-laid SVG graph rather than a table or status grid, and the only one the unified migration deliberately excluded. It is also the card with the suite's **phantom hook**, and unlike its siblings its registry membership has a gap that changes what badge a user sees. See the suite's other pages: [ServiceStatus.md](ServiceStatus.md) (lead, hybrid), [IngressStatus.md](IngressStatus.md) (config-driven), [GatewayStatus.md](GatewayStatus.md) and [ServiceExports.md](ServiceExports.md) (bespoke), [ServiceImports.md](ServiceImports.md) (bespoke, the import half of the MCS pair).

**The phantom hook (this page's headline finding).** The config names `dataSource.hook: 'useServiceTopology'`, and **a code search for `useServiceTopology` matches exactly one file: the config itself**. No hook with that name exists anywhere in the tree. The card renders anyway because the registry maps the card type directly to the bespoke component, which imports its own hook: [ServiceTopology.tsx](../../web/src/components/cards/ServiceTopology.tsx) line 8 imports `useTopology` from [useTopology.ts](../../web/src/hooks/useTopology.ts). And `useTopology` is **not** registered in the unified framework's hook table either ([hookTables.ts](../../web/src/lib/unified/registerHooks/hookTables.ts) has no `useTopology` entry), so a reader tracing either the config's hook name or the hook table finds nothing; only reading the component's imports reveals the data path. This is the suite's third wiring class after config-driven and hybrid: **bespoke with a config that names a hook that does not exist**.

**Registry trap (cite misc, not cluster).** [cardRegistry.misc.ts](../../web/src/components/cards/cardRegistry.misc.ts) maps `service_topology: ServiceTopology` (line 207; `safeLazy` chunk preloader at line 340; default width 8 at line 424). [cardRegistry.cluster.ts](../../web/src/components/cards/cardRegistry.cluster.ts) - the superseded split with no remaining importer (its knip-baseline entry says so) - **also** maps the type (components line 86, preloaders line 116, widths line 123). The same trap the GatewayStatus and ServiceExports pages document for their types: a reader grepping for `service_topology` finds two registries and must know the misc one is live.

**The exclusion is deliberate.** [cardMigrationSets.ts](../../web/src/lib/unified/card/adapters/cardMigrationSets.ts) lists `service_topology` in `UNIFIED_EXCLUDED_CARDS` under "Complex tree/topology visualizations" (line 225, between `cluster_resource_tree` and `cluster_locations`): the unified framework's adapter set explicitly refuses this card because its render is a custom SVG.

**Badge-set gap (the page's second finding).** `service_topology` appears in **neither** `demoDataCards` (14 members) **nor** `liveDataCards` (22 members) - both sets enumerated at lines 220-259 of [cardRegistry.misc.ts](../../web/src/components/cards/cardRegistry.misc.ts). The Live badge comes from `LIVE_DATA_CARDS.has(card.card_type)` ([DashboardCards.tsx](../../web/src/components/dashboard/DashboardCards.tsx) line 63), so despite the config's `isLive: true` the card shows no Live badge, and despite its demo fallback it shows no demo-set membership. Of the six suite cards only `ingress_status` shares this double-gap; the other four siblings each sit in exactly one set (`service_status` core live, `gateway_status` / `service_exports` / `service_imports` misc demo).

## Data Sources

The rendering hook's data path is a **two-tier provider chain (REST → demo)**, with a localStorage cache for first paint:

- **Rendering Hook**: `useTopology()` from [useTopology.ts](../../web/src/hooks/useTopology.ts) (236 lines), imported directly by [ServiceTopology.tsx](../../web/src/components/cards/ServiceTopology.tsx) (line 8). The config's `dataSource.hook: 'useServiceTopology'` names a hook that does not exist; the component's own import is the real path.
- **State reporting**: `useReportCardDataState` ([CardDataContext](../../web/src/components/cards/CardDataContext.tsx)) - the component reports `{ hasData, isFailed, consecutiveFailures, isDemoData, isLoading, isRefreshing }` (lines 20-28) so `CardWrapper` centralizes badge and shimmer behavior.
- **Provider Priority**: localStorage cache (first paint only) → Backend REST → Demo Data. There is no SSE stream and no local-agent path.

How the hook behaves:

1. **Request**: `GET /api/topology` (line 182) with a bearer token from `getStoredAuthTokenSync` and `AbortSignal.timeout(FETCH_DEFAULT_TIMEOUT_MS = 10_000)` ([network.ts](../../web/src/lib/constants/network.ts) line 226).
2. **Fallback**: a 503 returns the built-in `DEMO_RESPONSE` with `isDemoData: true` (warn at line 188, fallback at lines 221-222: `result.data === null && result.error !== null` selects demo). A network error with no prior data selects demo the same way.
3. **Cache**: `kc-topology-cache` in localStorage with a 5-minute expiry (`CACHE_EXPIRY_MS = 300_000`, line 35), read once at mount (line 202). The `useCache` key is separately `kubestellar:topology:graph` with `persist: false`; a one-time effect also clears two legacy cache keys.
4. **Auto-refresh**: every 2 minutes (`DEFAULT_REFRESH_INTERVAL_MS = 120_000`, [network.ts](../../web/src/lib/constants/network.ts) line 318, imported as `REFRESH_INTERVAL_MS` at line 18).
5. **Failure**: `isFailed` becomes true after 3 consecutive failures; the hook tracks `consecutiveFailures` for `CardWrapper`.

**Backend**: `GET /api/topology`, registered at [registrar.go](../../pkg/api/handlers/k8s/registrar.go) line 51; the route is pinned in [routes_wiring_test.go](../../pkg/api/routes_wiring_test.go) line 209. [GetTopology](../../pkg/api/handlers/k8s/topology.go) (line 88):

- With no Kubernetes client it returns 503 via `httputil.ErrNoClusterAccess`, which triggers the demo fallback.
- Otherwise it aggregates **four** list calls in sequence - `ListServiceExports`, `ListServiceImports`, `ListGateways`, `ListHTTPRoutes` - under a 30-second timeout (`topologyTimeout`, line 16).
- **Partial-failure contract (#4774)**: each failed source appends to `partialErrors` (`"service_exports"`, `"service_imports"`, `"gateways"`, `"http_routes"`) and the graph is still built from whatever succeeded; the response carries `partialErrors` so the UI can flag incomplete data.
- Response shape: `{ graph: { nodes, edges, clusters, lastUpdated }, clusters: TopologyClusterSummary[], stats: { totalNodes, totalEdges, healthyConnections, degradedConnections }, partialErrors? }`.

The frontend types are in [topology.ts](../../web/src/types/topology.ts):

- Node: `{ id, type: cluster | service | gateway | external, label, cluster, namespace?, metadata?, health }`; metadata can carry `endpoints`, `gatewayClass`, `addresses`, `exported`, `imported`, `sourceCluster`, and more.
- Edge: `{ id, source, target, type: mcs-export | mcs-import | http-route | grpc-route | internal, health, animated?, label?, metadata? }`.
- Health: `healthy | degraded | unhealthy | unknown`, for both nodes and edges.

**Demo data (fixed, not cluster-derived)**: `DEMO_NODES` / `DEMO_EDGES` in [useTopology.ts](../../web/src/hooks/useTopology.ts) lines 46-76 - 12 nodes across three clusters (`us-east-1`, `us-west-2`, `eu-central-1`): 3 cluster nodes, 7 service nodes (`api-gateway` twice, `auth-service` twice, `user-service`, `cache-redis`, `payment-processor` - the last one degraded), 2 gateway nodes (an `istio`-class `prod-gateway` and an `envoy-gateway`-class `api-gateway`); 6 edges: 2 MCS cross-cluster, 2 internal, 2 HTTPRoute. The `DEMO_STATS` block (line 93) says `totalNodes: 12, totalEdges: 8, healthyConnections: 7, degradedConnections: 1` - the edge count there (8) does not match the 6-entry `DEMO_EDGES` array it summarizes. The rendered stats bar derives counts from the actual nodes/edges, so the UI shows 6 connections; see [Gotchas](#gotchas).

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config` | `object` | `undefined` | Accepted but not used. The card cannot be scoped to a cluster or namespace through it. |

The config is [service-topology.ts](../../web/src/config/cards/service-topology.ts) (22 lines): `type: 'service_topology'`, `title: 'Service Topology'`, `category: 'network'`, `icon: 'Network'`, `iconColor: 'text-cyan-400'`, `defaultWidth: 8`, `defaultHeight: 4`, `dataSource: { type: 'hook', hook: 'useServiceTopology' }` (the phantom), `content: { type: 'custom', component: 'ServiceTopologyGraph' }`, `emptyState` and `loadingState` blocks, `isDemoData: false`, `isLive: true`. In the [manifest](../../web/src/components/cards/card-registry-manifest.json) the type sits at zero-based `cardTypes` index 317 of 361.

| Control | Range | Behavior |
| :--- | :--- | :--- |
| Zoom out | 0.5 to 2, step 0.2 | CSS `scale()` transform on the SVG; disabled at `MIN_ZOOM`. |
| Reset zoom | 1 | Restores scale 1. |
| Zoom in | 0.5 to 2, step 0.2 | Disabled at `MAX_ZOOM`. |
| Node select | click, Enter, Space | Opens the details panel; `aria-pressed` reflects selection. |

## UI States

- **Loading**: a bespoke skeleton (three `Skeleton` blocks) while `isLoading && nodes.length === 0`. Cached data paints immediately, so the skeleton shows only on a cold start.
- **Empty (no services)**: a bespoke empty state - ZoomIn icon, `serviceTopology.noServices` ("No services found") and `noServicesHint`. The config's `emptyState` block ("No Topology") is **not** read; the same dead-`emptyState` pattern as ServiceExports.
- **Demo**: the Demo badge comes from the reported `isDemoData` flag (the hook serves `DEMO_RESPONSE` after a 503 or network error). Because the type is in neither badge set, the pre-report static sets show nothing.
- **Error**: `CardWrapper` handles the failure surface from the reported `isFailed` / `consecutiveFailures`; the component itself renders no bespoke error state.
- **Live**: there is no Live badge despite `isLive: true` in the config, because the type is not in `liveDataCards` (see the badge-set gap above).

## Logic & Patterns

### The hand-laid SVG graph

The render is a `viewBox="0 0 100 100"` SVG with `preserveAspectRatio="xMidYMid meet"`, not a graph-layout library:

- **Layout**: nodes are grouped by cluster into columns (`clusterWidth = 100 / (clusterKeys.length + 1)`), stacked vertically with 18-unit spacing starting at y=15 and capped at y=85 (`NODE_VERTICAL_SPACING` / `NODE_VERTICAL_START` / `NODE_MAX_Y`, all named constants in the component).
- **Node radii**: cluster nodes get radius 4, all others 2.5 (`CLUSTER_NODE_RADIUS` / `DEFAULT_NODE_RADIUS`).
- **Edge rendering**: an arrowhead marker on every edge; `animated` edges get a `stroke-dashoffset` `<animate>` (marching dashes); edge labels render only when an endpoint node is hovered. Edge colors come from [ServiceTopology.utils.ts](../../web/src/components/cards/ServiceTopology.utils.ts): `mcs-export` / `mcs-import` cyan, `http-route` purple, `grpc-route` green, `internal` gray, with health overrides to red/yellow.
- **Pulse animation**: a healthy exported node gets an expanding, fading ring.
- **Stats bar**: per-type counts are derived client-side from the nodes (`derivedStats`, lines 44-52) - clusters / services / gateways / connections - because the API's `stats` block has no per-type breakdown.
- **Zoom controls are the a11y surface**: nodes render as `role="button"` with `tabIndex={0}`, `aria-label`, and `aria-pressed`; keyboard selection is tested, not just present ([ServiceTopology.keyboard.test.tsx](../../web/src/components/cards/__tests__/ServiceTopology.keyboard.test.tsx), "toggles node selection with Enter and Space").

### Gotchas

- **The config's hook name is a dead end.** `useServiceTopology` exists nowhere; trace the data path from the component's import of `useTopology`. Neither name is in the unified hook table.
- **No badge, by omission.** The type is in neither `demoDataCards` nor `liveDataCards`, so the config's `isLive: true` has no effect on the badge. Only the reported `isDemoData` flag drives the Demo badge.
- **`DEMO_STATS.totalEdges` overstates by two.** The demo block says 8 edges; the array has 6. The UI derives from the arrays, so it shows 6.
- **Config-vs-render width divergence.** The config says `defaultWidth: 8, defaultHeight: 4`; the Services dashboard mounts it 6 x 4 and the Network Overview template 6 x 3; the misc registry's width map says 8.
- **`partialErrors` is not surfaced.** The backend reports partial failures in the response, but the hook's normalized result drops the field, so an incomplete graph renders with no indication anything is missing.

### Registration

- [cardRegistry.misc.ts](../../web/src/components/cards/cardRegistry.misc.ts) maps `service_topology` to `ServiceTopology` (line 207), `safeLazy` preloader (line 340), default width 8 (line 424). Not a member of either badge set (lines 220-259).
- [cardRegistry.cluster.ts](../../web/src/components/cards/cardRegistry.cluster.ts) also lists the type (lines 86, 116, 123); nothing imports that file - trace through the misc registry.
- No `makeUnifiedEntry('service_topology')` in [cardRegistry.core.ts](../../web/src/components/cards/cardRegistry.core.ts) and no entry in `unifiedEntryConfigs.ts`; the type is in `UNIFIED_EXCLUDED_CARDS` ([cardMigrationSets.ts](../../web/src/lib/unified/card/adapters/cardMigrationSets.ts) line 225), so the unified framework will not adopt it.

### Placement

| Dashboard | Card ID | Width × height |
| :--- | :--- | :--- |
| [Services](../../web/src/config/dashboards/services.ts) (sixth card, `/services`, line 19) | `service-topology-1` | 6 × 4 |
| Network Overview **dashboard template** ([templates.ts](../../web/src/components/dashboard/templates.ts) line 285, `network-overview`) | `service_topology` | 6 × 3 |

The card is absent from the Network dashboard's `availableCardTypes` ([network.ts](../../web/src/config/dashboards/network.ts) lines 81-86 list `network_overview`, `service_status`, `ingress_status`, `network_policy_status` only).

## Notes

- **Catalog**: "Service Topology" in [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) line 161 (description "Animated service mesh visualization with cross-cluster traffic", visualization `status`); the shorter [cardDescriptions.ts](../../web/src/components/cards/cardDescriptions.ts) line 122 ("Visual topology of service-to-service communication."); the [INVENTORY.md](../../INVENTORY.md) row (line 94); `pkg/consoleconfig/registry.json` membership.
- **i18n**: 17 `serviceTopology.*` keys in [en/cards.json](../../web/src/locales/en/cards.json) (zoom triple, the `nClusters` / `nServices` / `nGateways` / `nConnections` / `nEndpoints` plural sets, `exported` / `imported`, `noServices` / `noServicesHint`). The zh block is untranslated - all 15 keys ship English ([zh/cards.json](../../web/src/locales/zh/cards.json)), the same shape as the #26018 finding class.
- **E2E mock**: [liveMocks.ts](../../web/e2e/mocks/liveMocks.ts) line 416 answers `**/api/topology**` with `{ nodes: [], edges: [] }`. The hook reads `graph.nodes` / `graph.edges`, so the card treats this as an empty live result.
- **Tests**:
  - [ServiceTopology.test.tsx](../../web/src/components/cards/__tests__/ServiceTopology.test.tsx): 4 component cases (renders without crashing; renders and reports state correctly; renders correctly in demo mode; renders correctly in non-demo mode).
  - [ServiceTopology.keyboard.test.tsx](../../web/src/components/cards/__tests__/ServiceTopology.keyboard.test.tsx): keyboard selection.
  - [useTopology.test.ts](../../web/src/hooks/__tests__/useTopology.test.ts): 13 hook cases (result shape; successful fetch; loading state; 503 demo fallback; network-error fallback; failure counting on 500; isFailed after 3; failure reset; Authorization header both ways; missing-fields tolerance; auto-refresh start; refetch lastRefresh).
  - [topology_test.go](../../pkg/api/handlers/k8s/topology_test.go) and [topology_benchmark_test.go](../../pkg/api/handlers/k8s/topology_benchmark_test.go): backend; the config itself has [service-topology.test.ts](../../web/src/config/cards/__tests__/service-topology.test.ts) and appears in `card-configs-network.test.ts`.
- **Suite navigation**: [ServiceStatus.md](ServiceStatus.md), [IngressStatus.md](IngressStatus.md), [GatewayStatus.md](GatewayStatus.md), [ServiceExports.md](ServiceExports.md), [ServiceImports.md](ServiceImports.md).

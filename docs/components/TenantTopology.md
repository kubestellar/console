# TenantTopology

## Purpose

Use **Tenant Architecture** to see the KubeCon multi-tenancy reference architecture as a live, animated SVG topology: two K3s Agent Pods (KubeVirt) in namespace-1, the K3s Server Pod in namespace-2, the Layer-2 and Layer-3 UDN networks, and the KubeFlex controller outside the tenant boundary - each node carrying a live status dot, and each connection animated by real network throughput. It is the suite's centerpiece visualization and its most bespoke SVG surface after the llm-d flow cards. The one-line catalog description lives in [cardDescriptions.ts](../../web/src/components/cards/cardDescriptions.ts) (`tenant_topology` row).

The card appears on the [Multi-Tenancy dashboard](../../web/src/config/dashboards/multi-tenancy.ts) (card ID `mt-0`, 6 × 6, the dashboard's first card, route `/multi-tenancy`, 60s auto-refresh per the dashboard's local `AUTO_REFRESH_INTERVAL_MS`).

## Data Sources

The component takes no props and owns no fetch. Everything comes from [useTenantTopology()](../../web/src/components/cards/multi-tenancy/tenant-topology/useTenantTopology.ts), the aggregation hook over the suite's four technology hooks plus one network-stats hook:

- **`useOvnStatus`**, **`useKubeFlexStatus`**, **`useK3sStatus`**, **`useKubevirtStatus`** (see [MultiTenancyOverview](MultiTenancyOverview.md) for the per-hook contract: each is a `useCache` wrapper over the suite-shared `operators` refresh category, 300s). The topology hook takes only each hook's `detected` and `health` fields, mapped to `*Detected` / `*Healthy` booleans.
- **[`useNetworkStats`](../../web/src/components/cards/multi-tenancy/tenant-topology/useNetworkStats.ts)** - the one fetch this card adds over its siblings: per-pod, per-interface (`eth0`/`eth1`) rx/tx bytes-per-second for the KubeVirt, K3s and OVN infrastructure pods, through the unified cache layer's **`realtime` refresh category (15s)** (`NETWORK_STATS_CACHE_KEY`). The hook exposes four combined rates (`kvEth0Rate` = KubeVirt eth0 rx+tx, the L3 UDN data-plane; `kvEth1Rate`, the L2 UDN control-plane; `k3sEth0Rate`, default-network management toward KubeFlex; `k3sEth1Rate`, the L2 UDN control-plane) plus the rx/tx split for the ingress/egress labels. When the backend returns empty stats (kubelet API unavailable) the hook falls back to its own demo rates "so the topology always shows animated connections" (the hook's own header).
- **Aggregation rules**: `isLoading` = ANY of the four technology hooks loading; `isRefreshing` = ANY refreshing; `isDemoData` = ALL FOUR technology hooks in demo fallback (the suite's conservative rule).
- **Demo mode**: when `isDemoData` is true the card swaps the whole derived object for `DEMO_TENANT_TOPOLOGY` ([demoData.ts](../../web/src/components/cards/multi-tenancy/tenant-topology/demoData.ts): all four components detected and healthy, with fixed realistic throughput rates such as 15 KB/s on the KubeVirt data-plane) and passes `isDemoData` to `useCardLoadingState` so the shared demo badge renders.

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The component takes no props. All state comes from the aggregation hook and demo fallback. |

There is no declarative config (`web/src/config/cards/` has no multi-tenancy entry), no search, no sort, no pagination and no node click-through - the card is a read-only live picture of the suite's hooks. The only local state is the SVG `useId()` prefix (`svgId`), which keeps the defs IDs unique when several instances render.

## UI States

- **The canvas**: one `svg` with `viewBox="0 0 240 160"` (`VIEWBOX_WIDTH`/`VIEWBOX_HEIGHT` in [tenantTopology.constants.ts](../../web/src/components/cards/multi-tenancy/tenant-topology/tenantTopology.constants.ts)), `preserveAspectRatio="xMidYMid meet"`, rendered in four layers, each a sibling file with a stated focus (the component header lists them):
  - [TenantTopologyDefs](../../web/src/components/cards/multi-tenancy/tenant-topology/TenantTopologyDefs.tsx) - SVG filters, path refs, arrow markers, scoped by `svgId`.
  - [TenantTopologyZones](../../web/src/components/cards/multi-tenancy/tenant-topology/TenantTopologyZones.tsx) - the dashed tenant boundary ("Tenant 1"), the L2 UDN (green) and L3 UDN (blue) zones, the namespace containers, and the legend.
  - [TenantTopologyConnectionsLayer](../../web/src/components/cards/multi-tenancy/tenant-topology/TenantTopologyConnectionsLayer.tsx) - connection paths, throughput label pills, and the animated `FlowParticle`s.
  - [TenantTopologyNodesLayer](../../web/src/components/cards/multi-tenancy/tenant-topology/TenantTopologyNodesLayer.tsx) - the component nodes with status dots and interface badges.
- **Connection building**: `buildConnections(...)` ([TenantTopologyConnections.ts](../../web/src/components/cards/multi-tenancy/tenant-topology/TenantTopologyConnections.ts)) takes the four detection booleans and the throughput rates, and returns the path set - undetected components render dashed connections (`DASHED_PATTERN`), detected ones get throughput-scaled particles.
- **Throughput scaling**: particle duration maps the combined rate onto `FLOW_DURATION_MIN_S = 0.8s` (at `MAX_THROUGHPUT_BYTES_PER_SEC = 102400`, 100 KB/s) to `FLOW_DURATION_MAX_S = 3.5s` (near zero), particle radius 0.8 → 2.0 viewBox units, and each connection carries a throughput pill (`formatBytesPerSec`, KB/s up to MB/s) with the rx/tx split as an arrow prefix. Faster particles and bigger dots mean real measured traffic, not decoration.
- **Status indicators**: each node's status dot is `STATUS_HEALTHY` green, `STATUS_UNHEALTHY` red or `STATUS_UNKNOWN` gray, straight from the hook's `*Healthy` booleans; the interface badge colors match Braulio's original diagram (the constants file's own comment).
- **Loading**: `useCardLoadingState({ isLoading: data.isLoading && !data.isDemoData, ... })` - the demo swap means an all-demo environment never shows a skeleton over the animated topology.

## Logic & Patterns

- **Pure aggregation, one derivation point**: as with [MultiTenancyOverview](MultiTenancyOverview.md), the topology hook is the only place cross-technology detection is derived; the per-technology cards never re-derive it. The `useMemo` dependency list enumerates every consumed field explicitly.
- **LLMdFlow pattern**: the file header names the pattern - viewBox coordinates, framer-motion animations, and named constants for every position, size and color (the 199-line constants file carries the full geometry: NS1/NS2/AGENT1/AGENT2/K3S/KUBEFLEX boxes, zone boxes, font sizes in viewBox units).
- **Demo swap is whole-object**: `data = liveData.isDemoData ? DEMO_TENANT_TOPOLOGY : liveData` - the card renders one shape either way, so demo and live can never interleave (a live KubeFlex detection with demo KubeVirt rates, say).
- **Registration**: card type `tenant_topology` in [cardRegistry.multiTenancy.ts](../../web/src/components/cards/cardRegistry.multiTenancy.ts) (line 35, lazy import from the `./multi-tenancy` bundle at line 60, `defaultWidths: 6` at line 71); member of `liveDataCards` (line 51); title "Tenant Architecture" in [cardTitles.ts](../../web/src/components/cards/cardTitles.ts) (line 388); catalog entry in [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) line 410 (Multi-Tenancy category, visualization `chart`); manifest `cardTypes` index **341 of 364** in [card-registry-manifest.json](../../web/src/components/cards/card-registry-manifest.json).

## Notes

- **Network-stats fallback is silent (finding, do not fix here)**: when the kubelet API is unavailable the connection animation and throughput pills continue from the hook's fixed demo rates, with no visible distinction from measured traffic - the same class of part-simulated display [LLMdFlow](LLMdFlow.md) records. The demo *badge* only covers the all-four-hooks demo state, not this single-hook fallback.
- **No node interaction**: unlike the llm-d flow cards, nodes are not clickable and there is no detail modal; the card is display-only.
- **i18n**: the card renders no translated strings at all (all labels are SVG literals from the constants file), so the suite-wide `multiTenancy` locale gap recorded on [MultiTenancyOverview](MultiTenancyOverview.md) does not touch this card.
- **Tests**: [TenantTopology.test.tsx](../../web/src/components/cards/multi-tenancy/tenant-topology/__tests__/TenantTopology.test.tsx) - a single renders-without-crashing block (demo mode mocked); none of the layer components, the connection builder's throughput scaling, or the demo swap have direct coverage.

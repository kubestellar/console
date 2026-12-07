# DrasiReactiveGraph

## Purpose
Live visualization of a Drasi reactive data pipeline as a connected graph: Sources (HTTP, Postgres) flowing into Continuous Queries (Cypher) and out to Reactions (SSE), with animated flow lines, per-node controls, a KPI strip, and a results table with a stream-samples drawer. It is the deepest view of the Drasi suite - the card a contributor modifying or extending Drasi integration works in - and the only one that renders the whole tripartite pipeline at once. The card config lives in `web/src/config/cards/drasi-reactive-graph.ts` (type `drasi_reactive_graph`, title "Drasi Reactive Graph", category `drasi`, default size 12×8, `isLive: true`).

## Data Sources
- **Primary hook**: `useDrasiResources` (`web/src/hooks/useDrasiResources.ts`) - the hook the card config names in its `dataSource`. Polls every 10 seconds (`DRASI_POLL_INTERVAL_MS`) through the console's `useCache` contract (`key: drasi-resources:<connectionId>`, `demoWhenEmpty: true`).
  - **Server mode**: `fetchViaDrasiServer(connection.url)` reads the drasi-server REST API.
  - **Platform mode**: `fetchViaDrasiPlatform(cluster)` GETs `/v1/sources`, `/v1/continuousQueries`, `/v1/reactions` through the backend proxy at `/api/drasi/proxy?target=platform&cluster=<name>` (`platformGet` in the same file).
- **Connections**: `useDrasiConnections` (`web/src/hooks/useDrasiConnections.ts`) - connection modes `server` and `platform`; the seed connections carry `isDemoSeed: true`, which keeps the fetch hook in demo mode on a fresh install (no live fetch is attempted against a demo seed).
- **Live query stream**: `useDrasiQueryStream` (`web/src/hooks/useDrasiQueryStream.ts`) - subscribes over SSE to the drasi-server per-query events endpoint (`GET /api/v1/instances/{instanceId}/queries/{queryId}/events/stream`), handling both lifecycle (status) and result events.
- **Demo mode**: when no non-seed connection is active, or when live fetch fails, `generateDemoData(themeId)` in `drasi/DrasiDemoData.ts` supplies a themed pipeline. Themes: `stocks` (the default spanning-results layout shared with the Drasi PM screenshot), `demo-seed-retail`, `demo-seed-iot`, `demo-seed-fraud`, `demo-seed-supply`, selected per demo connection by `demoThemeForConnection`.
- **State orchestration**: `drasi/DrasiReactiveGraph.state.ts` (`useDrasiReactiveGraphState`) merges connection state with resource data, computes flow filtering and query selection, and implements the source/query/reaction CRUD handlers (live API proxy calls or demo-dataset mutations).
- **Geometry**: `drasi/DrasiReactiveGraph.geometry.ts` (`useDrasiGraphGeometry`) - ResizeObserver-driven runtime node measurement and SVG path computation, so flow lines terminate precisely at each block's edge.
- **Reporting**: `useReportCardDataState` (from `web/src/components/cards/CardDataContext.tsx`) reports `isDemoData` / `isRefreshing` / `isFailed` / `consecutiveFailures` to the card-data context.
- **Provider priority**: live connection (server REST or platform proxy) → demo data (demo-seed connection, no connection, or fetch failure).

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The component takes no props. All state comes from hooks: the selected Drasi connection, the resource poll, the query stream, and card context. |

## UI States
- **Loading**: a `Skeleton`-composed layout (header bar, 4-column KPI row, full-width canvas block) rendered while `isLoading && !drasiData`.
- **Empty**: the card config's `emptyState` - "No Drasi Pipelines" / "No Drasi sources, queries, or reactions found" (`variant: 'info'`, icon `GitBranch`).
- **Demo**: the seed connections keep the card on themed demo data; the stream-samples drawer labels itself demo (`isDemoData` on `StreamSampleDrawer`).
- **Install banner**: when not live (`DrasiInstallBanner`, `DrasiReactiveGraphSections.tsx`), a cyan banner offering the `install-drasi` mission route (`getMissionRoute('install-drasi')`) - the guided install mission in the console's mission catalog.
- **Flow-line states**: `active` / `idle` / `stopped` / `error` (`FlowLineState` in `drasi/DrasiTypes.ts`); hovered or selected nodes highlight their connected lines and dim the rest.
- **Overlays**: expanded-node panel, source/query config modals, connections modal, confirm dialog, and the stream-samples drawer (`DrasiOverlays` in `DrasiReactiveGraphSections.tsx`; modals defined in `drasi/DrasiModals.tsx` behind `DrasiModalShell` - ESC to close, `aria-modal`, backdrop click, scoped inside the card container rather than portaled to body, per #7872; form modals use `closeOnBackdrop={false}`).

## Logic & Patterns
- **Flow discovery**: `computeFlows` (`drasi/DrasiFlowUtils.ts`) - a union-find (DSU) grouping of the tripartite graph with queries as hub nodes. Edges go query→source (via `query.sourceIds`) and reaction→query (via `reaction.queryIds`); node ids are prefixed (`s:` / `q:` / `r:`) so resource kinds with the same id cannot collide in the DSU map. The special flow id `FLOW_ID_ALL` spans all resources.
- **Geometry**: node rects are measured at runtime via ResizeObserver refs (`setSourceEl` / `setQueryEl` / `setReactionEl`); `useDrasiGraphGeometry` recomputes SVG paths between measured edges, with `rectsEqual` change-detection to avoid needless re-renders. `lineStateFor` derives each line's `active`/`idle`/`stopped`/`error` state from hover, selection, and stop-sets.
- **KPI strip**: `eventsPerSec` (live stream length, or a derived demo estimate), `matchRate` (total live results), `activeSources`, and `activeReactions` (reactions not stopped and `status === 'ready'`), computed in a `useMemo` in the component body.
- **Node controls**: each node card carries Stop, Expand, Pin, and Configure (gear) controls plus delete (`DrasiNodeCard.tsx` `NodeControls`); in demo mode these mutate the demo dataset, in live mode they proxy to the Drasi API.
- **Proxy helpers**: `buildDrasiProxyTarget` and `getDrasiResourcePath` (`drasi/DrasiReactiveGraph.utils.ts`) build the live API targets; `buildStreamEndpoint` assembles the SSE URL the stream drawer and a copyable snippet both use.
- **Animation cadence**: `FLOW_ANIMATION_INTERVAL_MS = 3000` and `DRASI_PROXY_TIMEOUT_MS = 10_000` (`drasi/DrasiConstants.ts`).
- **Registration**: card type `drasi_reactive_graph` in `web/src/components/cards/cardRegistry.operations.ts` and `cardRegistry.misc.ts` (component map, lazy import from `./drasi`, default width 12); placed by the Drasi dashboard (`web/src/config/dashboards/drasi.ts`, row `drasi-reactive-graph-1`, route `/drasi`) alongside `drasi_pipeline_health`, `drasi_pipelines`, and `drasi_topology`.

## Notes (Optional)
- **Tests to read for behavior**: the five suites under `web/src/components/cards/drasi/__tests__/` - `DrasiFlowUtils.test.ts` (flow discovery/DSU), `DrasiNodeCard.test.tsx` (node cards and controls), `DrasiReactiveGraph.test.tsx` (component), `DrasiReactiveGraph.utils.test.ts` (proxy and endpoint helpers), `DrasiTypes.test.ts` (types and `rectsEqual`).
- **Sub-module map**: the component's own header comment (`DrasiReactiveGraph.tsx`, lines 1-26) lists all 14 sub-modules with one-line roles; it is the authoritative map when extending the card.
- **Companion docs**: `docs/integrations/drasi.md` is the partner-facing guide (what a Drasi user sees, prerequisites, deployment modes); this page is the contributor-facing complement. `docs/components/TEMPLATE.md` defines the section structure; `docs/components/KVCacheMonitor.md` is the completed reference for a sibling v0.4 suite card (llm-d).

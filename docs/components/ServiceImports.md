# ServiceImports

## Purpose

Use **Service Imports** to see the Multi-Cluster Services (MCS) `ServiceImport` resources across your connected clusters: which remote services each cluster can reach, and where they come from. Each row shows an endpoint icon, the service name, its type (`ClusterSetIP` or `Headless`), the endpoint count, the importing cluster, the source cluster, and the clusterset DNS name. Three tiles above the list count all imports, imports with endpoints ("Healthy"), and imports without ("No Endpoints"). When the backend cannot be reached, the card first shows demo data with a notice that explains MCS.

This is the fifth card on the Services dashboard and the import half of the MCS pair; [ServiceExports.md](ServiceExports.md) covers the export half. It has the same wiring as that card and [GatewayStatus.md](GatewayStatus.md): a config exists, but a **bespoke component renders the card and does not read the config**.

> **Live data caveat:** the backend never fills in `endpoints`, so every live import currently shows a red icon and "0 endpoints". See [Endpoint counts are always 0 on live data](#endpoint-counts-are-always-0-on-live-data).

## Data Sources

- **Primary Hook**: `useServiceImportsCard()` from [useServiceImportsCard.ts](../../web/src/hooks/useServiceImportsCard.ts), imported directly by [ServiceImports.tsx](../../web/src/components/cards/ServiceImports.tsx) (line 12). It is **not** the `useServiceImports` hook that the config names; see [Two hooks, one endpoint](#two-hooks-one-endpoint).
- **Support Hooks**:
  - `useClusters` (`hooks/useMCP`): delays the first fetch until the cluster list has loaded, and supplies cluster names for the demo data.
  - `useCardData`: search, cluster filter, sort, and pagination.
  - `useCardLoadingState`: reports loading, refresh, demo, and failure state to `CardWrapper`.
- **Provider Priority**: localStorage cache (first paint only) → Backend REST → Demo Data. There is no SSE stream and no local-agent path.

How the hook behaves:

1. **Request**: `GET /api/mcs/imports` (line 176) with a bearer token from `getStoredAuthTokenSync` and a 10-second timeout (`FETCH_DEFAULT_TIMEOUT_MS`).
2. **Fallback**: a 503, any other non-ok status, a timeout, or a network error serves `getDemoServiceImports(clusterNames)`, sets `isDemoData: true`, and adds one to `consecutiveFailures`. A successful response clears both.
3. **Cache**: `kc-service-imports-cache` in localStorage, valid for 5 minutes (`CACHE_EXPIRY_MS`). It also records whether the cached rows were demo data.
4. **Auto-refresh**: meant to run every 2 minutes (`DEFAULT_REFRESH_INTERVAL_MS`), but often does not. See [Auto-refresh often does not run](#auto-refresh-often-does-not-run).
5. **Failure**: `isFailed` becomes true after 3 consecutive failures (`FAILURE_THRESHOLD`).

**Backend**: `ListServiceImports` in [mcs.go](../../pkg/api/handlers/k8s/mcs.go) (line 85).

- With no Kubernetes client it returns 503 `{"error": "No cluster access"}` (`httputil.ErrNoClusterAccess`), which triggers the demo fallback.
- Without `?cluster=`, it queries the deduplicated clusters in parallel and returns `{ items, totalCount, clusterErrors? }`. `?namespace=` has no effect here; it is applied only together with `?cluster=`.
- With `?cluster=`, it returns `{ items, totalCount, cluster }` for that one cluster.
- Each request has a 15-second timeout (`mcsDefaultTimeout`), 5 seconds longer than the card waits.
- A cluster without the MCS CRDs contributes no rows and no error. Any other per-cluster failure goes into `clusterErrors`, which this card does not show.

The single-resource route, `GET /api/mcs/imports/:cluster/:namespace/:name`, answers 404 `ServiceImport not found` when nothing matches. This card does not use it. The frontend types are in [mcs.ts](../../web/src/types/mcs.ts) (`ServiceImport`, `ServiceImportList`).

**Demo data**: five templates, of which each cluster gets the first one to three, depending on a hash of its name. When no cluster is reachable, the names `us-east-1`, `us-west-2`, and `eu-central-1` are used.

| Template | Namespace | Type | Endpoints |
| :--- | :--- | :--- | :--- |
| `api-gateway` | `production` | ClusterSetIP | 3 |
| `auth-service` | `production` | ClusterSetIP | 2 |
| `cache-redis` | `infrastructure` | Headless | 1 |
| `metrics-collector` | `monitoring` | ClusterSetIP | 4 |
| `database-proxy` | `data` | ClusterSetIP | 0 |

The last two templates are never shown, because no cluster gets more than three. So demo data never includes an import without endpoints, and its "No Endpoints" tile is always 0.

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config` | `object` | `undefined` | Accepted but not used. The card cannot be scoped to a cluster or namespace through it. |

| Control | Default | Behavior |
| :--- | :--- | :--- |
| Search | empty | Matches `name`, `namespace`, `cluster`, `sourceCluster`, `dnsName`, and `type`. |
| Cluster filter | all | Filters on the importing cluster (`cluster`), not the source. It applies on top of the global cluster filter and is saved in localStorage. |
| Sort | name, ascending | By name, type, or cluster. |
| Page size | 5 | From `defaultLimit: 5` in the component. The config's `pageSize: 10` is not read. |

## UI States

- **Loading**: a bespoke skeleton (a header row and three rounded rows). It shows while the hook loads **or** while the cluster list loads, so cached rows stay hidden until the cluster list is ready.
- **Error**: after three failures in a row, an alert icon, "Failed to load service imports", and a **Retry** button replace the whole card, including the demo rows shown after the first two failures.
- **Empty (no imports)**: an empty list area under tiles that read 0. An empty array is a valid live result, but `<NoMatchingItems />` renders only when there are rows to filter, and the config's `emptyState` ("No Imports") is not read.
- **Empty (no match)**: `<NoMatchingItems />`, when the search or filters hide every row.
- **Demo**: the MCS notice, with a link to the ServiceImport docs, shows whenever the hook reports `isDemoData`. The Demo badge follows the same flag once the card has reported its state; before that, it uses the static `demoDataCards` set.
- **Live**: there is no Live badge, because `service_imports` is not in `liveDataCards`. This matches `isLive: false` in the config.

## Logic & Patterns

### Two hooks, one endpoint

The config says `dataSource.hook: 'useServiceImports'`, but the card renders from a different hook. Both read `/api/mcs/imports`; everything around the request differs.

| | Rendering hook | Registry hook |
| :--- | :--- | :--- |
| Name | `useServiceImportsCard()` | `useServiceImports(cluster?, namespace?)` |
| File | [useServiceImportsCard.ts](../../web/src/hooks/useServiceImportsCard.ts) | [useMCS.ts](../../web/src/hooks/useMCS.ts) (line 208) |
| Used by | the component | the unified hook table, [hookTables.ts](../../web/src/lib/unified/registerHooks/hookTables.ts) (line 112) |
| Request | `fetch` with a bearer token, 10 s timeout | shared `api` client, 15 s timeout (`FETCH_EXTERNAL_TIMEOUT_MS`) |
| Filters | none | `?cluster=` and `?namespace=` |
| Demo data | after a failed request, built from cluster names | in demo mode (`useDemoMode`), two fixed rows |
| After a failure | demo rows, then the error state | returns an `error` message, no demo rows |
| Cache | localStorage, 5 minutes | none |

Service Exports has the opposite problem: two hooks with the **same name** that read **different endpoints**. In both cards, following the config's hook name through the registry leads to code the card does not run. To change what this card shows, edit `useServiceImportsCard`.

### Endpoint counts are always 0 on live data

The icon, the "Healthy" tile, and the "No Endpoints" tile all depend on `endpoints`. `parseServiceImportsFromList` in [pkg/k8s/mcs.go](../../pkg/k8s/mcs.go) (line 237) builds each live import and never sets that field, so the API always returns `0`. With live data, every row therefore has a red icon and "0 endpoints", "Healthy" is 0, and "No Endpoints" equals the total, whatever the real state of the service. Only demo data shows green rows. Do not read a red row as an outage.

The same function sets the source from the first entry of `status.clusters`. An import backed by several clusters shows only that one, and an import with none shows "unknown". The DNS name is built from the name and namespace, not read from the resource.

### Auto-refresh often does not run

Two things keep the 2-minute timer from firing:

- **It may not start.** The timer effect returns early if the first load has not finished, and it runs again only when the cluster list updates. This affects every visit without a valid cache.
- **It restarts on every cluster list update.** `useClusters` returns a new array after each poll, normally every minute, and each new array resets the timer. So while the cluster list keeps updating, the 2 minutes never pass.

### Counts and filters

The header count and all three tiles come from the unfiltered list; the pagination footer uses the filtered one. Searching or filtering changes the footer, not the tiles. The footer appears only when there is more than one page.

### Registration

- [cardRegistry.misc.ts](../../web/src/components/cards/cardRegistry.misc.ts) maps `service_imports` to `ServiceImports` (line 206), with default width 6 (line 423) and membership of the 14-member `demoDataCards` set (line 234).
- [cardRegistry.cluster.ts](../../web/src/components/cards/cardRegistry.cluster.ts) also lists the type, but nothing imports that file. Trace the card through `cardRegistry.misc.ts`.
- There is no `makeUnifiedEntry('service_imports')` in [cardRegistry.core.ts](../../web/src/components/cards/cardRegistry.core.ts) and no entry in [unifiedEntryConfigs.ts](../../web/src/components/cards/unifiedEntryConfigs.ts). The type is listed in [cardMigrationSets.ts](../../web/src/lib/unified/card/adapters/cardMigrationSets.ts) (line 66), but the config does not drive the card today.
- The config is [service-imports.ts](../../web/src/config/cards/service-imports.ts). In the [manifest](../../web/src/components/cards/card-registry-manifest.json), the type is at zero-based `cardTypes` index 315 of 361.

### Placement

- **Services dashboard** (`/services`): `service-imports-1`, 6 x 3 ([services.ts](../../web/src/config/dashboards/services.ts), line 18).
- **Network Overview template** (`network-overview`): 6 x 2 ([templates.ts](../../web/src/components/dashboard/templates.ts), line 283).
- The Network dashboard's `availableCardTypes` ([network.ts](../../web/src/config/dashboards/network.ts)) does not include it.

## Notes

- **Footer**: a usage example, `curl http://<service>.<ns>.svc.clusterset.local`, which no other card in the suite has, and links to the MCS API docs and the GAMMA initiative ([externalApis.ts](../../web/src/config/externalApis.ts), lines 66-71).
- **i18n**: 19 `serviceImports.*` keys in [en/cards.json](../../web/src/locales/en/cards.json). In [zh/cards.json](../../web/src/locales/zh/cards.json) all 19 are still in English.
- **Catalog**: listed as "Service Imports (MCS)" in [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) (line 159). The type also appears in [cardDescriptions.ts](../../web/src/components/cards/cardDescriptions.ts), [cardIcons.ts](../../web/src/components/cards/cardIcons.ts), [INVENTORY.md](../../INVENTORY.md), `pkg/consoleconfig/registry.json`, and the `kubestellar` entry of [projectCardMapping.ts](../../web/src/lib/orbit/projectCardMapping.ts).
- **E2E mock**: [liveMocks.ts](../../web/e2e/mocks/liveMocks.ts) (line 421) answers `**/api/mcs/**` with `{ imports: [] }`. The hook reads `items`, so the card treats this as an empty live result.
- **Tests**:
  - [ServiceImports.test.tsx](../../web/src/components/cards/__tests__/ServiceImports.test.tsx): 4 component cases. It has no skeleton or `isRefreshing` case, unlike the Service Exports suite.
  - [useServiceImportsCard.test.ts](../../web/src/hooks/__tests__/useServiceImportsCard.test.ts): 22 cases for the rendering hook, including "handles empty items array legitimately".
  - [useMCS.imports.test.ts](../../web/src/hooks/__tests__/useMCS.imports.test.ts): 23 cases for the registry hook.
  - [service-imports.test.ts](../../web/src/config/cards/__tests__/service-imports.test.ts): the shared config test.
- **Suite navigation**: [ServiceStatus.md](ServiceStatus.md), [IngressStatus.md](IngressStatus.md), [GatewayStatus.md](GatewayStatus.md), [ServiceExports.md](ServiceExports.md).

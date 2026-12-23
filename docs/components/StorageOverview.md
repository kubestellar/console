# StorageOverview

## Purpose

Use **Storage Overview** to see fleet storage capacity and PersistentVolumeClaim health at a glance: one large Total Capacity tile (gated on real data from reachable clusters), one large PVC count tile, a three-tile Bound/Pending/Failed PVC status breakdown, a storage-class usage list, and a footer with total PVC and cluster counts. It is the Storage dashboard's lead card and the first documented card of the Storage suite (Storage Overview, PVC Status, PV Status, Resource Quota Status).

It is a **config-plus-bespoke hybrid with a phantom hook** - the same wiring class as [EventSummary](EventSummary.md) and [FalcoAlerts](FalcoAlerts.md), with its own twists. A declarative config exists in [storage-overview.ts](../../web/src/config/cards/storage-overview.ts) (69 lines: `type: 'storage_overview'`, `title: 'Storage Overview'`, `category: 'storage'`, `defaultWidth: 4` / `defaultHeight: 3`, `isDemoData: false`, `isLive: true`, a 2-column `status-grid` content block with four field paths, and an `emptyState` "No storage data"), **yet the rendered component never consults it**: there is no `makeUnifiedEntry('storage_overview')` and no `UNIFIED_ENTRY_CONFIGS` entry, so the config's `content` and `emptyState` blocks are unread metadata. [cardRegistry.core.ts](../../web/src/components/cards/cardRegistry.core.ts) line 66 declares the `safeLazy` import, line 169 maps `storage_overview: StorageOverview` in `CARD_COMPONENTS`, line 278 preloads the chunk, and line 334 sets `defaultWidths.storage_overview: 4`.

Unlike the Workloads-suite cards whose `isLive: true` flag was inert, this card's flag **is honored**: `storage_overview` is a member of the registry's 21-member `liveDataCards` set ([cardRegistry.core.ts](../../web/src/components/cards/cardRegistry.core.ts) lines 213-235, entry at line 231), so the config flag matches the Live badge the card renders.

Identity anchors: zero-based `cardTypes` index **333 of 361** in the checked-in [manifest](../../web/src/components/cards/card-registry-manifest.json) (between `stock_market_ticker` and `strimzi_status`); key declared in [cardTypeKeys.ts](../../web/src/config/cards/cardTypeKeys.ts) line 78; migration-set member ([cardMigrationSets.ts](../../web/src/lib/unified/card/adapters/cardMigrationSets.ts) line 92, comment `// useStorageOverview`); catalog entry in [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) line 140 (Storage category, "Total storage capacity and PVC summary", visualization `stats`); default size `storage_overview: { w: 4, h: 3 }` in [dashboardUtils.ts](../../web/src/components/dashboard/dashboardUtils.ts) line 89.

| Dashboard | Card ID | Width × height |
| :--- | :--- | :--- |
| [Storage](../../web/src/config/dashboards/storage.ts) (lead card, lines 68-72) | `storage-1` | 4 × 3 at (0, 0) |
| [Cluster Overview template](../../web/src/components/dashboard/templates.ts) `cluster-overview` (line 30) | - | 4 × 3 |
| [Storage Overview template](../../web/src/components/dashboard/templates.ts) `storage-overview` (line 248) | - | 4 × 3 |

The Storage dashboard's `availableCardTypes` also lists `limit_range_status` (line 95), a card that has a config but no component file (registered via `makeUnifiedEntry`, unlike this card).

## Data Sources

- **What the config names** - `dataSource: { type: 'hook', hook: 'useStorageOverview' }` ([storage-overview.ts](../../web/src/config/cards/storage-overview.ts) line 23) is a **phantom hook**: it has no implementation anywhere in the tree. The name appears in exactly six files (seven occurrences), all dead or registry-side: the config itself, the unified demo table ([demoData.ts](../../web/src/lib/unified/registerHooks/demoData.ts) line 437), the migration-set comment ([cardMigrationSets.ts](../../web/src/lib/unified/card/adapters/cardMigrationSets.ts) line 92), and three test files that pin the registration ([registerHooks.test.ts](../../web/src/lib/unified/__tests__/registerHooks.test.ts) line 149, [registerHooks-coverage.test.ts](../../web/src/lib/unified/__tests__/registerHooks-coverage.test.ts) lines 289 and 334, [registerHooks-expand2.test.ts](../../web/src/lib/unified/__tests__/registerHooks-expand2.test.ts) line 229).
- **What the rendered component calls** - [StorageOverview.tsx](../../web/src/components/cards/StorageOverview.tsx) (281 lines) calls **`useCachedPVCs` directly** (line 17, from [useCachedData.ts](../../web/src/hooks/useCachedData.ts)) plus `useClusters` (line 16), and computes every displayed number itself in a `useMemo` (lines 74-99): total storage from `cluster.storageGB` sums, PVC counts by status, storage-class grouping. There is no `useCardData` layer; filtering happens inline (see Logic & Patterns).
- **Support hooks** - `useChartFilters` (line 41, the card-local cluster filter), `useDemoMode` (line 20), and `useCardLoadingState`-equivalent empty/error branches computed inline (`isFailed`, `pvcsError`, `consecutiveFailures` from the hook's return).
- **Demo data** - `DEMO_STORAGE_OVERVIEW` ([demoData.ts](../../web/src/lib/unified/registerHooks/demoData.ts) line 62) is `{ totalCapacity: 2048, used: 1234, pvcs: 45, unbound: 3 }` - exactly the config's four content-block field paths, and exactly what the rendered card never reads (it computes from `cluster.storageGB` and the PVC array). A reader grepping "storage demo data" finds an object whose shape matches the dead config block, not the render; the card's actual demo fallback rides `useCachedPVCs`' own demo set.

## Props / Configuration

The bespoke component takes no props. Its effective controls:

| Setting | Default | Behavior |
| :--- | :--- | :--- |
| Cluster filter | all | `useChartFilters({ storageKey: 'storage-overview' })` (lines 41-42) - the localStorage-persisted card-local filter applied on top of the global cluster selection. |
| Refresh | - | Header refresh control driven by the shared card hooks; `lastRefresh` from `useCachedPVCs()` propagates to the loading-state computation. |

## UI States

- **Loading** - a custom skeleton (header + stats + list shapes, lines 106-122) with an `sr-only` "Loading storage data..." label for accessibility and tests.
- **Empty** - "No storage data" / hint via `t('storageOverview.noData')` / `noDataHint` (lines 136-138).
- **Error** - the `isFailed || pvcsError` branch renders "Failed to load storage data" with the raw error text (lines 126-134).
- **All fetches failed** - when `consecutiveFailures > 0 && !(clustersRefreshing || pvcsRefreshing) && !isDemoFallback && !isDemoMode`, the card renders a unified error state instead of stale partial cache (#11539, lines 145-151). This is deliberately a separate arm from the plain error branch above it.
- **Demo** - the Demo badge is driven by `isDemoFallback` / `isDemoMode`, not the config's static `isDemoData: false`.

## Logic & Patterns

### Issue-anchored filtering and status rules

Four behaviors are each cited in code comments:

1. **Unreachable-cluster exclusion** (#7479, line 65) - PVCs whose cluster has `reachable === false` are excluded so the card's totals match the Storage page's.
2. **Only `Failed` and `Lost` are failures** (#8516, lines 81-82) - `PVC_FAILED_STATUSES = ['Failed', 'Lost']`; `Released`, `Terminating`, and `Available` are valid lifecycle states, deliberately not counted as failures.
3. **Storage data is valid regardless of `nodeCount`** (#6808, line 102) - the `hasRealData` gate checks `storageGB !== undefined` on reachable clusters, not node counts.
4. **All-fetches-failed error state** (#11539, line 144-145) - see UI States.

### The `hasRealData` gate (lines 101-103)

`hasRealData = !isLoading && filteredClusters.length > 0 && filteredClusters.some(c => c.reachable !== false && c.storageGB !== undefined)`. The big "Total Capacity" number renders `formatStorageStat(totalStorageGB, hasRealData)` - a dash unless some reachable cluster reports `storageGB` - while the three PVC tiles render counts unconditionally via `formatStat`. One tile is data-gated, three are not; the tooltip swaps accordingly (`totalCapacityTooltip` with capacity and cluster count vs `noDataTooltip`).

### Storage-class grouping (lines 85-97, render line 265)

PVCs without a `storageClass` group under `'default'`; groups are sorted by count descending and capped at 5 rows in the render (`stats.storageClasses.slice(0, 5)`).

### Footer

`storageOverview.footer` interpolates total PVCs and the filtered cluster count (lines 275-277).

## Notes

- **The dashboard's own stats block diverges from the page's renderer** - [storage.ts](../../web/src/config/dashboards/storage.ts) declares stats blocks `pvcs`, `pvs`, `bound`, `pending`, `storage-usage` reading `summary.*` paths (lines 24-62), but the Storage page's `getDashboardStatValue` ([Storage.tsx](../../web/src/components/storage/Storage.tsx) line 215) handles `ephemeral`, `pvcs`, `bound`, `pending`, `pvs`, `storage_classes`: the config's `storage-usage` block falls to the default `'-'` arm, and the page's `ephemeral`/`storage_classes` handlers have no config block. The card's own render is unaffected (it computes independently); the divergence is between two other layers.
- **i18n** - `cards:storageOverview.*` carries 35 keys in [en/cards.json](../../web/src/locales/en/cards.json) (block starts line 3104: tooltips, plural forms `acrossClusters_one`/`_other` and `nPVCs_*`, the `allFetchesFailed` pair from #11539), while [zh/cards.json](../../web/src/locales/zh/cards.json) carries 16 of them, all byte-identical to English - 19 keys missing including every tooltip and the error pair. The locale side is under a standing channel decision (#26314: direct-PR translations vs Crowdin revival); the gap is recorded here, not fixed by this page.
- **Tests to cite**:
  - [StorageOverview.test.tsx](../../web/src/components/cards/StorageOverview.test.tsx) - 19 tests / 365 lines: skeleton a11y, empty states, count rendering, all-fetches-failed both arms, error banner, cluster filter, footer, `lastRefresh` propagation.
  - [__tests__/StorageOverview.test.tsx](../../web/src/components/cards/__tests__/StorageOverview.test.tsx) - 10 tests / 263 lines: the #24787 `lastRefresh` case, "PVC status tiles are not clickable".
  - [storage-overview.test.ts](../../web/src/config/cards/__tests__/storage-overview.test.ts) - the shared config-invariant registration.
  - [storage-deep.spec.ts](../../web/e2e/storage-deep.spec.ts) - the page-level e2e: stats tiles, PVC modal; the card itself is exercised through the dashboard.

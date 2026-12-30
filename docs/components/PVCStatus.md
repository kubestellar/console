# PVCStatus

## Purpose

Use **PVC Status** to see every PersistentVolumeClaim across the fleet with its status, capacity and storage class: a four-tile stats row (Total / Bound / Pending / Failed) above a searchable, sortable, paginated PVC list. It is the Storage dashboard's second card and the suite's first **list-card** specimen (Storage Overview is the lead stats tile; PV Status and Resource Quota Status complete the suite).

It is a **hybrid with a live hook and a dead config surface** - the inverse twist of the lead card ([StorageOverview](StorageOverview.md) names a phantom hook but renders bespoke). A declarative config exists in [pvc-status.ts](../../web/src/config/cards/pvc-status.ts) (121 lines: `type: 'pvc_status'`, `title: 'PVC Status'`, `category: 'storage'`, `defaultWidth: 6` / `defaultHeight: 3`, `isDemoData: false`, `isLive: true`, filter definitions with storage key `pvc-status-unified`, a 6-column `list` content block with `pageSize: 10`, and a `drillDown: { action: 'drillToPVC' }`), **yet the rendered component never consults it**: there is no `makeUnifiedEntry('pvc_status')` and no `UNIFIED_ENTRY_CONFIGS` entry, so the config's columns, filters, page size and drill-down params are unread metadata. [cardRegistry.core.ts](../../web/src/components/cards/cardRegistry.core.ts) line 58 declares the `safeLazy` import, line 163 maps `pvc_status: PVCStatus` in `CARD_COMPONENTS`, line 273 preloads the chunk, and line 328 sets `defaultWidths.pvc_status: 6`.

Unlike the Workloads-suite cards whose `isLive: true` flag was inert, this card's flag **is honored**: `pvc_status` is a member of the registry's 21-member `liveDataCards` set ([cardRegistry.core.ts](../../web/src/components/cards/cardRegistry.core.ts) line 227), so the config flag matches the live badge the card renders.

Identity anchors: zero-based `cardTypes` index **270 of 361** in the checked-in [manifest](../../web/src/components/cards/card-registry-manifest.json); key declared in [cardTypeKeys.ts](../../web/src/config/cards/cardTypeKeys.ts) line 70; migration-set member ([cardMigrationSets.ts](../../web/src/lib/unified/card/adapters/cardMigrationSets.ts) line 35, comment `// usePVCs`, in the "Resource status cards" group); catalog entry in [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) line 141 (Storage category, "Persistent Volume Claims with status breakdown", visualization `table`); default size in [dashboardUtils.ts](../../web/src/components/dashboard/dashboardUtils.ts) line 50.

| Dashboard | Card ID | Width × height |
| :--- | :--- | :--- |
| [Storage](../../web/src/config/dashboards/storage.ts) (second card, lines 74-77) | `storage-2` | 8 × 3 at (4, 0) |
| [Storage Overview template](../../web/src/components/dashboard/templates.ts) `storage-overview` (line 249) | - | 8 × 3 |

Note the placement divergence: the dashboard and template pin width 8, while the config's `defaultWidth: 6` (config line 18) and the registry's `defaultWidths.pvc_status: 6` (line 328) both say 6, and [dashboardUtils.ts](../../web/src/components/dashboard/dashboardUtils.ts) line 50 says 8 - three width sources disagree (6 / 6 / 8). The dashboard's explicit 8x3 wins where placed; the 6-wide default applies elsewhere.

## Data Sources

- **What the config names** - `dataSource: { type: 'hook', hook: 'usePVCs' }` ([pvc-status.ts](../../web/src/config/cards/pvc-status.ts) line 24) names a hook that **actually exists**, unlike the lead card's phantom `useStorageOverview`: [usePVCs.ts](../../web/src/hooks/mcp/storage/usePVCs.ts) is a real 449-line implementation (signature line 86: `usePVCs(cluster?, namespace?)`, localStorage-backed cache keyed `pvcs:<cluster>:<namespace>`), registered in the unified hook table ([hookTables.ts](../../web/src/lib/unified/registerHooks/hookTables.ts) line 87: `{ name: 'usePVCs', dataField: 'pvcs', arity: 'cluster+namespace' }`).
- **But the rendered component bypasses it** - [PVCStatus.tsx](../../web/src/components/cards/PVCStatus.tsx) (333 lines) calls **`useCachedPVCs`** (line 76, from [useCachedData.ts](../../web/src/hooks/useCachedData.ts) - the cached wrapper, a different hook than the config names) plus `useGlobalFilters` (line 77) and `useCardData` (lines 127-139). So the config's data source is wired into the unified registry but not into this card's render path.
- **Support hooks** - `useCardLoadingState` (line 7) centralizes skeleton/empty/error states; `useCardData<PVC, SortByOption>` owns search, local cluster filter, sort and pagination.
- **Demo data, two of three surfaces reachable** - the unified demo table's `DEMO_STORAGE_OVERVIEW` carries `pvcs: 45` but there is no `DEMO_PVCs` entry in the unified table; the actual demo set is `getDemoPVCs()` in [storageDemoData.ts](../../web/src/hooks/mcp/storage/storageDemoData.ts) (7 PVCs across prod-east/staging/vllm-d: 6 Bound + 1 Pending, capacities 10Gi-1Ti), consumed by `usePVCs`' demo branch (line 133), while the rendered card's demo fallback rides `useCachedPVCs`' own demo path.

## Props / Configuration

The bespoke component takes no props. Its effective controls come from `useCardData` with its own storage keys (the config's `pvc-status-unified` keys are metadata-only):

| Setting | Default | Behavior |
| :--- | :--- | :--- |
| Search | (empty) | `CardSearchInput` matching `name`, `namespace`, `cluster`, `storageClass`, case-insensitive substring (search fields, component line 129). Storage key `pvc-status`. |
| Cluster filter | all | Local cluster-select on top of the global filter, via `useCardData`'s `clusterField: 'cluster'`. |
| Sort | `status` asc | Options with the component's own `PVC_SORT_COMPARATORS` (status, capacity, age and text comparators) - not the config's column list. |
| Page size | 10 | `defaultLimit: 10` (line 138); `CardPaginationFooter` appears when needed. |
| Row click | none | The list row carries `title="PVC drilldown not available"` (line 282) - the config's `drillToPVC` action names a real drill-down surface ([usePVCDrillDown.ts](../../web/src/components/drilldown/views/usePVCDrillDown.ts) line 34, and `PVCDrillDown.tsx`), but the rendered row is NOT wired to it. |

## UI States

- **Loading** - the `useCardLoadingState` skeleton branch; cached rows stay visible during a background refresh.
- **Empty** - "No PVCs" / "Persistent Volume Claims will appear here" (lines 197-198, hardcoded English).
- **Error** - "Failed to load PVC data" with the raw error text (lines 190-191, hardcoded English).
- **Demo** - the Demo badge is driven by `isDemoFallback` / `isDemoMode` from the cached hook, not the config's static `isDemoData: false`.

## Logic & Patterns

1. **Issue-anchored counting rules in the stats row** (lines 164-173): the stats `useMemo` counts `Bound`, `Pending`, and `failed: result.length - bound - pending` - the code comment cites **#7464**: "Previously only 'Lost' was counted, missing 'Failed' and other error states". This card's failure bucket is *everything not Bound/Pending*, deliberately broader than the lead card's `['Failed','Lost']` `PVC_FAILED_STATUSES` (#8516): `Released` and `Terminating` count as failures here but not there. And **#7457** (lines 80-81): the global cluster filter is applied first so PVC counts match the StorageOverview card - "Previously this card ignored global filters, causing count discrepancies."
2. **A third filter layer in the stats row** - the global filter is applied first (lines 82-85), then `useCardData` owns search + local cluster filter + sort + pagination; but the **stats `useMemo` re-implements the local cluster filter and search inline** (lines 142-162) rather than reading from `useCardData` - an approximation the code itself flags ("approximate: apply local cluster filter + search to pvcs", line 141). If `useCardData`'s filtering logic ever diverges from this inline copy, the stats row and the list would disagree.
3. **Status sort order** (lines 25, 46): `STATUS_ORDER = { failed: 0, lost: 0, pending: 1, bound: 2 }` with unknown statuses defaulting to `?? 1` (same bucket as pending) - sorting by status puts failures first.
4. **Capacity parsing for sort** (lines 27-43): `parseCapacity` converts Kubernetes binary-suffix strings (`Ki|Mi|Gi|Ti|Pi`, case-insensitive) to bytes; unparsable capacities sort as 0 (descending capacity sort puts them last). `age` sorting uses `compareDurations` from [valueComparators.ts](../../web/src/lib/cards/valueComparators.ts) - duration-aware, not text (the test file pins this).
5. **Status icon/color mapping is three-bucket** (lines 52-72): `bound` → green CheckCircle, `pending` → yellow Clock, everything else → red AlertTriangle (case-insensitive match on the raw status string) - consistent with #7464's broad failure bucket.
6. **AI actions on non-Bound rows only** (lines 302-307): `CardAIActions` renders per-row when `pvc.status !== 'Bound'`, passing `{ kind: 'PersistentVolumeClaim', name, namespace, cluster, status }` and a synthesized issue message that interpolates the storageClass when present.

## Notes

- **The config's column set is unread metadata**: the 6-column `list` block (cluster/namespace/name/status/capacity/storageClass), `pageSize: 10`, filter definitions and `drillDown` params all describe a unified-adapter render path that does not exist for this type; the component's own `useCardData` call (with different storage keys, its own search fields, its own comparators and `defaultLimit: 10`) is the effective configuration.
- **i18n** - `pvcStatus` in [en/cards.json](../../web/src/locales/en/cards.json) (line 4468) carries exactly **1 key** (`searchPlaceholder: "Search PVCs..."`); the [zh](../../web/src/locales/zh/cards.json) locale has no `pvcStatus` block at all (the whole block is missing, not just values). The rendered card also hardcodes English strings the locale never sees: the stats-row labels use `t('common.total')`/`t('common.pending')`/`t('common.failed')` but "Bound" is a bare literal (line 259), as are "No PVCs", "Persistent Volume Claims will appear here" (lines 197-198), "Failed to load PVC data" (line 190) and `title="PVC drilldown not available"` (line 282). The locale side is under a standing channel decision (#26314: Crowdin revival; its follow-up was declined not-planned 2026-12-29 in #26642 and waits on a re-proposal); the gap is recorded here, not fixed by this page. `titles.pvc_status`/`descriptions.pvc_status` exist in both en and zh (byte-identical English in zh).
- **Tests to cite**: [__tests__/PVCStatus.test.tsx](../../web/src/components/cards/__tests__/PVCStatus.test.tsx) (10 tests / 150 lines: renders-without-crashing, `useCardLoadingState` invocation, skeleton, empty, demo/non-demo, fetch failure, background refresh with cached data, demo fallback reporting, "sorts ages by duration, not by text") - this card has NO co-located `PVCStatus.test.tsx` next to the component (unlike the lead card's dual suite); the `__tests__/` copy is the only unit suite. [pvc-status.test.ts](../../web/src/config/cards/__tests__/pvc-status.test.ts) (the shared config-invariant registration via `registerCardConfigTest`); [storage-deep.spec.ts](../../web/e2e/storage-deep.spec.ts) (the page-level e2e: PVC count stat, "PVCs bound" sublabel, PVC modal - the card is exercised through the dashboard).

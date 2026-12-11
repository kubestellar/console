# GPUInventory

## Purpose
Displays a searchable, sortable inventory of GPU-equipped Kubernetes nodes across clusters, summarizing total, in-use, and available GPUs and letting users filter by cluster or node taint and drill into individual GPU nodes.

- **Source:** `web/src/components/cards/GPUInventory.tsx`
- **Card types:** `gpu_inventory` (alias `gpu_list`) in `web/src/components/cards/cardRegistry.core.ts` and `web/src/components/cards/cardRegistry.cluster.ts`
- **Metadata & defaults:** `cardTitles.ts` (`"GPU Inventory"`), `cardDescriptions.ts`, `cardIcons.ts` (`Cpu`, `text-green-400`), `web/src/config/cards/gpu-inventory.ts` (`defaultWidth: 6`, `defaultHeight: 3`), and `web/src/config/dashboards/gpu.ts` (`gpu-inventory-1`)
- **Tests:** `web/src/components/cards/__tests__/GPUInventory.test.tsx` and `web/src/components/cards/__tests__/GPUTaintFilter.test.tsx`

## Data Sources
- **`useCachedGPUNodes(cluster)`** (defined in `web/src/hooks/useCachedGPU.ts`, re-exported via `web/src/hooks/useCachedData.ts`):
  - Queries `/api/mcp/gpu-nodes` via `getClusterFetcher()<'gpu-nodes'>` (single-cluster path or deduplicated multi-cluster fan-out), validated with `GPUNodesResponseSchema` / `GPUNodeSchema`.
  - Uses cache key `gpuNodes:${cluster || 'all'}` under refresh category `'gpu'`, with `throwIfPartialFailureEmpty: true` so transient partial failures preserve cached inventory instead of overwriting with `[]`, and falls back to `getDemoGPUNodes()` when demo data is active.
- **`useGPUTaintFilter(rawNodes)`** (`web/src/components/cards/GPUTaintFilter.tsx`): derives `distinctTaints`, `toleratedKeys`, `toggle`, `clear`, and `visibleNodes` to filter out tainted GPU nodes unless tolerated.
- **`useCardData<GPUNode, SortByOption>(...)`** (`web/src/lib/cards/cardHooks.ts`, defined in `web/src/lib/cards/cardSort.ts`): handles search (`['name', 'cluster', 'gpuType']`), cluster filtering (`clusterField: 'cluster'`, `storageKey: 'gpu-inventory'`), sorting (`utilization`, `name`, `cluster`, `gpuType`), and pagination (`defaultLimit: 5`).
- **`useDrillDownActions().drillToGPUNode`** (`web/src/hooks/useDrillDown.actions.ts`): opens the `gpu-node` drill-down view with `{ cluster, node, gpuType, gpuCount, gpuAllocated, utilization }`.

## Props / Configuration
- `GPUInventoryProps`:
  - `config?: Record<string, unknown>` — Optional card configuration object passed by the card host; `config?.cluster` is read as `string | undefined` to scope `useCachedGPUNodes(cluster)`.

## UI States
- **Loading (Skeleton):** Rendered when `showSkeleton` from `useCardLoadingState` is `true` (header title + rounded badge shimmer, 3 stat box shimmers of height `50`, and 3 node row shimmers of height `70`).
- **Empty State:** When `totalItems === 0 && rawNodes.length === 0`, displays a centered `Cpu` icon badge with `t('gpuInventory.noGPUNodes')` and `t('gpuInventory.noGPUResourcesDetected')`.
- **Populated State:**
  - **Header controls:** Green `StatusBadge` showing total GPU count (`t('gpuInventory.gpuCount', { count: stats.totalGPUs })`), optional selected/available cluster indicator (`Server` icon) when clusters are filtered, `CardClusterFilter` (`minClusters={1}`), `GPUTaintFilterControl`, and `CardControls` (sort field/direction + limit selector).
  - **Search:** `CardSearchInput` with `t('gpuInventory.searchPlaceholder')`.
  - **Summary row:** Three stat boxes for `total`, `inUse` (`text-purple-400`), and `available` (`text-green-400`) GPU counts.
  - **Node list:** Each `GPUNode` row displays `Server` icon, node name, `ChevronRight`, `ClusterBadge`, GPU model (`gpuType`), allocated/total ratio (`gpuAllocated/gpuCount`), and either a purple utilization progress bar (`gpuCount > 0`) or `t('gpuInventory.noGPUsAvailable')`.
  - **Pagination:** Shown via `Pagination` when `needsPagination && itemsPerPage !== 'unlimited'`.
- **Error / Simulated Fallback Banner:** When `error` is truthy, renders a yellow footer banner with `t('gpuInventory.usingSimulatedData')`.

## Logic & Patterns
- **Zero-GPU division guard:** `safeGpuUtilization(node)` returns `node.gpuCount > 0 ? (node.gpuAllocated / node.gpuCount) * 100 : 0` to avoid `NaN`/`Infinity` during sorting, bar widths, and drill-down payloads.
- **Taint-aware stats:** `stats` (`totalGPUs`, `allocatedGPUs`, `availableGPUs`) are aggregated over `taintFilteredRawNodes` so summary counts reflect active taint toleration toggles.
- **Keyboard accessibility:** Each node row uses `role="button"`, `tabIndex={0}`, `aria-label={t('cards:gpuInventory.viewNodeDetailsAria', { node: node.name })}`, and handles `Enter` / `Space` (`e.target === e.currentTarget` guard) to invoke `drillToGPUNode`.
- **Localization:** Uses `useTranslation('cards')` with keys under `gpuInventory` in `web/src/locales/en/cards.json`.

## Notes (Optional)
- `gpu_list` in `cardRegistry.core.ts` and `cardRegistry.cluster.ts` maps to the same `GPUInventory` component for backward compatibility.
- The companion declarative card config in `web/src/config/cards/gpu-inventory.ts` defines metadata and column schema for unified card tooling while `GPUInventory.tsx` provides the interactive card implementation.

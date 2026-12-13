# GPUInventoryHistory

## Purpose
Shows how GPU allocation changes over time, so operators can plan capacity and spot usage patterns. The card plots allocated and free GPUs from periodic metrics snapshots (stacked by GPU type or as allocated/free totals), shows current totals, a trend arrow and churn metrics, and has a per-node table view of the latest snapshot. Title "GPU Inventory History" (`cardTitles.ts`); one-line description in `cardDescriptions.ts` (`gpu_inventory_history` row).

Registration: card type `gpu_inventory_history` in `web/src/components/cards/cardRegistry.core.ts` and `cardRegistry.cluster.ts` (default width 8, listed in `liveDataCards`), and in `card-registry-manifest.json`. Placed by the GPU Reservations dashboard (`web/src/config/dashboards/gpu.ts`) as `gpu-inventory-history-1` (6 × 3).

Files: `GPUInventoryHistory.tsx` (state switch), `useGPUInventoryHistory.ts` (all data logic), `GPUInventoryHistoryChart.tsx` (header, controls, stats, table), `GPUInventoryHistory.parts.tsx` (constants, demo data, the ECharts chart).

## Data Sources
- **Snapshots**: `useMetricsHistory` (`web/src/hooks/useMetricsHistory.ts`). This card mounts the *driver* variant, which polls clusters, pod issues and GPU nodes and captures a snapshot 5 seconds after mount and then every 10 minutes. Captures are skipped while no clusters are loaded. Snapshots are kept in the browser's `localStorage` (`kubestellar-metrics-history`, at most 1008 snapshots, about 7 days), so history is per browser, not shared between users.
- **Current GPU nodes**: `useCachedGPUNodes` (`web/src/hooks/useCachedData.ts`) for loading, refresh, demo-fallback and failure state, the `refetch` action, and the filter options.
- **Filters and mode**: `useGlobalFilters` (global cluster selection) and `useDemoMode`.
- **Card state reporting**: `useCardLoadingState` with `hasAnyData` true when there are GPU nodes or any snapshot, and `isDemoData` true in demo mode or on demo fallback.
- **Demo data**: `generateDemoData` (24 hourly points around 18 of 32 GPUs allocated) and `generateDemoTableRows` (four nodes) in `GPUInventoryHistory.parts.tsx`.

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The component takes no props. All state comes from the hooks above and local UI state. |

## UI States
- **Loading**: header, stats and chart skeletons while `useCachedGPUNodes` is loading with no nodes yet.
- **No history**: "No GPU History" / "No historical GPU data available yet. Data is collected every 10 minutes." when there are no GPU nodes, no snapshots and demo mode is off.
- **Failure**: "Failed to load GPU inventory" with a Retry button that calls `refetch()` (shown when `showEmptyState` is true; see Notes).
- **Chart view** (default): stacked ECharts area lines. `By Type` (default) stacks allocated GPUs per GPU type plus free; `Aggregate` stacks allocated plus free. At most 8 series are drawn (`MAX_CHART_SERIES`); further GPU types are summed into `Other`.
- **Table view**: one row per node from the latest snapshot that has GPUs (cluster, node, type, allocated / total / free, utilization %), 8 rows per page (`TABLE_PAGE_SIZE`).
- **Header and stats**: current usage % (green below 50, yellow from 50, red from 80), trend arrow, peak / average / minimum usage, and churn metrics (arrival rate, departure rate, approximate average allocation duration) with tooltips.

## Logic & Patterns
- **Filtering** (`filterGPUNodes`, applied to every snapshot): global cluster selection, then the card's local cluster filter, then the GPU type dropdown, then the node dropdown. GPU types come from `resolveGPUType` (missing types become `Unknown`).
- **Chart points**: one per snapshot, summing allocated and total GPUs of the filtered nodes. If any point has a non-zero total, zero-total points are dropped.
- **Trend**: compares the average allocated GPUs in the first and second halves of the last 6 points (`RECENT_SNAPSHOT_WINDOW`); a change above 1 GPU (`TREND_CHANGE_THRESHOLD`) is up or down, otherwise stable. Fewer than 3 points is always stable.
- **Churn**: for each pair of consecutive snapshots that have GPUs, per-node increases in allocated GPUs count as arrivals and decreases as departures; rates are averaged per interval. Average duration is mean allocated GPUs divided by the arrival rate, shown in minutes or hours using the median snapshot interval (10 minutes when there are too few snapshots). Churn is not shown in demo mode.
- **Dropdowns**: the GPU type and node menus close on an outside click or Escape.

## Notes (Optional)
- **Live mode can briefly plot demo data**: `chartData` falls back to `generateDemoData()` whenever there are no snapshots, even when demo mode is off. On a fresh browser with GPU nodes loaded but no snapshot yet (the first capture runs 5 seconds after mount, and none run while no clusters are loaded), the chart shows generated numbers without the demo badge, while the table view is empty.
- **The failure view is rarely reachable**: `showEmptyState` is true only when there are no GPU nodes and no snapshots, but the earlier "No GPU History" branch already returns in that case unless demo mode is on. So a fetch failure with no cached data shows "No GPU History" rather than the Retry view.
- **Cluster matching is by substring**: both cluster filters keep a node when either name contains the other, so selecting `prod` also matches `prod-2`.
- **Tests to read for behavior**: `web/src/components/cards/__tests__/GPUInventoryHistory.test.tsx` (render, loading-state reporting, demo and failure modes, a zero-total snapshot mixed with real data).

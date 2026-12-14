# GPUNodeHealth

## Purpose
Shows the health of every GPU node across connected clusters and lets operators install a scheduled health-check CronJob per cluster. Each node gets a status (healthy, degraded or unhealthy) with the individual checks and issues behind it. Title "GPU Node Health" (`cardTitles.ts`); one-line description in `cardDescriptions.ts` (`gpu_node_health` row).

Registration: card type `gpu_node_health` maps to `ProactiveGPUNodeHealthMonitor` in `web/src/components/cards/cardRegistry.core.ts` (default width 6, listed in `liveDataCards`). Placed by the GPU Reservations dashboard (`web/src/config/dashboards/gpu.ts`) as `gpu-node-health-1`, titled "GPU Node Health Monitor" (6 × 3).

Files: `ProactiveGPUNodeHealthMonitor.tsx` (data, filters, layout), `.NodeListPanel.tsx` (expandable node rows), `.StatusPanels.tsx` (`StatusBadge`, `CheckRow`), `.CronJobPanel.tsx` (per-cluster CronJob management), `.constants.ts` (sort options, page size, CronJob defaults, tier descriptions, check labels).

## Data Sources
- **Node health**: `useCachedGPUNodeHealth` (`web/src/hooks/useCachedGPU.ts`), cache key `gpu-node-health:all`, refresh category `pods`. The card calls it without a cluster, so it reads the backend `gpu-nodes/health` endpoint for all clusters, with an SSE progressive fetcher that fills the list as clusters answer. Results persist in the cache, and `getDemoCachedGPUNodeHealth()` supplies demo data.
- **CronJob status and actions**: `useGPUHealthCronJob(cluster)` in the same file. Status comes from the backend `gpu-nodes/health/cronjob` endpoint. Install (`POST`) and uninstall (`DELETE`) go to the local kc-agent's `/gpu-health-cronjob`, so they run with the user's own cluster credentials.
- **Drill-down**: `useDrillDownActions().drillToNode(cluster, nodeName, { issue })`.
- **Card state reporting**: `useCardLoadingState`, with `isDemoData` set from the hook's demo fallback and `lastRefresh` for the "Updated Xm ago" display.

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The component takes no props. It is wrapped in `DynamicCardErrorBoundary`. |

CronJob defaults (`ProactiveGPUNodeHealthMonitor.constants.ts`): schedule `*/5 * * * *`, namespace `nvidia-gpu-operator`, check tier 2.

## UI States
- **No nodes**: "No GPU Nodes Found" / "Connect clusters with GPU nodes to enable health monitoring", plus a "CronJob Setup" button (see Notes).
- **Summary row**: counts of unhealthy, degraded and healthy nodes, tinted red, yellow and green when non-zero.
- **Node list**: five nodes per page (`PAGE_SIZE`) with a status badge. Expanding a row shows each health check (`CheckRow`, labels from `CHECK_LABELS`), the issue list, and a "View node details" button that drills down to the node with its first issue. Rows support keyboard navigation within the list.
- **CronJob panel** (gear button in the controls row): one row per cluster that has GPU nodes, showing installed or not installed, schedule, tier, last result, and latest results. Users with permission can install (namespace, cron schedule, tier 1–4), change the tier, or uninstall after a confirm step; users without it see "No permissions". Tier 4 shows a warning that it creates debug pods on GPU nodes.

## Logic & Patterns
- **Status counting**: any status other than `healthy` or `degraded` counts as unhealthy in the summary.
- **Filtering**: the card-local cluster filter keeps exact cluster-name matches. Search matches node name, cluster, GPU type or any issue text (case-insensitive). Changing search, filter or sort returns to page 1.
- **Sorting**: by status (default, ascending: unhealthy, degraded, healthy, then unknown), node, cluster or GPU count, in either direction.
- **Check tiers** (`TIER_OPTIONS`): 1 Critical (node ready, cordoned, stuck pods, operator pods, GPU events); 2 Standard (adds GPU capacity, pending pods, driver, node conditions, quotas); 3 Full (adds utilization, MIG drift, RDMA, failed jobs, evictions); 4 Deep (adds nvidia-smi, dmesg and NVLink; needs privileged access). When a CronJob is installed, the panel takes its tier from the reported status.

## Notes (Optional)
- **"CronJob Setup" in the empty state does nothing visible**: the button toggles `showCronJobPanel`, but the CronJob panel is only rendered in the card's non-empty layout, and that branch returns early. The panel would also list no clusters there, because its clusters come from the (empty) node list.
- **No global cluster filter**: the component does not read `useGlobalFilters`; only its own cluster filter narrows the list.
- **Page-size dropdown has no effect**: `CardControlsRow` passes `limit` and `onLimitChange` to `CardControls`, which shows its limit dropdown by default (`showLimit = true`). This card passes `limit: PAGE_SIZE` with a no-op `onLimitChange`, so picking another value keeps five nodes per page.
- **Tests to read for behavior**: `web/src/components/cards/__tests__/ProactiveGPUNodeHealthMonitor.test.tsx` (render, loading-state reporting, demo and failure modes, background refresh, the CronJob status skeleton).

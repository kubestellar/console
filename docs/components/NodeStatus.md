# NodeStatus

## Purpose
Lists the Kubernetes nodes of all connected clusters, with their status, roles, and CPU and memory capacity. Operators use it to see which nodes exist and to spot one that is not ready. The card has no component file of its own: it is a config object, `web/src/config/cards/node-status.ts`, drawn by the shared `UnifiedCard` component.

## Data Sources
- **Primary hook**: `useNodes` (`web/src/hooks/mcp/compute.ts`), called without a cluster, so it loads nodes from every cluster.
- **How the config finds the hook**: the config names it (`dataSource.hook: 'useNodes'`). `web/src/lib/unified/registerHooks/hookTables.ts` maps that name to the hook and to its `nodes` field.
- **Provider priority**: demo mode returns `getDemoNodes()` (`web/src/hooks/mcp/compute/demoData.ts`). Otherwise the hook streams from `/nodes/stream`, and each cluster's nodes appear as they arrive. The hook can also ask the local agent, but only for a single named cluster, so this card never does.
- **Refresh**: the hook has no timer. It loads when the card mounts, and again when demo mode changes.
- **Card state reporting**: `useReportCardDataState` (`web/src/components/cards/CardDataContext`), called by `UnifiedCard`.

## Props / Configuration
The card takes no props. Its settings are in `nodeStatusConfig`:

| Setting | Value | Description |
| :--- | :--- | :--- |
| `filters` | text, cluster-select | Search over name, cluster, and status, plus a cluster dropdown. |
| `content.type` | `list` | Drawn by `ListVisualization`. |
| `content.pageSize` | `10` | Nodes per page. |
| `content.columns` | six columns | Cluster, name, status, roles, CPU, and memory. |
| `emptyState` | "No Nodes" | Shown when there is nothing to list. |
| `loadingState` | list, 5 rows | Skeleton with a search bar. |

## UI States
- **Loading**: the five-row skeleton, until the first cluster's nodes arrive.
- **Empty**: "No Nodes" and "No Nodes found in the selected clusters". The same text appears when a search has no match.
- **Error**: the card has no error state in practice. If the stream fails, `useNodes` returns an empty list and no error, so the card shows the empty state.
- **List**: one row per node, in the order the data arrives. Rows have no column headings and cannot be clicked or sorted.
- **Pagination**: with more than 10 nodes, a footer shows the range, the total, and previous and next buttons.

## Logic & Patterns
- **Rendering path**: `UnifiedCard` (`web/src/lib/unified/card/UnifiedCard.tsx`) loads the data, applies the filters (`useCardFiltering`), and passes the rows to `ListVisualization`. Each column's `render` value picks a cell renderer from `web/src/lib/unified/card/renderers/registry.ts`.
- **Search**: case-insensitive, and matches any part of the name, cluster, or status.
- **Status colors**: `getStatusColors` (`web/src/lib/cards/statusColors.ts`) looks for keywords inside the status text.
- **Registration**: card type `node_status`, created with `makeUnifiedEntry` in `web/src/components/cards/cardRegistry.core.ts` from the list in `web/src/components/cards/unifiedEntryConfigs.ts` (default width 6).
- **Placement**: the Nodes dashboard (`web/src/config/dashboards/nodes.ts`) as `node-status-1` (12 × 4), and the Air-Gap Readiness dashboard (`web/src/config/dashboards/airgap.ts`) as `airgap-node-status` (4 × 3).
- **Adding a similar card**: write a config file, then add it to `unifiedEntryConfigs.ts` and to a card registry. If the data hook is new, add it to `hookTables.ts`.

## Notes (Optional)
- **A `NotReady` node has a green badge**: the color keywords include "ready", which also matches "NotReady". Read the status text, not the color. `Unknown` is yellow.
- **The cluster dropdown is empty**: it offers only "All", because neither the config nor the filter supplies a list of clusters. Use the search box to narrow the list to one cluster.
- **Searching from a later page can look empty**: the page number does not reset, so the card can show "No items to display" although there are matches. Go back to the first page before searching.
- **Live data is marked as demo**: `useNodes` does not report whether its data is demo data, so the card falls back to `isDemoData: true` in its config and shows the Demo badge.
- **Failed clusters are not shown**: `useNodes` collects an error for each cluster it cannot read, such as a missing permission, but the card does not display them. A cluster can be missing from the list without a message.
- **Not shown**: cordoned nodes look the same as other nodes, and node conditions are not listed, although the card's description mentions them.
- **Raw values**: CPU and memory appear exactly as Kubernetes reports them, for example `32Gi`. Several roles are joined with a comma and no space.
- **Filters are not saved**: the config sets a `storageKey` for each filter, but `useCardFiltering` does not use it.
- **Hardcoded text**: the search placeholder and the empty state are English strings in the config, not translation keys.
- **Tests**: `web/src/config/cards/__tests__/node-status.test.ts` covers the config. `web/src/lib/unified/card/__tests__/` covers the shared card code.

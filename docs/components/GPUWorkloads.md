# GPUWorkloads

## Purpose
Displays Kubernetes pods that consume GPU resources across managed clusters, allowing users to monitor status, inspect pod details via drill-down, and diagnose issues.

## Data Sources
- **Primary Hooks**:
  - `useCachedGPUNodes`: Retrieves GPU-capable nodes (`cluster:node` keys).
  - `useCachedAllPods`: Retrieves pods across clusters to match GPU workloads.
- **Support Hooks**:
  - `useClusters`: Warms cluster metadata cache.
  - `useCardData`: Handles search filtering, sorting, and pagination.
  - `useCardLoadingState`: Reports loading, refresh, demo fallback, and failure states to `CardWrapper`.
  - `useDrillDownActions`: Provides `drillToPod` navigation on row click.
- **Provider Priority**: Cached MCP data → Live refresh → Demo fallback (`isDemoData`).

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config` | `Record<string, unknown>` | `undefined` | Optional card configuration passed by `CardWrapper`. |

Card definition (`web/src/config/cards/gpu-workloads.ts`):
- **Type**: `gpu_workloads` (`category: compute`)
- **Default Size**: `6 x 3`, `pageSize: 10`

## UI States
- **Loading**: `Skeleton` placeholders shown when no cached GPU nodes or pods exist yet.
- **Empty**: Renders an empty state when no pods match GPU workload criteria or active filters.
- **Error**: Reported via `useCardLoadingState` (`isFailed`, `consecutiveFailures`).

## Logic & Patterns
- **Filtering**: Pre-filters `allPods` to pods with a `cluster` that request GPU resources (`hasGPUResourceRequest`), are scheduled on a GPU node (`gpuNodeKeys`), or carry GPU workload labels; further filtered by `CardClusterFilter` and `CardSearchInput`.
- **Sorting**: Supports `status` (error/pending states first via `STATUS_ORDER`), `name`, `namespace`, and `cluster` via `GPU_SORT_COMPARATORS`.
- **AI Integration**: `CardAIActions` for diagnosing GPU workload issues.
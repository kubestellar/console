# GPU Reservations

User-facing guide to the GPU Reservations page (`/gpu-reservations`), the console's core dashboard for scheduling GPU capacity across connected clusters.

## What the page does

The page has five tabs (Overview, Calendar, Reservations, Inventory, Dashboard), switched in `web/src/components/gpu/GPUReservations.tsx`:

- **Overview**: fleet stats (total, allocated, available, unschedulable GPUs), the filtered reservations list, and utilization summaries.
- **Calendar**: month grid of reservations, with create-from-date and expand-in-place.
- **Reservations**: searchable, filterable list of all reservations with "only mine" toggle.
- **Inventory**: GPU inventory per cluster and GPU type.
- **Dashboard**: cards over reservations, utilization, and node GPU health (`web/src/config/dashboards/gpu.ts`, 10 cards including `gpu_overview`, `gpu_status`, `gpu_inventory`, `gpu_utilization`, `gpu_usage_trend`, `gpu_node_health`).

## What a reservation is

A reservation is a request for a number of GPUs on one cluster, for a time window, created from the form in `web/src/components/gpu/ReservationFormModal.tsx`. The form collects:

| Field | Meaning |
| --- | --- |
| Title | Human-readable name |
| Cluster | Target cluster (validated for capacity at submit time) |
| GPU type | Derived from the cluster's nodes' `gpuType` (NVIDIA/AMD/Intel detected) |
| GPU count | Number of GPUs to reserve |
| Start date | First day of the reservation |
| Duration (hours) | Minimum 1 hour (`minDurationHours` in `pkg/api/handlers/k8s/gpu.go`) |
| Notes | Free text |

A ResourceQuota is always created alongside the reservation (`enforceQuota = true`), limiting `nvidia.com/gpu` to the reserved count in the reservation's namespace.

## What happens on create

1. **Editor role required**: viewers cannot create or update reservations (`auth.RequireEditorOrAdmin`, #16547).
2. **Capacity pre-check**: the requested count is checked against the cluster's free capacity before the write (`checkOverAllocationWithCapacity`), returning a conflict error when it would over-allocate.
3. **Synchronous provisioning**: a namespace is created on the target cluster labeled `kubestellar.io/gpu-reservation: true` and `app.kubernetes.io/managed-by: kubestellar-console`, plus a ResourceQuota (`gpu-reservation-<namespace>`) annotated with the reservation id and reserving user (`provisionOnCluster`). Provisioning runs during the request, so the response is an immediate success or failure.
4. **Status lifecycle**: `pending`, `active`, `completed`, `cancelled` (valid transitions enforced on update). Reservations start `pending` when created without cluster access.

## Utilization monitoring and alerts

A background worker (`pkg/api/gpuworker/worker.go`) polls GPU utilization for active reservations (default every 20 minutes, enabled by `GPU_METRICS_ENABLED=true`) and sends a notification when a reservation's average utilization crosses either threshold. The thresholds and their README defaults:

| Env var | Default | Meaning |
| --- | --- | --- |
| `GPU_METRICS_ENABLED` | `false` | Enables the utilization worker |
| `GPU_UTIL_OVER_THRESHOLD` | `90` | Alert when utilization exceeds this percentage |
| `GPU_UTIL_UNDER_THRESHOLD` | `20` | Alert when utilization falls below this percentage |

These are the same variables the README environment table documents; this page connects them to the feature they configure.

## Why some free GPUs are "unschedulable"

The Overview stat counts free GPUs on cordoned, `NotReady`, or `NoSchedule`/`NoExecute`-tainted nodes as unschedulable: they appear in Total but not Available (`unschedulableFreeGPUs` in `web/src/components/cards/gpuNodeSchedulable.ts`; tooltip string `unschedulableGpusTitle` in `web/src/locales/en/cards.json`).

## Demo mode

The page runs on demo data when the console is in demo mode, with one exception: when running in-cluster with a real OAuth token it uses live data (`effectiveDemoMode = demoMode && !gpuLiveMode` in `web/src/components/gpu/useGPUReservationsState.ts`).

## Where the code lives

| Piece | File |
| --- | --- |
| Page and tabs | `web/src/components/gpu/` |
| CRUD API, capacity checks, provisioning | `pkg/api/handlers/k8s/gpu.go` |
| Utilization worker and threshold alerts | `pkg/api/gpuworker/worker.go` |
| Dashboard cards | `web/src/config/dashboards/gpu.ts` |
| Tests | `pkg/api/handlers/k8s/gpu_test.go`, 14 suites under `web/src/components/gpu/__tests__/` |

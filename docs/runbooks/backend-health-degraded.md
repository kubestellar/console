# Runbook: `/health` reports `degraded` or `/watchdog/ready` returns `not_ready`

This runbook covers triage when the console backend reports a
non-`ok` status through any of its health surfaces:

- `GET /health` — `pkg/api/routes_health.go`. `status` is `"degraded"`
  when no managed cluster in the health cache is reachable, `"ok"`
  otherwise (or `"shutting_down"` mid-drain). The `store` field is
  `"ok"` when the SQLite store answered its readiness ping and
  `"unavailable"` when it did not (issue #26904); the status field
  itself never changes for a store failure — see the store row in the
  decision tree.
- `GET /healthz` - minimal liveness probe. Reflects process shutdown
  state, **not** cluster reachability and **not** store health: returns
  HTTP 503 with `"status": "shutting_down"` while draining (the
  contract k8s probes and load balancers key on,
  `pkg/api/routes_health.go`), 200 `"ok"` otherwise. A store failure
  must not crash-loop the pod, so the liveness path deliberately never
  pings the store.
- `GET /health/ready` — `pkg/api/routes_health.go`. The readiness arm
  (issue #26904): pings the SQLite store with a 2s budget and returns
  503 `"status": "store_unavailable"` when it cannot answer. The Helm
  chart's readinessProbe points here when `watchdog.enabled=false`.
- `GET /watchdog/health` / `GET /watchdog/ready` — `pkg/watcher/watcher.go`.
  The watchdog proxy in front of the backend. `ready` is `not_ready`
  (HTTP 503) whenever the watchdog's own poll of the backend `/health`
  endpoint last failed to connect — this reflects **backend process
  reachability**, not cluster reachability. A backend that is up but
  reporting `degraded` clusters still passes `/watchdog/ready`. A
  backend whose store is dead fails `/health/ready`, which the
  watchdog's proxy forwards — a store failure reaches this surface as
  a 503 on proxied `/health/ready` requests, not as `not_ready`.

These layers are independent and answer different questions.
Confusing them was the root cause of several past incidents — see
"Prior incidents" below.

## Quick decision tree

1. **`/watchdog/ready` returns 503 (`not_ready`)** → the backend
   process itself is unreachable from the watchdog (crashed, still
   starting, or OOM-killed). This is a liveness/restart problem, not a
   cluster-connectivity problem.
   - Check pod status:
     `kubectl -n kubestellar-console get pods -l app.kubernetes.io/name=kubestellar-console -o wide`.
     (The chart's selector labels are `app.kubernetes.io/name` +
     `app.kubernetes.io/instance`; a bare `app=kubestellar-console`
     matches no pod on either install path. The kustomize base also
     sets `app.kubernetes.io/component: server`, usable as a
     selector there.)
   - Check backend logs for panics or OOM:
     `kubectl -n kubestellar-console logs <pod> -c kubestellar-console --previous`.
     (The container is named `kubestellar-console` on both install
     paths, Helm `deploy/helm/kubestellar-console/templates/deployment.yaml`
     and kustomize `deploy/kustomize/base/deployment.yaml`, not
     `console`.)
   - Check `/watchdog/health` for `stage` (`backend_starting`, `ready`,
     etc.) and `fallbacks_served` to see how long the backend has been down.

2. **`/watchdog/ready` returns 200 but `GET /health` returns
   `"status": "degraded"`** → the backend process is healthy, but the
   `MultiClusterClient` health cache (`pkg/k8s/client_health.go`) has
   no cluster marked `Reachable: true`.
   - This does **not** mean the console itself is down. Do not treat
     `degraded` as equivalent to `not_ready` (see #5401).
   - Query per-cluster detail: `GET /api/mcp/clusters/health` - the
     route requires the session JWT/cookie outside dev mode
     (`clusterDiscoveryAuth` in `pkg/api/routes_integrations.go`) -
     or open a cluster's detail modal in the UI
     (`ClusterStatusDetails`, reachable from the cluster list) to see
     which cluster(s) are unreachable and why. `ErrorType` values:
     `auth`, `config`, `timeout`, `network`, `certificate`,
     `not_found` (kubeconfig context does not exist), `unknown`
     (`classifyError`, `pkg/k8s/client_health.go`). Do **not** use
     the "Provider Health" card for this: it shows AI API-key and
     cloud providers detected from cluster names, not per-cluster
     reachability or `ErrorType`.
   - Common causes: kubeconfig context stale/expired credentials,
     managed cluster API server unreachable, or a slow cluster that
     exceeded `perClusterHealthTimeout` (`GetAllClusterHealth`,
     `pkg/k8s/client_health.go`).
   - If every context is genuinely unreachable, confirm this is
     expected (e.g. a demo/local install with no clusters attached)
     before escalating — `degraded` is the correct state in that case.

3. **`GET /health` returns `"ok"` but users report a lockout screen
   ("Compiling backend…" - the current string is lowercase-b with an
   ellipsis character, `watchdogStageBackendCompiling` in
   `web/src/locales/en/common.json`; the capitalized dotted spelling
   survives only in the incident titles below)** → check the frontend is
   actually polling `/health`/`/healthz` and not stuck on a cached
   `starting` stage from before a restart (`pkg/api/middleware_setup.go`
   polls `/healthz` during dev-server startup). Confirm `stage` in
   `/watchdog/health` is `ready`, not `backend_starting`.

4. **Probes green (`/healthz` 200, `/health` `"ok"` until #26904's
   readiness arm landed) but every authenticated request returns 500,
   or `/health/ready` returns 503 `store_unavailable` / `/health`
   reports `"store": "unavailable"`** → the SQLite store is un-writable
   while the process keeps running: a full disk, a lost or re-mounted
   read-only PVC, or a corrupted database file (issue #26904).
   Every authenticated request re-validates the user through the store
   past a 30-second cache (`pkg/api/middleware/auth_user_validation.go`),
   and every audited action persists through `InsertAuditLog`
   (`pkg/api/audit/audit.go`), so a dead store locks users out within
   30s while liveness stays green by design (the pod must not
   crash-loop on a dependency it can survive).
   - Check the store directly: `GET /health/ready` (503
     `store_unavailable` confirms it; 200 `ready` means the store
     answers a trivial read and the 500s have another cause) and the
     `store` field on `GET /health`.
   - Check the metrics: `console_store_readiness_failures_total` rising
     (label `outcome="failed"`) is the store-failure signal;
     `console_store_sql_errors_total` with `error_type="io_error"` or
     `"corrupt"` names the disk-level class.
   - Check pod logs: `kubectl -n kubestellar-console logs <pod> -c
     kubestellar-console | grep -E "audit: failed to persist|SQLite"`.
   - Check the volume: `kubectl -n kubestellar-console describe pvc`,
     disk space on the node (`df -h`), and whether the database file
     or its directory is read-only (`ls -l` on the mount; SQLite
     reports "attempt to write a readonly database" as an
     `io_error`-class failure).
   - Restore path: free disk space or restore/re-mount the PVC
     read-write, then confirm `/health/ready` returns to 200 and
     `console_store_readiness_failures_total` stops rising. A
     corrupted database file needs the file restored from backup (the
     store runs WAL with `synchronous=NORMAL`; the `-wal` sidecar
     holds committed frames not yet checkpointed).

## What NOT to do

- Do not "fix" a `degraded` incident by making `/health` always return
  `ok` — that reintroduces #5221 (health reported `ok` while every
  cluster was unreachable) and hides real connectivity loss from
  users and from anything polling this endpoint.
- Do not treat `degraded` (cluster-level) and `not_ready`
  (process-level) as interchangeable when writing alerts or triage
  notes — see #5401 for the incident this caused.

## Prior incidents referenced by this runbook

- #5804 — permanent "Compiling Backend..." UI lockout when 0 clusters
  were reachable.
- #5221 — `/health` reported `ok` even when all clusters were
  unreachable.
- #5837 — console stuck on "Compiling backend" with `/health`
  returning `degraded` and 503 on OAuth startup.
- #5401 — a `degraded` backend was treated as "down," flipping users
  into demo mode unexpectedly.
- #8162 — backend API 503 failures were not reflected in dashboard
  health status.

If you resolve a new incident that surfaces through these endpoints,
add it to this list and update the decision tree above so the next
on-call doesn't have to rediscover the same distinction.

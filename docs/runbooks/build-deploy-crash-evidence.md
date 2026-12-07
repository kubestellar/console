# Build and Deploy KC — Crash Evidence Runbook

**Repository:** `kubestellar/console`
**Applies to:** `.github/workflows/build-deploy.yml` (job `deploy-vllm-d`)

---

## Current Status

**Fixed for the evidence class (2026-12-07, issues #25398/#25399):** the
`Deploy with Helm` step now dumps the crashing app pod's own evidence
immediately after each failed `deploy_helm` attempt, before any recovery
step uninstalls the release. The startup budget for this target was also
doubled (`--set startupProbe.failureThreshold=48`), matching the remedy
the chart's own `values.yaml` documents for this cluster's slow block
storage. See "Recovery" below for how to read the captured groups, and
"Prior incident" for the failure that exposed both gaps.

---

## What This Runbook Covers

The `deploy-vllm-d` job deploys the console image to the `kc` namespace
on the `vllm-d` OpenShift cluster. When the deployed pod fails to become
ready, `helm upgrade --install` (run with `--atomic --cleanup-on-fail`)
rolls back and uninstalls the release, and the job fails with:

```
Error: release kc failed, and has been uninstalled due to
rollback-on-failure being set: resource Deployment/kc/kc-kubestellar-console
not ready. status: InProgress, message: Available: 0/1
context deadline exceeded
```

That single error line is all the run shows. Whether the container is
OOM-killed, failing its startup probe, crash-looping on a missing secret,
or dying on a corrupt database, the message is identical. This runbook
covers getting the real cause out of the run (and out of the cluster)
before the evidence is deleted.

## Why the Evidence Vanishes

Three deletion paths race any after-the-fact triage:

1. **`--atomic --cleanup-on-fail`**: a failed attempt uninstalls the
   release, deleting the Deployment, ReplicaSets and pods.
2. **`recover_release()`**: between attempts (and in the standalone
   `Recover stuck Helm release` step), a failed release is rolled back,
   then uninstalled, then re-deployed — each transition replaces the pods.
3. **The job-level `Collect diagnostics on deploy failure` step**: it
   runs only after the whole retry loop has failed, i.e. after the final
   uninstall. In runs #47728257257 and #47736385298 it printed
   `No resources found in kc namespace` for every command.

`helm.sh/resource-policy: keep` on the chart's PVCs means the data and
backup PVCs survive the uninstall — the crash evidence on them does too
(see `entrypoint.sh`'s `crash.log` below).

## Detecting Crash Cause Today

The `Deploy with Helm` step's `dump_app_pod_diagnostics` function runs
immediately after each failed attempt (before `recover_release`), the
same placement rule the PVC-migration hook dump follows. It emits these
log groups:

| Group | What it answers |
|---|---|
| `App pod/container status (restartCounts, lastState exit codes)` | one line per container: `restarts=N`, `lastState=<exit code>`, `reason=<OOMKilled/Error/...>` |
| `App pod describe (events, probes, OOM/exit reasons)` | the kubelet's own story: probe failures, kill reasons, back-off events |
| `App container logs (current + previous instance)` | the app's stdout/stderr from both the current and the previous (crashed) container instance |
| `entrypoint crash.log from the data PVC` | `entrypoint.sh`'s post-mortem line: which child (`BACKEND EXITED` / `WATCHDOG EXITED`) and its exit code, read via a one-off pod mounting the data PVC |
| `Deployment describe` | probe configuration and strategy the pod ran under |

The job-level `Collect diagnostics on deploy failure` step repeats the
PVC `crash.log` read (the PVCs survive the uninstall) and lists the
surviving PVCs.

Read them in this order: `lastState` exit code first (137 = SIGKILL,
usually OOM or liveness; 1 = app error; 143 = SIGTERM), then
`crash.log` (names the child that died), then the previous-instance
logs (the app's own error).

### The startup-probe budget

`deploy/helm/kubestellar-console/values.yaml` documents that this target
(IBM VPC Block on `vllm-d`) can exceed the chart's default
`startupProbe` budget (24 × 5s = 120s) while the watchdog initializes on
slow block storage, sending otherwise-healthy pods into CrashLoopBackOff.
The workflow deploys with `--set startupProbe.failureThreshold=48`
(48 × 5s = 240s). If pods are killed at a fixed ~4 minutes after start
on every restart with no app error in the logs, the budget is still too
small — raise the override, do not chase an image regression (see
"Prior incident").

## Prior Incident

2026-12-07, runs
[#47728257257](https://github.com/kubestellar/console/actions/runs/47728257257)
and
[#47736385298](https://github.com/kubestellar/console/actions/runs/47736385298)
(issues #25398/#25399, source PRs #25393/#25402):

- `deploy-vllm-d` failed with `Deployment ... not ready. Available: 0/1`
  on two consecutive `main` pushes; namespace events showed
  `Back-off restarting failed container kubestellar-console` on pods
  from BOTH the newly-built image and the previously-green image
  (`5cf31237`, deployed successfully at 00:41 the same night).
- The `db-backup` CronJob pod was already crash-looping at 00:06, before
  either source PR merged, and both PRs touched only `scripts/`,
  `docs/` and `changelog.d/` — no container, chart or workflow content.
  A revert therefore could not have fixed it; the cause was
  cluster/state-side, not a merged regression.
- Every diagnostic attempt came back `No resources found in kc
  namespace`: the post-loop diagnostics step ran after the atomic
  uninstall had deleted the pods, and the only in-loop dump covered the
  PVC-migration hook, not the app pod.
- The `main-broken` incident issues (#25398/#25399) opened with no
  evidence beyond the single Helm error line, and the run's own
  `crash.log` mechanism (built for exactly this) was never read.

The fix (PR referenced in the issue) added `dump_app_pod_diagnostics`,
the PVC `crash.log` reads, and the startupProbe override.

## What NOT to Do

- **Do not revert the source PR on the image-crash evidence alone.**
  Both incident runs crashed identically on the previously-green image;
  confirm the new image is actually implicated (a crash on the old image
  during rollback is not that confirmation) before reverting a merge.
- **Do not read the job-level `Collect diagnostics on deploy failure`
  step as "no evidence exists".** It runs post-uninstall; the in-loop
  groups and the PVC `crash.log` are the evidence paths.

## Detecting Drift Today

`scripts/__tests__/build-deploy-crash-evidence-drift.test.sh` pins:

1. the workflow keeps `dump_app_pod_diagnostics` and calls it in the
   retry loop (INVERSION: removing the call re-opens the blind spot),
2. the dump runs before `recover_release` in the retry loop,
3. the `--previous` container log capture and the PVC `crash.log` read
   stay present in both the in-loop dump and the post-failure step,
4. the startupProbe override stays in the `deploy_helm` set list,
5. this runbook and its `docs/runbooks/README.md` + `docs/README.md`
   index rows stay present.

## See Also

- [`backend-health-degraded.md`](backend-health-degraded.md) — triage
  once the pod is up but health surfaces disagree.
- [`deploy-checksum-no-alert.md`](deploy-checksum-no-alert.md) — the
  `deploy.sh` checksum drift class.
- [`docs/INCIDENT-RESPONSE.md`](../INCIDENT-RESPONSE.md) — the main
  branch recovery SLA this runbook operates under.

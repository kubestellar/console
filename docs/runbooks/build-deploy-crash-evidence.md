# Build and Deploy KC — Crash Evidence Runbook

**Repository:** `kubestellar/console`
**Applies to:** `.github/workflows/build-deploy.yml` (job `deploy-vllm-d`)

---

## Current Status

**Fixed for the evidence class (2026-12-07, issues #25398/#25399 and
#25412):** the `Deploy with Helm` step applies the chart with
`--wait=false` (no `--atomic`), decides readiness itself by polling
`kubectl rollout status`, and dumps the crashing app pod's own evidence
from *inside* that poll loop — while the pods still exist. The retry
loop uninstalls the failed release only *after* the evidence dump. The
startup budget for this target was also doubled
(`--set startupProbe.failureThreshold=48`), matching the remedy the
chart's own `values.yaml` documents for this cluster's slow block
storage. See "Recovery" below for how to read the captured groups, and
"Prior incident" for the failures that exposed these gaps.

**Root cause of the 2026-12-07 crash loop named (issue #25411):** the
first post-fix run's capture showed the data PVC at 100% - full of
accumulated `console.db.corrupt.*` quarantine copies that nothing
pruned - with the app dying on `disk quota exceeded` writing the
kc-watcher runtime file. The quarantine path now retains only the
newest `database.quarantineRetentionCount` (3) copies; see "Third
incident" below. A volume that is already full still needs manual
freeing (or a PVC grow) before the deploy can succeed.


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

Historically three deletion paths raced any after-the-fact triage:

1. **`--atomic --cleanup-on-fail`**: a failed attempt uninstalls the
   release, deleting the Deployment, ReplicaSets and pods — and the
   uninstall completes *inside* the failing `helm` command, before it
   returns. Any dump that runs after `helm` exits sees only
   `No resources found` (#25398/#25399; and again in
   #25412 runs #47748556597/#47750325424, where the post-return dump
   added by the first fix still captured nothing for exactly this
   reason).
2. **`recover_release()`** between attempts: a failed release is rolled
   back, then uninstalled, then re-deployed — each transition replaces
   the pods.
3. **The job-level `Collect diagnostics on deploy failure` step**: it
   runs only after the whole retry loop has failed, i.e. after the final
   uninstall. In runs #47728257257 and #47736385298 it printed
   `No resources found in kc namespace` for every command.

`deploy_helm` therefore no longer uses `--atomic` at all: it applies the
chart with `--wait=false`, polls `kubectl rollout status` itself, and
dumps evidence inside that loop (see "Detecting Crash Cause Today").

`helm.sh/resource-policy: keep` on the chart's PVCs means the data and
backup PVCs survive the uninstall — the crash evidence on them does too
(see `entrypoint.sh`'s `crash.log` below).

## Detecting Crash Cause Today

The `Deploy with Helm` step's `deploy_helm` function applies the chart
with `--wait=false`, then polls `kubectl rollout status` in a loop. Each
not-ready cycle emits a **live** pod status group, and the moment a
container shows `restarts >= 2` (a crash loop forming), the full
`dump_app_pod_diagnostics` runs — *before* any uninstall can delete the
pods. It emits these log groups:

| Group | What it answers |
|---|---|
| `Live pod status (rollout in progress, t=Ns)` | one line per container every 15s poll cycle while the rollout is stuck: `restarts=N`, `state=...`, `lastState=<exit code>`, `reason=<OOMKilled/Error/...>` |
| `App pod/container status (restartCounts, lastState exit codes)` | the same one-line summary at dump time |
| `App pod describe (events, probes, OOM/exit reasons)` | the kubelet's own story: probe failures, kill reasons, back-off events |
| `App container logs (current + previous instance)` | the app's stdout/stderr from both the current and the previous (crashed) container instance |
| `entrypoint crash.log from the data PVC` | `entrypoint.sh`'s post-mortem line: which child (`BACKEND EXITED` / `WATCHDOG EXITED`) and its exit code, plus the data dir listing, size and volume capacity (`ls`/`du`/`df`) — the full-PVC signature is a crash.log that goes silent mid-crash-loop, because `log_crash`'s append fails with no space left — read via a one-off pod mounting the data PVC |
| `Deployment describe` | probe configuration and strategy the pod ran under |

The retry loop uninstalls the failed release only *after* the dump. The
job-level `Collect diagnostics on deploy failure` step repeats the PVC
`crash.log` read (the PVCs survive the uninstall) and lists the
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

### Second incident (2026-12-07, issue #25412)

Runs
[#47748556597](https://github.com/kubestellar/console/actions/runs/47748556597)
and
[#47750325424](https://github.com/kubestellar/console/actions/runs/47750325424)
failed with the same Helm error, and the post-#25408 in-loop dump —
placed immediately after the failed `deploy_helm` call — still printed
`No resources found in kc namespace` on both attempts. The reason is
structural, not a placement bug: `--atomic --cleanup-on-fail` completes
the uninstall *inside* the failing `helm` command (helm's own error says
"has been uninstalled due to rollback-on-failure"), so nothing that runs
after `helm` returns can ever see the pods.

The one evidence path that worked was the PVC `crash.log` read: it
showed `WATCHDOG EXITED code=1` at 02:51:21Z — and then silence,
despite namespace events showing continued `BackOff restarting failed
container` for hours after. A crash.log that stops receiving entries
while the container keeps dying means `log_crash`'s append is failing
silently: the data PVC is full. That is why the reader now also dumps
the data dir listing, size and volume capacity (`ls`/`du`/`df`).

The second fix (PR referenced in #25412) removed `--atomic` entirely:
`deploy_helm` applies with `--wait=false`, decides readiness itself via
`kubectl rollout status`, dumps live pod status each not-ready cycle,
runs the full diagnostics dump at `restarts >= 2` or on deadline, and
only then uninstalls the failed release before any retry.

### Third incident (2026-12-07, issue #25411): the data PVC filled with DB quarantines

The first post-#25415 run
([#47767487307](https://github.com/kubestellar/console/actions/runs/47767487307))
failed with the same Helm error - but this time the new evidence capture
named the cause in one read. The app container logs showed:

```
{"level":"ERROR","msg":"failed to prepare watcher runtime","error":"write data/kc-watcher-runtime-1307186272: disk quota exceeded"}
```

and the capacity group showed the 1Gi data PVC at **100% (0 bytes
available)**, with the filler being **19 accumulated
`console.db.corrupt.<timestamp>` quarantine copies (1005 MiB, written
between 2026-08-14 and 2026-12-01)** next to a live 15MB `console.db`.
The `db-restore` init container's `quarantine_corrupt_db()` moves a
corrupt DB to a full-copy quarantine on every corruption event, and
nothing ever pruned them. The crash loop itself was the *symptom*: the
watcher, the SQLite WAL, and `entrypoint.sh`'s `log_crash` append all
fail once the volume is full - which is also why the previous incident's
`crash.log` went silent at 02:51:21Z.

The remedy landed in two halves. The chart half (#25425, merged)
adds quarantine retention to the db-restore init container: it prunes
the oldest `console.db.corrupt.*` copies down to
`database.quarantineRetentionCount` (default 3, both the helm chart and
the kustomize base) on **every pod start, before the restore path can
take its early exit**. That ordering matters because the incident
volume held a *healthy* 15MB DB next to the 19 quarantines: the init
container's "skipping restore" exit ran long before any quarantine
would be written, so an only-on-quarantine prune could never recover
it. The init container runs before the app container on every start,
so the unconditional prune both recovers a volume that already filled
and bounds future growth. The Go settings manager bounds its own
`settings.json.corrupt.*` quarantines to 3 the same way (that loader
writes them on its own volume with no chart-side prune path) - the
half this incident's tracker issue #25411 kept open.
A quarantined copy is corruption evidence, not a backup - the db-backup
CronJob's healthy copies live on the separate `-backups` PVC - so the
newest few are enough for diagnosis.

**If the PVC is already full and the prune cannot run** (the init
container itself fails to start, or the retained files are not
quarantines but something else filling the volume), free space
directly: delete the oldest `console.db.corrupt.*` copies from a
one-off pod mounting the data PVC (the same reader-pod pattern the
workflow's crash-log read uses), or grow the PVC. Watch for the
`db-backup` CronJob looping at the same time (its `sqlite3 .backup`
also fails on a full volume), which together with a silent
`crash.log` is the full-PVC signature.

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

1. the workflow keeps `dump_app_pod_diagnostics` and `deploy_helm`
   calls it while the pods still exist (INVERSION: removing the call
   re-opens the blind spot),
2. `deploy_helm` applies with `--wait=false` and *not*
   `--atomic`/`--cleanup-on-fail`, and the retry loop's `helm uninstall`
   runs only after the evidence dump,
3. the `--previous` container log capture and the PVC `crash.log` read
   (including the `ls`/`du`/`df` capacity evidence) stay present in both
   the in-loop dump and the post-failure step,
4. the startupProbe override stays in the `deploy_helm` set list,
5. `deploy_helm` polls `kubectl rollout status` and emits the live pod
   status group each not-ready cycle,
6. this runbook and its `docs/runbooks/README.md` + `docs/README.md`
   index rows stay present.

`scripts/__tests__/db-quarantine-prune.test.sh` pins the chart-side
retention remedy that landed in #25425 (the prune runs before the
healthy-database early exit and keeps the newest
`database.quarantineRetentionCount` quarantines). The settings-side
retention this incident's tracker kept open is pinned by
`pkg/settings/manager_quarantine_test.go`: the loader prunes
`settings.json.corrupt.*` beyond 3, keeps the just-written backup even
when it sorts among the oldest, and `Load` prunes on every corrupt-file
reset.

## See Also

- [`backend-health-degraded.md`](backend-health-degraded.md) — triage
  once the pod is up but health surfaces disagree.
- [`deploy-checksum-no-alert.md`](deploy-checksum-no-alert.md) — the
  `deploy.sh` checksum drift class.
- [`docs/INCIDENT-RESPONSE.md`](../INCIDENT-RESPONSE.md) — the main
  branch recovery SLA this runbook operates under.

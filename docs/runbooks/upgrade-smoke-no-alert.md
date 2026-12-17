# In-Place Upgrade Smoke — No Failure Alert Runbook

**Repository:** `kubestellar/console`
**Applies to:** `.github/workflows/upgrade-smoke.yml`

---

## Current Status

**Alerting is wired up.** `"In-Place Upgrade Smoke"` — together with the 12 other
scheduled workflows in the same gap class — is listed in the `workflows:` trigger list
of `.github/workflows/workflow-failure-issue.yml`. A failed scheduled (or
`workflow_dispatch`) run now opens a `workflow-failure` labelled issue titled
`Workflow failure: In-Place Upgrade Smoke`, or comments on the existing open one if a
failure is already being tracked. See tracking issue
[#23144](https://github.com/kubestellar/console/issues/23144).

## Why This Matters

`upgrade-smoke.yml` ("In-Place Upgrade Smoke") is described in its own header comment
as "the gold-standard canary for the self-upgrade mechanism," warning that "If this
workflow fails on main, every deployed console instance's upgrade path is potentially
broken." It runs on a 6-hour cron (`17 */6 * * *`) and exercises the full self-upgrade
path: build baseline/head images, install via Helm into a Kind cluster, trigger
`/api/self-upgrade/trigger`, and verify the upgraded pod becomes healthy.

`upgrade-smoke.yml` has no internal issue-creation step of its own (unlike
`nightly-dashboard-health.yml`); it relies entirely on the generic
`workflow-failure-issue.yml` catch-all. A break in the self-upgrade endpoint or a pod
that never becomes healthy after the upgrade trigger is therefore only detected if
that catch-all lists this workflow by name.

## Detecting a Failure

A failed scheduled run opens (or comments on) an issue:

```bash
gh issue list --repo kubestellar/console --label workflow-failure --state open
```

To inspect the underlying runs directly:

```bash
gh run list --repo kubestellar/console --workflow=upgrade-smoke.yml --limit 10
```

A `conclusion: failure` entry with `event: schedule` should have a corresponding
`workflow-failure` issue. If it does not, the catch-all itself is broken — check the
"Open Issue on Workflow Failure" workflow's own runs.

## How The Alert Is Wired

`.github/workflows/workflow-failure-issue.yml` is a `workflow_run`-triggered catch-all.
It matches on the exact `name:` field value of each monitored workflow — for this
canary, `In-Place Upgrade Smoke` from `upgrade-smoke.yml`. It reuses one
dedup-by-title-and-label code path for every monitored workflow, so no per-workflow
issue-creation step is needed.

**If you rename a workflow, update its entry in that list** — the trigger matches by
name, so a rename silently drops alerting.

The same list also covers the 12 other scheduled workflows originally reported in the
same gap class: `nightly-ux-journeys.yml`, the four `perf-*.yml` regression gates,
`route-smoke.yml`, `console-live-macos-canary.yml`, `mission-control-kind-e2e.yml`,
`accm-history-update.yml`, `cleanup-screenshots.yml`, `stuck-detection.yml`, and
`ui-ux-standard.yml`.

## Known transient-infra failure classes (triage before P1 reproduction)

Two failure signatures at the environment-setup steps are registry transience,
not self-upgrade defects. Check for them before starting the P1 reproduction.

**Kind node-image pull auth blip** — the run dies at `Create Kind cluster` with:

```
✗ Ensuring node image (kindest/node:v1.37.0) 🖼️
ERROR: failed to create cluster: failed to pull image "kindest/node:v1.37.0@sha256:...":
Command Output: Error response from daemon: authentication required - incorrect username or password
```

Nothing ran on the cluster: no Helm install, no upgrade trigger, no pod. Compare
the last green run on the same ref — if it pulled the same digest fine, the
image and digest pin are healthy and the failure is the transient Docker Hub
auth class (first observed on run
[49894389204](https://github.com/kubestellar/console/actions/runs/49894389204),
whose same branch had pulled the digest 36 minutes earlier in run
[49886887201](https://github.com/kubestellar/console/actions/runs/49886887201)).
Re-run the failed job, or wait for the next scheduled run. The retry spec that
stops this class from paging is
[#25993](https://github.com/kubestellar/console/issues/25993).

**Image-build 429 rate limit** — the run dies at `Build HEAD image and tag as
baseline + target` with `429 Too Many Requests` from `public.ecr.aws`. The step
already retries internally (90s/180s backoff, final attempt repointed at
docker.io mirrors), so a red here means all three attempts were throttled;
re-run the job. If the final docker.io attempt also fails with 429, the runner
IP is rate-limited beyond the workflow's control — wait for the next scheduled
run.

Both classes share one tell: the failure is at image acquisition, before any
step touches the console, the Helm chart, or the self-upgrade endpoint.

## Escalation

If a scheduled `upgrade-smoke.yml` run fails, treat the resulting
`workflow-failure` issue as a P1: it indicates the self-upgrade path for all deployed console
instances may be broken. Reproduce locally per the workflow's own steps (build image,
`kind create cluster`, Helm install baseline, trigger upgrade, poll for healthy pod)
before assuming a flaky CI environment — unless the failure matches one of the
known transient-infra classes above, which triage out with the run-link
comparison and need no reproduction.

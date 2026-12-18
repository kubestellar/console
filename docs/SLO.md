# Service Level Objectives — kubestellar/console

This document defines Service Level Indicators (SLIs) and proposed Service Level
Objectives (SLOs) for the console's own operational endpoints and scheduled
canaries. **No monitoring backend is confirmed for this deployment.** The
numeric targets below are recommendations for an operator to adopt (e.g. via
their own Prometheus/Alertmanager scraping `/metrics`) — this document does not
wire up an exporter or external data flow, and no target here should be read as
already enforced.

See [`docs/runbooks/README.md`](runbooks/README.md) for the full index of
triage runbooks referenced throughout this document.

## Service Description

`kubestellar/console` is a Fiber-based Go API server (`pkg/api`) plus a React
frontend, deployed standalone or in-cluster. It exposes `/healthz` (liveness),
`/health` (readiness + UI config), `/api/version` (build metadata), and
`/metrics` (Prometheus-format HTTP request counters/latency, see
`pkg/api/metrics/metrics.go`).

## SLIs and SLOs

### SLO 1 — API Liveness

**SLI:** Proportion of `/healthz` probe requests that return HTTP 200.

**Measurement:** `/healthz` (`pkg/api/routes_health.go`) returns 200 with
`{"status":"ok"}` unless the process is in `shuttingDown` state, in which case
it returns 503 by design so load balancers and k8s liveness/readiness probes
stop routing new traffic to a draining pod.

**Objective (proposed):**

| Window | Target |
|--------|--------|
| 30-day rolling | ≥ 99.5% of liveness probes return 200 |

**Exclusions:** Intentional 503s during graceful shutdown are excluded — they
are correct behavior, not an outage.

---

### SLO 2 — Cluster Connectivity Health

**SLI:** Proportion of time `/health` reports `"status":"ok"` rather than
`"status":"degraded"`.

**Measurement:** `/health` sets `status: "degraded"` when no configured
cluster in `k8sClient.GetCachedHealth()` has `Reachable: true` (see
`pkg/api/routes_health.go`). This reflects the console's ability to reach at
least one managed cluster, not the console process's own liveness.

**Objective (proposed):** ≥ 99% "ok" over a 30-day rolling window, excluding
windows where the operator has zero clusters configured (not applicable).

**Exclusions:** Failures attributable to a target cluster's own API server
being down are a cluster-side issue, not a console defect, but should still
count toward this SLI since it measures user-visible dashboard usability.

---

### SLO 3 — Self-Upgrade Canary Success

**SLI:** Proportion of scheduled `upgrade-smoke.yml` ("In-Place Upgrade
Smoke") runs that pass, exercising the full self-upgrade path (build, Helm
install, `/api/self-upgrade/trigger`, poll for healthy pod).

**Measurement:** `gh run list --repo kubestellar/console
--workflow=upgrade-smoke.yml`. This canary is described in its own workflow
header as "the gold-standard canary for the self-upgrade mechanism" — a
failure indicates every deployed console instance's upgrade path may be
broken.

**Objective (proposed):** 100% of scheduled runs pass; any scheduled failure
is a P1 per the escalation guidance in
[`runbooks/upgrade-smoke-no-alert.md`](runbooks/upgrade-smoke-no-alert.md).

**Alerting:** a scheduled failure of `upgrade-smoke.yml` now opens/updates a
`workflow-failure` labelled issue automatically via the catch-all in
`.github/workflows/workflow-failure-issue.yml` — see
[`runbooks/upgrade-smoke-no-alert.md`](runbooks/upgrade-smoke-no-alert.md) for
detail. Tracking issue #23144 (the original gap) is closed.

---

### SLO 4 — Auth Login Contract

**SLI:** Proportion of scheduled `auth-login-smoke.yml` runs that pass,
verifying the `#6590`/`#10398` auth cookie and kc-agent token contracts.

**Measurement:** `gh run list --repo kubestellar/console
--workflow=auth-login-smoke.yml`. A failure means either the JWT cookie
contract or kc-agent token propagation is broken — both are on the critical
path for every authenticated user.

**Objective (proposed):** 100% of scheduled runs pass.

---

### SLO 5 — Main Branch CI Recovery

**SLI:** Time from main-branch CI failure detection to a green main branch.

**Measurement and objective:** already defined in
[`INCIDENT-RESPONSE.md`](INCIDENT-RESPONSE.md) (4-hour recovery target). Not
duplicated here — see that document for the full playbook, and
[`runbooks/incident-response-automation-missing.md`](runbooks/incident-response-automation-missing.md)
for the current state of its automated detection.

---

### SLO 6 — Console App Attribution Roundtrip

**SLI:** Proportion of scheduled `console-app-roundtrip.yml` runs that pass,
verifying that issues created through the `kubestellar-console-bot` App are
attributed to it (`.user.login` equals `kubestellar-console-bot[bot]`) — the
signal the rewards classifier (`isConsoleAppSubmitted` in
`pkg/api/handlers/rewards/handler.go`) depends on to distinguish
console-submitted issues from github.com ones at points tier.

**Measurement:** `gh run list --repo kubestellar/console
--workflow=console-app-roundtrip.yml`. A failure means the App identity the
console's issue-creation path presents is not the one the rewards classifier
expects — every console-submitted issue created during the failing window is
misattributed for tier purposes once `CONSOLE_APP_ATTRIBUTION_CUTOFF` is set
(it is unset as of 2026-12-18, so points are currently unaffected; the
attribution enforcement gate is a Phase 2 rollout).

**Objective (proposed):** 100% of scheduled runs pass; two consecutive green
runs are required before the failure tracker can close (the
[`runbooks/bot-roundtrip-failures.md`](runbooks/bot-roundtrip-failures.md)
close contract).

**Current state (2026-12-18, this row is the honest record):** the canary is
in a known, owner-parked outage — every scheduled run has failed since
2026-10-15 (65 consecutive failures; last success 2026-10-14T06:22:39Z, run
[38521844641](https://github.com/kubestellar/console/actions/runs/38521844641)).
The cause is the `KUBESTELLAR_CONSOLE_APP_*` repo secrets pointing at a
different App, a maintainer decision recorded on tracker
[#24337](https://github.com/kubestellar/console/issues/24337) as
operator-side and do-not-retry. This row does not reopen that park; it makes
the SLO surface state the canary's existence, its objective, and the fact
that it is red, instead of listing only the two healthy canaries (SLO 3 and
SLO 4) as if they were the whole canary class.

## Alerting Guidance

None of the SLOs above are currently wired to an alerting backend; `/metrics`
is scraped only by an operator's own Prometheus if they choose to do so. An
operator adopting these targets should alert on:

- `/healthz` returning non-200 for more than 1 consecutive scrape interval.
- `/health` `status` field being `"degraded"` for more than 5 minutes.
- A `schedule`-triggered failure of `upgrade-smoke.yml` (opens a
  `workflow-failure` issue via the catch-all above) or `auth-login-smoke.yml`
  (opens its own dedicated failure issue — see the workflow's "Create issue
  on failure" step). Both already have automated issue-creation; neither
  depends on manual `gh run list` polling.
- A `schedule`-triggered failure of `console-app-roundtrip.yml` (SLO 6) opens
  its own tracking issue and appends one dated `Still failing` comment per
  calendar day to the already-open one (the #25253 append behavior), so a
  quiet tracker means no failure that day. The current tracker
  ([#24337](https://github.com/kubestellar/console/issues/24337)) is
  hold-labeled and owner-parked on the secrets fix; a quiet day on it is
  recovery, and a missing `Still failing` comment on a day whose run failed
  is the #25253 silent-streak class the runbook's run-history cross-check
  exists to catch.

**Known alert-coverage gap (deliberate, 2026-12-04):** every
`pull_request_target` workflow failing `startup_failure` with zero jobs is
invisible to every alert in this repository. The `workflow-failure-issue.yml`
catch-all gates on `conclusion == 'failure'` and watches none of the
`pull_request_target` names; the `Main Branch Broken` workflow watches
`pull_request`-triggered gates, which stay green in this class. An arm
extension cannot fix this: kubestellar/console-kb#3980 proved live that
GitHub never dispatches `workflow_run` for a `startup_failure` source (the
landed console-kb arm saw 98 of 98 source completions on 2026-12-04 and
fired zero alerts), so a watch-list addition alone is dead on arrival. The
viable detector is a scheduled Actions-API patrol, specified in
kubestellar/console-kb#3980 and kubestellar/homebrew-tap#817 — and landed
in this repository on 2026-12-08 as
`.github/workflows/startup-failure-patrol.yml` (issue #25210): daily
08:13 UTC, 26-hour lookback, one deduplicated burst-tracking issue, a
clean-window all-clear comment, and a structured outcome record on every
exit path. The gap is closed for this class; the manual check in
[`runbooks/pr-target-startup-failure.md`](runbooks/pr-target-startup-failure.md)
remains the between-runs audit. The incident itself is closed: the
2026-12-02 23:27 UTC .. 2026-12-09 ~15:30 UTC burst (4435 failed runs in
this repository, 100% of `pull_request_target`) ended by owner action -
an org-wide Actions policy fix applied 2026-12-09 ~15:38 UTC, the same
fix that ended it in every sibling repository - not by the parked
investigation on #25210 landing a change. The bounded window, final
counts, and the expected first-clean-window patrol slot are recorded in
the runbook's Current Status - and the slot resolved as predicted
(recorded 2026-12-10): the 2026-12-10 08:13 UTC patrol run
([48504943860](https://github.com/kubestellar/console/actions/runs/48504943860))
reported `run_count: 219`, all pre-fix (zero in-class runs after the
2026-12-09 15:27:52 UTC boundary), and filed burst tracker
[#25661](https://github.com/kubestellar/console/issues/25661) - the
expected lookback artifact, not a recurrence; the owner then shut that
tracker the same day on a detector-replay ruling, ahead of any clean
window (the runbook's Current Status subsection is the record), so the
2026-12-11 slot passes green and silent with no open tracker to
comment on. No SLO row is proposed for this class: the patrol's
`PATROL_SUMMARY` record (status/run_count per run, plus the
stuck-queued legs stuck_status/stuck_run_count since issue
[#25736](https://github.com/kubestellar/console/issues/25736), the
event-caller legs event_caller_status/event_caller_run_count since
issue
[#26039](https://github.com/kubestellar/console/issues/26039), and
each arm's own action leg — `action` for the burst arm,
`stuck_action` since issue
[#25766](https://github.com/kubestellar/console/issues/25766),
`event_caller_action` since issue
[#26039](https://github.com/kubestellar/console/issues/26039)) is the
measurement. The status/action pairs are validated, not just the
words: an incoherent binding (a stuck window with a did-nothing
action, a filing on a clean window, a count without its status word)
exits 1 before emission, so a green record's pairs are trustworthy.

This guidance is informational only — it does not add an exporter, dashboard,
or external data flow to this repository.

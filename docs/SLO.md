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

**SLI:** Proportion of scheduled `console-app-roundtrip.yml` ("Console App
Roundtrip") runs that pass, verifying that an issue created through the
console's `kubestellar-console-bot` App is attributed to it by GitHub
(`issue.user.login` = `kubestellar-console-bot[bot]`), the signal the rewards
classifier's console-app tier depends on (`isConsoleAppSubmitted` in
`pkg/api/handlers/rewards/handler.go`).

**Measurement:** `gh run list --repo kubestellar/console
--workflow=console-app-roundtrip.yml`. Like SLO 3's canary, a failure is a
contract violation on a real user-visible path — here, console-submitted
issues may be misattributed, breaking the rewards tier the classifier
assigns them (300/100 vs 50 points after `CONSOLE_APP_ATTRIBUTION_CUTOFF`
is set; before it, points are label-derived and unaffected).

**Objective (proposed):** 100% of scheduled runs pass.

**Current state (known-red, recorded 2026-12-25; streak count moved 2026-12-28
and 2026-12-29, corrected and moved again 2026-12-29, moved 2026-12-30, moved
again 2027-01-01):** this
SLO has been at 0%
since 2026-10-15, 79 consecutive daily failures through 2027-01-01 (runs
53099142702 on Jan-1 and 52914133093 on Dec-31 extend the 77-through-Dec-30
record; 52692848340 on Dec-30, 52462576232 on Dec-29, 52238375898 on Dec-28 and
52067222786 on Dec-27 extend the 72-through-Dec-25 record), last
success 2026-10-14T06:22:39Z (run 38521844641). The cause is known,
owner-parked, and **must not be retried from CI**: the
`KUBESTELLAR_CONSOLE_APP_*` repo secrets point at the `hivecommons-hive`
App instead of `kubestellar-console-bot` (run 50238181939 log: `got:
'hivecommons-hive[bot]'`). The owner decisions on the open hold-labeled
tracker [#24337](https://github.com/kubestellar/console/issues/24337)
(2026-10-20, re-confirmed 2026-10-24 and 2026-12-11) rule it
operator-side: do NOT retry, do NOT change `EXPECTED_USER_LOGIN` /
`EXPECTED_SLUG`. Today the classifier impact is nil because
`CONSOLE_APP_ATTRIBUTION_CUTOFF` is unset (Phase 1 rollout —
`requiresAppAttribution` returns false, every label keeps its full
points); the moment that env is set, this row becomes the canary for the
points split. Full triage, including the per-day tracking-issue append
behavior and the two-consecutive-greens close contract, lives in
[`runbooks/bot-roundtrip-failures.md`](runbooks/bot-roundtrip-failures.md).

### SLO 7 — Console Live Promote Success

**SLI:** Proportion of scheduled `console-live-promote.yml` ("Console Live
Promote") runs that complete green, i.e. the daily promote of the `main`
candidate to the public `console-live` environment succeeds end-to-end
(pre-flight, deploy, smoke, session smoke) so production actually advances.

**Measurement:** `gh run list --repo kubestellar/console
--workflow=console-live-promote.yml`. A failure means the release channel
for the flagship live deployment is dark: production keeps serving the
previous image (atomic rollback, no outage), so nothing user-visible breaks
while every daily candidate is discarded. That silence is the reason this
row exists — SLOs 3, 4 and 6 catch contract breaks on user-visible paths,
but nothing else measures whether the public site is advancing at all.

**Objective (proposed):** 100% of scheduled runs pass, with a failure
streak of 3 or more consecutive days escalated to the owner as a
release-channel outage.

**Current state (known-red, recorded 2026-12-26; streak count and blocker
set moved 2026-12-28, streak count moved 2026-12-29 and again 2026-12-29
for the Dec-29 run, sweep-artifact correction and the Dec-30 run added
2026-12-30, streak count moved 2027-01-01):** the promote
has failed 15 consecutive scheduled runs (Dec 18–Jan-1: runs 53138199314,
52964316084, 50294768415,
50486883293, 50624650811, 50800329902, 51057017190, 51331873928,
51584668792, 51784733450, 51947265067, 52108216873, 52294784433,
52520197129, 52749702978). The
first eight failed at the
`Pre-flight deployer RBAC escalation check` step (the Dec-19 run
reached the deploy step and was refused there, same cause): the
`console-live-deployer` ServiceAccount holds the patch verb on the chart's
ClusterRole but not every rule the chart grants, so the RBAC escalation
guard refuses the upgrade and the run stops before the deploy. The cause is
known and owner-only: grant the deployer SA every chart-ClusterRole
permission on the live cluster (#26085 Option A, approved 2026-12-18); the
tracker for the grant is
[#26342](https://github.com/kubestellar/console/issues/26342), which also
carries the exact `kubectl` commands and took over the carrier role after
#26336 closed #21087 on its own repo-side deliverable (label preservation
on recurrence updates). **The grant itself is committed as one applyable
file** (2026-12-30, the #26342 ci-maintainer direction):
`deploy/live/console-live-deployer-grant.yaml` carries the rendered
ClusterRole (the same render the pre-flight sweeps) plus its binding, so
the owner's whole step is `kubectl apply -f
deploy/live/console-live-deployer-grant.yaml` and the SSAR verify; the
pre-flight sweep is the drift detector that fails a run if the chart
gains a rule the file lacks. **The Dec-26 run (51947265067) failed at a
different, repo-side step**: the digest-pinning fix #26490 set
`image.tag` to the candidate digest while the chart's template joined it
with a colon, rendering `repository:sha256:<hash>` — an invalid image
reference the kubelet rejects — so the canary pod sat in
`InvalidImageName` and the run died at `Deploy candidate to private
canary` (#26543; the chart now renders `repository@sha256:<hash>`,
the drift-suite chart arms in `pre-merge-gate.yml` gate the rendering,
and the `helm-test.yml` digest-pinned render check the issue also
specifies gates the form on every chart-touching PR). **The Dec-27 run
(52108216873) closed that repo-side blocker end-to-end**: it resolved the
candidate digest (`sha256:7d1e2225...`), rendered `repository@sha256:`
and rolled the canary deployment out successfully at 12:26:28 UTC (the
exact step that died in `InvalidImageName` the day before), then failed
at the `Pre-flight deployer RBAC escalation check` with the identical
owner-only cause (the same 130 missing (verb, resource) pairs over 36
resources the tracker records). **The Dec-28 run (52294784433) repeats
that composition exactly and is the streak's 11th run**: it resolved the
candidate digest (`sha256:4f9fa20a...`), rendered `repository@sha256:`,
installed the `kc-live-canary` release and rolled the canary deployment
out successfully at 12:28:41 UTC, then failed only at the
`Pre-flight deployer RBAC escalation check` with the same owner-only
cause (the same 130 missing (verb, resource) pairs over 36 resources
the tracker records - the Dec-27 and Dec-28 error blocks carry
byte-identical pair lists: 29 resources missing get/list/watch only,
6 missing the full get/list/watch/create/update/patch/delete set, and
`consoleconfigurations/status` missing update alone; 12 of the 29
read-only sets are the core-API family nodes, pods, pods/log,
services, events, configmaps, serviceaccounts,
persistentvolumeclaims, persistentvolumes, limitranges,
resourcequotas, namespaces). **The Dec-29 run (52520197129) repeats
that composition and is the streak's 12th run**: it resolved the
candidate digest, installed the `kc-live-canary` release and rolled
the canary deployment out green (the canary port-forward reported
healthy at 12:26:44 UTC), then failed only at the
`Pre-flight deployer RBAC escalation check` with the same owner-only
cause (the error block names the same 130 missing (verb, resource)
pairs over 36 resources). **The Dec-30 run (52749702978) is the streak's
13th run and exposed a repo-side parsing defect in the sweep itself
(fixed the same day, #21087): the sweep's missing list carried 36
phantom pairs** - the 12 core resources' get/list/watch sets printed as
ungrantable `.nodes`-style resources because the sweep's bash read
collapsed the empty core apiGroup field, so `kubectl auth can-i` was
asked about a resource that cannot exist and always answered no. The
real missing set every streak run carried is 94 pairs over 24 resources
(exactly the Dec-19 mid-deploy refusal's rule list minus the six core
rules the deployer already held); the printed 130 could never shrink to
zero by granting, which is why the streak's missing list stayed
byte-identical across every partial-grant reading. The parsing fix
(qualify the resource in the python heredoc, read two fields) landed
2026-12-30; from the next run the missing list is the real 94-pair set,
and the owner grant above clears it entirely. **The Dec-31 run
(52964316084) and the Jan-1 run (53138199314) are the streak's 14th and
15th runs and moved nothing but the count**: both resolved the candidate
digest, installed the `kc-live-canary` release and rolled the canary
deployment out green, then failed only at the `Pre-flight deployer RBAC
escalation check` with the same owner-only cause (the Jan-1 error block
carries the post-parsing-fix missing list, 109 unique real pairs, all of
them covered by the unchanged grant file
`deploy/live/console-live-deployer-grant.yaml` - the blocker set did not
move, only the streak length did). One blocker now holds the
channel: the
owner-only RBAC grant above. The last green promote is run 50052130038
(2026-12-17 12:24 UTC, which deployed `main-c40f6812` — its evidence
artifact's `diagnostics/live-pod-logs.log` records the pod starting with
that version), so this is promote-availability, not an availability
outage; every repo-side detection half is landed and behaving (the #26147
per-rule sweep fails fast with the missing list, the #26173 classification
appends the recurrence to the tracker, the #26336 label merge keeps park
state stable across failures).

**The serving image is NOT pinned to the last green promote (recorded
2026-12-25; serving reading refreshed 2026-12-30).** While every helm
upgrade was refused, the promote still deployed by mutable tag
(`image.tag: main`, `pullPolicy: Always`), so a pod restart re-pulled
whatever `:main` currently pointed at. That happened three times during
this outage: the serving pod (started 2026-12-19 by the rolled-back Dec-19
upgrade attempt) was killed 2026-12-22 13:22:32 UTC (exit 137 under the 1Gi
limit, `/health` green to 13:22:30) and its restart re-pulled the Dec-22
build (`main-d324a2b1`, a build no green promote ever tested); the restart
chain then advanced twice more - verified 2026-12-26 02:10 UTC
(`main-2472058e6`, the 2026-12-25 17:06 merge of #26496) and again on
re-read 2026-12-30 02:35 UTC (unchanged on re-read 2027-01-01 15:01 UTC),
`GET
https://console-live.kubestellar.io/api/version` now returns
`main-1c437a57` (the 2026-12-29 12:24 UTC merge of #26655), the third
build past the last green promote's `main-c40f6812` - a restart that
landed after the digest pin's Dec-25 landing, which is exactly the
recorded limitation: the pin only reaches a deployment the channel
actually deploys, and every upgrade is still refused, so the running
pod's mutable-tag spec keeps re-pulling on every restart until the
owner-only RBAC grant re-opens the channel. Verify what production
runs against the last green run before acting on this row (the
`/api/version` check above); the last green promote's own artifact names
the tested one. **The structural fix is landed** (issue #26485, PR #26490,
merged 2026-12-25 13:32 UTC): the resolve step captures the candidate
digest and both values blocks pin the immutable `@sha256:` reference, so
new deploys pin the digest and the skip comparison is digest-based - a
future pod restart re-pulls the pinned manifest, not whatever `:main`
points at. (The digest pin's first scheduled run, 51947265067 on
2026-12-26, failed on rendering, not pinning: the chart joined the
digest with a colon and the kubelet rejected the image name. The
`kubestellar-console.image` helper now renders `repository@sha256:<hash>`
and the `pre-merge-gate.yml` drift arms gate the rendering; the
`helm-test.yml` digest-pinned render check #26543 specifies now
asserts the form on every chart-touching PR. The Dec-27 run 52108216873
ran green past that render step - the canary deployed the
digest-pinned image and rolled out - so the rendering half is verified
end-to-end; only the owner-only RBAC grant still stops a promote before
`Deploy candidate to console-live`, so the serving drift above stays
live until the channel reopens and the next green promote deploys a
tested digest.) The dark channel
predates the fix, so the drift already
recorded above stays until the channel reopens and the next green promote
deploys a tested digest. See
[`runbooks/console-live-promote-no-alert.md`](runbooks/console-live-promote-no-alert.md)
("What production is actually serving during a dark channel").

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
- A `schedule`-triggered failure of `console-app-roundtrip.yml` (SLO 6):
  same "Create issue on failure" shape — it opens its own
  `console-app-roundtrip-failure` tracking issue and, since #25253, appends
  one dated `Still failing` comment per calendar day to the already-open
  one, so a red canary is never silent. The live tracker is
  [#24337](https://github.com/kubestellar/console/issues/24337)
  (hold-labeled, owner-parked on the secrets fix — see the SLO 6 row
  before touching it). The never-started half is covered too: the workflow
  is on the `scheduled_workflow_liveness.sh` watch table, so a roundtrip
  that stops triggering entirely pages the liveness patrol rather than
  reading as a green SLO.
- A `schedule`-triggered failure of `console-live-promote.yml` (SLO 7): a
  red promote is never silent either — the alert workflow
  (`console-live-promote-failure-issue.yml`) files or appends one
  `[console-live][canary-blocked]` tracker per failure signature, with the
  pre-flight RBAC class classified as `deployment-rollout` (#26173) and the
  tracker's labels surviving recurrence updates (#26336). The never-started
  half is covered by the same liveness patrol watch table, and the
  **streak** is read too: the daily `scheduled-workflow-liveness.yml`
  patrol runs `scripts/promote_failure_streak.sh check`
  ([#26350](https://github.com/kubestellar/console/issues/26350)), a
  consecutive-conclusion counter over the Actions run history that
  escalates into its own deduplicated issue ("Console live promote
  failure streak (SLO 7)") when the trailing streak of non-success
  scheduled conclusions crosses this objective's 3-day threshold -
  reading "release channel dark for N days" instead of a per-run
  comment. Manual (`workflow_dispatch`) retries never count in either
  direction, so an owner retrying a promote by hand mid-streak neither
  resets the streak nor manufactures one. The Dec 18-22 outage is the
  shape this closed: 5 consecutive failed promotes (runs 50294768415
  through 51057017190) read as one tracker waiting on the owner grant
  ([#26342](https://github.com/kubestellar/console/issues/26342))
  with no signal crossing the 3-day threshold, which is why the
  objective names a streak escalation the per-run tracker cannot
  give.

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

**Known alert-coverage gap, closed (2027-01-01, issue
[#26882](https://github.com/kubestellar/console/issues/26882)):** the GA4
mobile monitor ran green and inert for 8+ months — its 200-session
sample-size floor sat above the site's traffic (79-107 sessions/day), every
day in every window was skipped, and every run reported `Mobile traffic
healthy` about a window it never measured, so the March-2026-collapse crash
class it exists to catch was invisible below the floor. The monitor now
carries the two-arm contract (count arm in the 50-199 sessions/day band), a
`GA4_MOBILE_SUMMARY` record on every exit path, and a `[GA4-Mobile-Skipped]`
tracker for the fully-skipped window, recorded in
[`runbooks/ga4-regression-no-alert.md`](runbooks/ga4-regression-no-alert.md)
and pinned by its drift suite; the red-run half was already covered by the
catch-all. No SLO row rides on the mobile monitor (traffic volume is not an
SLO); the record and tracker are the measurement.

This guidance is informational only — it does not add an exporter, dashboard,
or external data flow to this repository.

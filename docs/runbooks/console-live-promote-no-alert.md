# Console Live Promote — Failure Alert Runbook

**Repository:** `kubestellar/console`
**Applies to:** `.github/workflows/console-live-promote.yml`

---

## Current Status

**Correction (2026-09-05, issue #23193):** this file previously claimed
`console-live-promote.yml` had *no* failure notification of any kind, and tracking
issue [#23193](https://github.com/kubestellar/console/issues/23193) repeated that
claim.
That claim was **incorrect**. A dedicated alert workflow,
`.github/workflows/console-live-promote-failure-issue.yml`, already exists (present
on `main` since at least 2026-09-02, i.e. *before* #23193 was filed on 2026-09-05). It
triggers on `workflow_run: [Console Live Promote, Console Live macOS Canary]` /
`completed`, downloads the canary evidence artifacts, and creates or updates a
`[console-live][...]`-titled issue via
`.github/scripts/console-live-promote-failure-issue.cjs` whenever the conclusion is
`failure`, `cancelled`, or `timed_out`.

Verified by listing recent runs of that alert workflow — it ran and completed
successfully for every `Console Live Promote` / `Console Live macOS Canary` failure
across 2026-09-04 through 2026-09-07 (the exact window #23193 claimed had *no*
notification), matching the alert workflow's dedup-by-signature logic (it updates an
existing open issue rather than always opening a new one, which is why the
`[console-live][...]`-titled issue list looks sparse — see e.g. the
`[ci-maintainer]`-filed #23186 and historical `[console-live][canary-blocked]` issues
such as #21087 and #20593).

**Correction (2026-09-12, issue #23336 — now fixed):** Issue #23336 reported that
the automatic `helm rollback` only fired for two of the four failure classes the
workflow could hit (deploy/smoke/session only). The `live_semantic` and
`live_browser_matrix` failures had no rollback steps. This was fixed by PR #23520
(merged 2026-09-17). Verified on current `main` (`.github/workflows/console-live-promote.yml`):
all four failure classes are now covered by rollback conditions:
- `Roll back live on deployment or auth-boundary failure`:
  `failure() && ... (steps.deploy_live.outcome == 'failure' || steps.live_smoke.outcome == 'failure')`
- `Roll back live on session-smoke failure`:
  `failure() && ... steps.session_smoke.outcome == 'failure'`
- `Roll back live on semantic-test failure`:
  `!cancelled() && ... steps.live_semantic.outcome == 'failure'` (keyed off the
  step outcome, not `failure()`, because the step is `continue-on-error` since #24963)
- `Roll back live on browser-matrix failure`:
  `failure() && ... steps.live_browser_matrix.outcome == 'failure'`

The step names, not line numbers, are the stable citation: #24963 inserted the
advisory reporting steps between them and shifted every line number in the file.

For the still-open part of the original finding (`stale.yml` / "Stale Issues" has
no equivalent alert), see `docs/runbooks/stale-workflow-no-alert.md`.

**Update (2026-12-04, PR #24963): the live semantic gate is now advisory.** The
`Run live semantic tests against selected target` step carries
`continue-on-error: true`, so a live semantic failure no longer turns the run red:
the run concludes `success`, a `::warning::` and a job-summary section are emitted,
and one deduplicated tracking issue titled "Console Live Promote: live semantic
gate failing against the live MCP backend" (hidden marker
`console-live-promote:advisory-semantic-gate`) is created or refreshed in place by
the workflow itself. The schedule also moved from every 12h to daily
(`cron: '17 12 * * *'`), because a second run per day only doubles the noise while
the gate is degraded. The rollback on a semantic failure still fires (keyed off
the step outcome), so a failing candidate is never promoted. This implements the
owner decision on #24937: a live MCP backend 503 is an infra signal (missing
groundtruth reader RBAC on the CI clusters), not an application regression.

## Why This Matters

`console-live-promote.yml` ("Console Live Promote") runs once daily
(`cron: '17 12 * * *'`; every 12h before #24963) and deploys the current `main`
candidate to the **public** `console-live` environment before running live canary
tests against it. On failures in the run-red stages (deploy, smoke, session-smoke,
browser-matrix), it automatically runs `helm rollback` to restore the previous
release, and a semantic failure also rolls back even though the run stays green
(#24963). The dedicated alert workflow described above ensures a red promotion
(rolled back or not) is also tracked in an issue, not just silently retried on the
next daily cycle; an advisory semantic failure is tracked by the workflow's own
deduplicated tracking issue instead (see "Detecting a Failure Today").

The environment prerequisites for this workflow (the `console-live` GitHub
environment, its required secrets and vars, OAuth and canary-account setup, and
the issue loop the failure workflow drives) are specified in
[`docs/testing/console-live-canary.md`](../testing/console-live-canary.md).

## Detecting a Failure Today

```bash
gh run list --repo kubestellar/console --workflow=console-live-promote.yml --limit 10
gh run list --repo kubestellar/console --workflow=console-live-promote-failure-issue.yml --limit 10
```

The second command shows whether the alert workflow itself ran and succeeded for a
given promotion failure. If the alert workflow run failed or is missing for a known
promotion failure, that (not the promotion workflow) is the gap to investigate.

An **advisory** semantic failure does not appear in either list: the promote run
concludes `success` (#24963), so `console-live-promote-failure-issue.yml` (which
fires on `workflow_run` conclusion `failure`/`cancelled`/`timed_out` only) never
sees it. Detect it via the workflow's own deduplicated tracking issue instead:

```bash
gh issue list --repo kubestellar/console --state open \
  --search "Console Live Promote: live semantic gate failing in:title"
```

That issue is refreshed in place on every failing run (it carries the hidden marker
`console-live-promote:advisory-semantic-gate`); the run's job summary also names
whether production was rolled back. A stale advisory tracking issue whose body does
not list the latest run URL means the "Report advisory live semantic failure" step
itself failed — file that as a new, distinct finding.

Per-run evidence: every run (green or red) uploads
`console-live-promote-evidence.zip`, which contains the recovery-probe record
(`web/test-results/reports/live-routes.json`, kind
`live-api-transient-recovery`: per-endpoint attempt statuses, response bodies,
`Retry-After` and rate-limit headers), the groundtruth comparison
(`groundtruth.json`), the step-summary diagnostics (`live-site.json`), the
groundtruth RBAC pre-flight probe table
(`_temp/console-live/diagnostics/groundtruth-rbac-preflight.log`), and the
live/canary pod logs (`_temp/console-live/diagnostics/`). One caveat when reading
the live pod logs from a rolled-back run: the diagnostics step runs AFTER the
rollback step, so the captured live pod is the post-rollback pod; the pod that
served the failing requests was replaced by the rollback (verified on run 328,
where the captured live pod starts 6 seconds after the rollback began). The
workflow's `Capture pre-rollback serving pod logs` step closes that gap when the
semantic gate fails: it tails the serving pod BEFORE the rollback runs and
uploads it as `_temp/console-live/diagnostics/live-pod-logs-pre-rollback.log` —
read that file, not `live-pod-logs.log`, for the pod-side view of the 503s. The
recovery-probe record remains the primary backend-side evidence, with the RBAC
pre-flight table (below) as the authorization verdict.

### The failure streak (SLO 7 escalation)

Per-run detection cannot say how LONG the channel has been dark: the alert
workflow files or appends per failure, so a release channel dark for N
consecutive days reads as one ordinary recurring issue (the Dec 18-22
outage: 5 consecutive failed promotes, runs 50294768415 through
51057017190, read as one tracker waiting on the owner grant #26342). SLO
7's objective names "a failure streak of 3 or more consecutive days
escalated to the owner as a release-channel outage", and
[docs/SLO.md](../SLO.md)'s alerting guidance now points at the check that
enforces it: the daily `scheduled-workflow-liveness.yml` patrol runs

```bash
scripts/promote_failure_streak.sh check
```

which counts consecutive non-success SCHEDULED conclusions in the
console-live canaries' run history (`console-live-promote.yml` and
`console-live-macos-canary.yml`) and, at or past the 3-run threshold,
escalates into its own deduplicated issue titled "Console live promote
failure streak (SLO 7)" - reading "release channel dark for N consecutive
scheduled runs" with the run list, instead of a per-run comment. Manual
(`workflow_dispatch`) retries never count in either direction: an owner
retrying a promote by hand mid-streak neither resets the streak nor
manufactures one, because a hand retry says nothing about the scheduled
channel. The check's contract is pinned by
`scripts/__tests__/promote-failure-streak.test.sh` (31 arms: streak
counting, manual-run exclusion, the inclusive boundary, the no-false
all-clear exit rules, the output's markdown shape, and the SLO 7
known-red record's currency, including its streak count). Recovery: when a
scheduled promote succeeds again, the trailing streak drops to zero and
the streak issue goes quiet on its own - close it once the channel has
advanced, citing the green run.

### What production is actually serving during a dark channel

A dark channel does NOT mean production is frozen on the last green
promote's image. Before the digest fix landed (issue #26485, PR #26490,
2026-12-25), the promote deployed by mutable tag — `prod_values` set
`image.tag: main` with `pullPolicy: Always` — so the deployed image
*string* stayed `ghcr.io/kubestellar/console:main` across every refused
upgrade while the digest under `:main` moved on every push to main. Any
pod restart (crash, OOM kill under the 1Gi limit, node recycle,
cluster autoscaler) re-pulled whatever `:main` pointed at *at that
moment*, with no green gate and no record: production advanced to an
untested build inside the outage the streak described as quiet.

This happened three times during this dark channel (the second verified
2026-12-26 02:10 UTC, the third 2026-12-30 02:35 UTC): the serving pod started
2026-12-19 12:24 UTC (rolled out by the Dec-19 upgrade attempt before the
ClusterRole patch was refused; helm rolled the release back to revision
1294, but the rolled-out pod kept running), was killed 2026-12-22 13:22:32
UTC (exit 137, `/health` returning 200 to 13:22:30), and its restart
re-pulled the Dec-22 build — so the live environment served
`main-d324a2b1` (the 2026-12-22 nightly-results commit, a build no green
promote ever tested) from 2026-12-22 onward, and the restart chain has
since advanced twice more: `/api/version` returned `main-2472058e6` (the
2026-12-25 17:06 merge of #26496) through the 2026-12-29 re-read, and now
returns `main-1c437a57` (the 2026-12-29 12:24 UTC merge of #26655), the
third build past the last green promote (run 50052130038, 2026-12-17 12:24
UTC, which deployed `main-c40f6812`) - a restart that landed after the
digest pin's 2026-12-25 landing, which is the pin's recorded limitation,
not its failure: the pin only reaches a deployment the channel actually
deploys, and while every upgrade is refused the running pod keeps its
mutable-tag spec and re-pulls on every restart. The pod's template
annotations still carried the
September promote metadata of the rollback target the whole time
(`promote-at: 2026-09-17`), so the annotations are NOT a serving-version
signal either.

Check what production actually runs before acting on a streak or a
"promote-availability" framing:

```bash
curl -sS https://console-live.kubestellar.io/api/version
```

returns the serving build (`version: main-<sha>`). Compare it against the
last green promote's own evidence artifact
(`console-live-promote-evidence` →
`_temp/console-live/diagnostics/live-pod-logs.log`, whose first line
records the version the green run deployed) — the deploy step's
`Live currently runs ...` log line only names the image *string*, which
the mutable tag keeps constant and therefore cannot detect this drift.
The promote run's deployment diagnostics (`kubectl describe pod` in
`deployment-diagnostics.log`) give the container's `Image ID` digest and
`Started`/`Restart Count` if you need the restart history.

The structural fix is **landed** (issue #26485): the `Resolve candidate
image` step now resolves `:main` to its digest when the candidate is
resolved (the same `docker buildx imagetools inspect` that ran for the
availability check, re-read with `--format '{{json .Manifest}}'`; a
multi-arch index resolves its `linux/amd64` child digest), emits it as
the step's `digest` output, and both values blocks (`canary_values`,
`prod_values`) set `image.tag` to the immutable `@sha256:` reference —
the canary tests the exact bits the live upgrade applies. **The chart
renders that pin as `repository@sha256:<hash>`** (the
`kubestellar-console.image` helper joins a `sha256:` tag with `@`, any
other tag with `:`): the first run after #26490 merged (51947265067,
2026-12-26) failed at the canary deploy because the chart's colon join
rendered `repository:sha256:<hash>`, an invalid image reference the
kubelet rejects ("couldn't parse image name ... invalid reference
format", the pod sat 10 minutes in `InvalidImageName`); the helper is
the fix, the drift-suite chart arms in `pre-merge-gate.yml` are its
in-repo gate, and the digest-pinned `helm template` render check in
`helm-test.yml` that #26543 also specifies now gates the form on every
chart-touching PR (drift arm 20d is mandatory again, #26554). The
`Check current live image` skip comparison runs on the pinned reference,
so an unchanged digest genuinely means "already deployed" and a moved
`:main` no longer reads as the same image: **the skip is digest-based**,
and a green daily promote may now end in "already deployed" rather than
a rollout (the smoke and session-smoke steps still run in that path —
skip only bypasses the helm upgrade). This is the same unpinned-pull
hazard this repository removed from `:latest` in `build-deploy.yml`
(console#25244: "a raw main push is never gated by a release test
suite, so serving it as :latest gave unpinned pulls an untested build").

## Recurring semantic 429/503 failures (#24736)

Do not infer MCP pod exhaustion from the HTTP status alone. The authenticated API
has a shared limiter in `pkg/api/routes_auth.go` (2,000 requests/minute, a
`Retry-After: 60` rejection). A single Playwright worker still allows each page to
fan out across clusters and dashboard cards. Authentication/storage failures and
upstream routing can also return 503; distinguish these using response bodies,
traces and server logs before changing capacity or limits.

Run [41200746066](https://github.com/kubestellar/console/actions/runs/41200746066)
passed the deployments UI/data assertions, then failed the final network check on
six GET 503s: replicasets and HPAs for all three CI clusters. This proves a
network-gate failure, not its infrastructure cause. The earlier shell-rendering
failure remains a separate symptom; retries must not replace shell or groundtruth
assertions.

Distinguish the three 503 shapes before touching capacity or RBAC:

- **Cross-route burst** - many resource kinds failing at once across clusters.
  That is the capacity/limiter signature the #24937 owner decision covers.
- **Route-selective** - all clusters failing on the same few resource kinds
  (e.g. `/api/mcp/replicasets` and `/api/mcp/hpas` only) while other pages pass
  in the same minutes against the same backend. That is not a capacity shape: a
  limiter hits whatever is in flight, it does not select exactly the resource
  kinds a missing read grant would block. Runs 326, 327 and 328 (December 2026,
  ids 47334560458 / 47519617391 / 47649200853) all showed this shape with
  rate-limit headers near-full (1870-1999 of 2000 remaining) and every recovery
  probe classified `errorType=auth`, which points at the live backend's
  per-cluster credential path instead - see the parked owner check on #25271.
  Runs 329 and 330 (47820521250, 2026-12-07; 48059889759, 2026-12-08) settled
  the question those three left open: the pre-flight (below) reported the same
  `rbac-gaps` verdict both days, and run 330's pre-rollback pod log carries the
  apiserver's own reason line - `replicasets.apps is forbidden: User
  "system:serviceaccount:default:visual-login-groundtruth-reader" cannot list
  resource "replicasets" in API group "apps" at the cluster scope` - which is an
  RBAC verdict, not a credential failure. The auth-classified 503 body was the
  sanitizer's rendering of a forbidden error all along: `classifyError`
  (`pkg/k8s/client_health.go`) maps any message containing `forbidden` to
  `auth`, and `HandleK8sError` then answers 503 with the sanitized
  "Authentication to cluster failed" text. Read the pre-flight verdict and the
  pre-rollback pod log before the recovery-probe bodies: a `rbac-gaps` verdict
  plus a `forbidden: User ... cannot list resource` line in
  `live-pod-logs-pre-rollback.log` names the missing grant directly.
  The response bodies ARE the discriminator and they are already captured: each
  503 body carries `clusterStatus: "unavailable"`, `errorType: "auth"` and the
  sanitized auth message from the `HandleK8sError` auth branch
  (`pkg/api/handlers/internal/httputil/k8s_errors.go`, "Authentication to cluster
  failed" followed by a credential-check hint), and the recovery probes write
  them per attempt into the run's evidence
  artifact as `console-live-promote-evidence.zip` ->
  `web/test-results/reports/live-routes.json` (kind `live-api-transient-recovery`,
  `endpoints[].attempts[].bodyExcerpt` plus `rateLimitHeaders`). Read that file
  before touching capacity or the limiter: a capacity-limited response carries
  `"too many requests"` with `Retry-After: 60`, not an auth-classified body.
- **Single cluster alone** - one CI cluster failing while the others pass points
  at that cluster's groundtruth-reader RBAC
  (`deploy/testing/visual-login-groundtruth-reader.yaml`).

The live API helper retries only GET reads returning 429/503, at most three
attempts, with exponential backoff, jitter and five-second request timeouts.
`Retry-After` seconds and HTTP dates are respected; delays over five seconds remain
failures rather than being retried early. The final network check probes distinct
failed app-origin API reads sequentially within a shared 30-second budget. Only a
2xx JSON response from the **same path and query** proves recovery. Persistent
errors, mutations, other status codes, and failed UI/data invariants still fail
the gate. Original network errors remain in evidence, and probe status histories
and Retry-After values are written to `test-results/reports/live-routes.json` as
`live-api-transient-recovery`, including when the test passes.

For the next scheduled runs:

1. Compare `live-api-transient-recovery` entries with the trace's original failed
   responses and `network.requestCountsByEndpoint` / `network.rateLimitEvents` in
   the failure evidence. Look for a shared limiter window versus endpoint-specific
   failures; a green recovered run is not evidence that the underlying cause is fixed.
2. Correlate the failure timestamps with the existing workflow's pod logs and
   rollout diagnostics. Have an authorized operator inspect CPU/memory throttling,
   restarts, API limiter keying, and Kubernetes API latency when those metrics are
   not available in artifacts. Do not change replica counts, limits, or ingress
   policy merely to make the smoke gate green.
3. The original "keep watching for recovery" tracker for this class (#24736) is
   closed; the current open questions live on #25271 (the owner RBAC/credential
   check) and the workflow's own advisory tracking issue. Escalate persistent
   failures with the exact endpoint, cluster, status history, Retry-After and
   timestamp rather than filing another unrelated one-off fix.

### Deployer RBAC escalation pre-flight (#26085)

The `Pre-flight deployer RBAC escalation check` step runs before
`Deploy candidate to console-live` and fails fast when the deploy kubeconfig's
identity cannot patch the chart's ClusterRole
(`kc-live-kubestellar-console`): the Kubernetes RBAC escalation guard refuses
an identity that grants permissions it does not itself hold, which otherwise
surfaces only as a mid-deploy `UPGRADE FAILED` with a 29-rule API error after
a 30-second Helm attempt, and the auto-filed tracker (#21087) reports it as
generic `deployment-rollout` with an empty `forbiddenMatches` set. The check
mirrors the groundtruth pre-flight below (`kubectl auth can-i` issues a
SelfSubjectAccessReview any authenticated identity may do for itself), and
its `::error::` names the deployer identity so the next occurrence reports
the cause in one line. The fix is owner-only: grant the
`console-live-deployer` ServiceAccount every permission the chart's
ClusterRole grants on the live cluster (the #6118 resolution shape); a
namespace-scoped deployer can never satisfy the chart as it stands, because
the release renders cluster-scoped objects. **The grant is committed as one
applyable file** ([`deploy/live/console-live-deployer-grant.yaml`](../../deploy/live/console-live-deployer-grant.yaml),
issue #26342): the rendered ClusterRole the release applies plus its
binding, so the owner runs `kubectl apply -f
deploy/live/console-live-deployer-grant.yaml` instead of assembling
commands. The standalone grant ClusterRole deliberately duplicates the
chart's rules rather than binding the release's own helm-owned object, and
this pre-flight's sweep is the drift detector between the two: if the chart
gains a rule the grant file lacks, the next run fails fast naming the
missing pair, and the grant file gains it in the same PR.

**The check's predicate sweeps every rendered rule (run 50486883293
closed the pass-through shape, #26149).** The step now asks the admission
guard's actual question, not only the patch verb. History: the original
single-question form (`kubectl auth can-i patch
clusterrole.rbac.authorization.k8s.io/<release>`, a SelfSubjectAccessReview
for `verb=patch, resource=clusterroles`) passed on the first scheduled run
that carried it (2026-12-19 12:23:59Z, "Deployer can patch ... escalation
check passed") and the helm upgrade was refused eight seconds later with
exactly the escalation refusal the step exists to catch: `cannot patch ...
is attempting to grant RBAC permissions not currently held`, 29 rules,
`Error: UPGRADE FAILED`, atomic rollback. The reason is that patch
permission and escalation admission are different checks: the SSAR only
answers whether the identity holds the `patch` verb on `clusterroles`
(the deployer did), while the RBAC admission guard for
`rbac.authorization.k8s.io` objects requires the actor to hold
**every rule in the resulting object**, which the deployer did not (the refusal's
own list: `limitranges`, `namespaces`, `nodes`, `persistentvolumes`
`watch`, and the rest). The landed predicate is the per-rule sweep over
the rendered chart: the step renders the ClusterRole the release will
apply (the same `rbac:` values the deploy step sets, via `helm template`),
extracts each rule's `(apiGroup, resource, verbs)`, and issues one
`kubectl auth can-i` per pair (the bare resource for the core group,
`<resource>.<apiGroup>` otherwise); any missing
pair fails fast with the missing list, which is exactly the refusal's own
rule list and needs no cluster-side render to compare against. The patch
verb survives as the fast path (no patch verb means certain refusal), and
while the owner-side grant (#26085's Option A) is pending the sweep fails
fast listing the missing pairs instead of redding mid-deploy. The
replacement text's spec lives on the original tracking issue
([#26147](https://github.com/kubestellar/console/issues/26147)); the
landing is tracked by
[#26149](https://github.com/kubestellar/console/issues/26149).

**The sweep's first parsing form printed phantom core-group pairs
(#21087, fixed 2026-12-30).** The sweep originally emitted
`verb<TAB>apiGroup<TAB>resource` and read it with
`while IFS=$'\t' read -r verb api_group resource`; because bash treats a
tab as IFS *whitespace*, the read collapses the empty core-apiGroup field
away and shifts the resource into the apiGroup position, so every core
pair was asked as `kubectl auth can-i <verb> .nodes` - a resource that
cannot exist, which `can-i` always answers no. Every run from the
sweep's landing through 2026-12-30 (52520197129, 52749702978) therefore
printed **130 missing pairs of which 36 were phantom** (the
get/list/watch sets over the 12 core resources nodes, pods, pods/log,
services, events, configmaps, serviceaccounts,
persistentvolumeclaims, persistentvolumes, limitranges, namespaces,
resourcequotas): the deployer held those reads all along - the Dec-19
mid-deploy refusal's own rule list is the ground truth, and the sweep's
real missing set (94 pairs, 24 resources) is exactly that list minus the
six core rules the refusal names and the sweep's artifacts re-add. The
consequence for the owner grant: applying
`deploy/live/console-live-deployer-grant.yaml` could never green the
pre-flight while the artifact lived, because the 36 phantom pairs are
ungrantable (no rule can match a resource named `.nodes`). The fix
qualifies the resource inside the python heredoc (bare `res` for the
core group, `res.group` otherwise) and reads two fields
(`read -r verb fq_resource`), so an empty field can never shift; the
drift suite pins both halves. Reading rule for the streak record below:
every "130 missing (verb, resource) pairs" count before 2026-12-30
includes the 36 artifacts; the real count those runs carried is 94.

**How a pre-flight failure reaches the tracker (#26108).** The
failure-issue classifier (`console-live-promote-failure-issue.cjs`) has a
dedicated arm for this step's error text ("RBAC escalation refusal will
fail the live helm upgrade"), so a pre-flight failure is filed as
`deployment-rollout` — it appends to the same
`[console-live][canary-blocked][deployment-rollout]` tracker that the
mid-deploy form of the same refusal used (the run-50294768415 recurrence on
#21087) — and the step counts as a production safety gate, so the tracker's
"Safety rollback/auth gate triggered" field reads `yes`. Do not expect a
Helm rollback or `live-rollback.log` in the evidence for this form: the run
stops before the deploy step, and the only diagnostic is the one-line
`::error::` naming the deployer identity (the log line itself is filtered
from the tracker's excerpt because it contains the word `kubeconfig`; read
it from the linked run). If a pre-flight failure ever appears as a new
`[canary-setup]` tracker instead, the classifier arm has drifted from the
step's error wording — `scripts/__tests__/console-live-promote-runbook-drift.test.sh`
section 14 pins the pair.

**What a recurrence does to the tracker's labels (#21087).** The
failure-issue workflow updates the matching tracker on every failed run,
and its update merges the tracker's required labels (`console-live`,
`live-canary`, `test-failure`, `needs-fix`) with whatever the issue
already carries — a park (`stage/045-needs-decision`), a hold, or a triage
label survives the recurrence. Before this merge landed (2026-12-22), the
update replaced the whole label set, so each daily failure stripped the
park label the owner-answer flow was waiting on and the tracker re-entered
the work queue once per run; if a park or hold label vanishes from the
tracker again after a recurrence, the merge in
`console-live-promote-failure-issue.cjs` has been reverted — drift suite
section 16 pins it.

**A 5xx on an authenticated canary poll is availability, not auth
(#26343, #26330).** The macOS canary's signed-cookie validation polls
`/api/me` with a correctly minted session and expects 200; when the live
site answers 503 the cookie was NOT rejected — the deployment was
unavailable. Before 2026-12-22 the classifier's status-blind fallback arms
matched the assert's own message text ("signed live canary cookie must
validate against /api/me") and any bare `/api/me` mention, so the Dec 22
12:48 UTC run (51061487593) reopened the auth-boundary tracker (#20594)
and seeded #26330 for a UI bug that does not exist. The classifier now
has a `live-site-unavailable` arm that fires on
`Expected: 200 / Received: 5xx` poll shapes BEFORE the auth-boundary arm,
so a recurrence files or appends to its own availability tracker instead
of #20594, and the tracker body says the diagnosis needs console-live
cluster access (inspect the ingress/controller and pod events around the
run window) — nothing in this repository can fix it by a diff. The
boundary between the two classes is the status: 401 on the same poll is
still `auth-boundary` (a real rejection), and a 5xx that is NOT an
authenticated poll expectation (route-selective 503s in the promote
evidence) keeps its existing `live-rate-limit-data-loss` /
`live-network-error` buckets.

**The mixed shape: a 5xx poll beside structured product evidence (the
run-51873535056 class).** The availability arm is scoped to the
poll-only shape. When the same run ALSO carries structured product
evidence — an entry in `browserMatrixFailures`, `dashboardMismatches`,
`routeFailures`, `interactiveFailures`, `fixtureMismatches`,
`apiUiMismatches` or `textCollisions` — the product evidence classifies
the run and the 5xx window rides along in the tracker body as a
transient note, not as the type. Why: run 51873535056 (2026-12-26
00:51Z) failed the macOS popup invariant on its first attempt (one
`macos-top-layer-hidden` difference on `ai-missions-panel`, "popup did
not become visible after the trigger was clicked") and hit a 503 only
on the retry's session poll; the poll-only classifier filed it as
`live-site-unavailable` with the "nothing in this repository can fix
it" note — a note that does not hold for the fixable popup finding the
same body carried. The displacement guard cuts both ways: the
5xx-explained `/api/me` mention must not fall into `auth-boundary`
either (the #26343 absorption one arm later), so a displaced poll
leaves the auth arm alone too. Reading rule for an existing tracker
filed before the scoping: a `live-site-unavailable` tracker whose
Parsed Failure Details carries structured product evidence is the
mixed shape misclassified — route the product finding to its own
surface, and treat the 503 as the transient window it was.

**A tracker already carrying a misfiled recurrence (the #20594 shape).**
The classifier fix is forward-looking: it changes where the NEXT 5xx
outage files, but a tracker that the pre-fix classifier already reopened
with a misfiled 503 recurrence stays open with the wrong class in its
body, its `needs-fix` label reading as a UI bug that does not exist, and
the recurrence machinery (#26336 label preservation) keeping its park
labels alive. That is the state #20594 was left in on 2026-12-22: reopened
at 12:50 UTC by the pre-fix code on run 51061487593, the fix (#26345)
merging at 17:32 UTC the same day, nothing in between to undo the reopen.
Triage it by hand, the same triage this runbook's other classes carry:
verify the class no longer routes there (replay the run's log shape
through `_test.classifyFailure` on current main - the Dec-22 shape returns
`live-site-unavailable`, not `auth-boundary`), check the surrounding
scheduled slots for the window's true extent (the Dec-21 12:48, Dec-22
00:51 and Dec-23 00:52 macOS canary runs all passed green around the
single failed slot), and then either close the tracker as resolved (the
auth-boundary substance it carried had its own fix history: the last
genuine recurrence, the 2026-12-15 CSRF-guard class, was fixed by #25909)
or retitle it to carry only the substance that is still live - the
original invariant, not the misfiled outage. A future genuine 401 on the
same poll reopens or comments on the tracker either way: closing it does
not disarm the recurrence path, it only stops the misfiled body from
reading as an open auth regression. Do not edit the misfiled comment or
body out of the history - the tracker's comment trail is the outage
evidence, and #26343's cost analysis is the reason it must stay readable.

### Groundtruth RBAC pre-flight (the workflow's own authorization verdict)

The `Pre-flight groundtruth RBAC check on CI clusters` step runs on every promote
(after the semantic tests, before the rollback) and answers the capacity-vs-RBAC
question with the exact identity that serves the failing routes: it uses the same
groundtruth kubeconfig the workflow mounts into the live backend as
`kc-live-kubeconfig`, so `kubectl auth can-i list <resource>` issues a
SelfSubjectAccessReview as the backend's own identity — no impersonation, no
owner credential. It probes `list` on
`{deployments,replicasets,statefulsets,daemonsets}.apps`,
`horizontalpodautoscalers.autoscaling` and `services.core` (#26316: a denied
services read surfaces as a zero count on `/api/mcp/services`, not a 503, so
this pre-flight is the promote-time signal for it) for every context in
`LIVE_CLUSTER_CONTEXTS` and writes the full table to
`_temp/console-live/diagnostics/groundtruth-rbac-preflight.log` in the evidence
artifact, plus a `GROUNDTRUTH_RBAC_PREFLIGHT` one-line verdict the tracking issue
quotes:

- **`rbac-gaps`** — the identity itself lacks `list` on the named resource kinds.
  Combined with a route-selective 503 shape this confirms the RBAC signature:
  re-apply `deploy/testing/visual-login-groundtruth-reader.yaml` to the named
  clusters (the manifest has granted all five kinds since #24529, and core
  services since #26316 — whose denial instead reads as a zero count on
  `/api/mcp/services`, not a 503, because the aggregation logs and drops
  per-cluster errors; nothing applies
  it to the CI clusters automatically, which is how the run-326/327/328 drift
  persisted). The step also emits a per-denial `::warning::` in the run log.
  Verified instances of the verdict: runs 329 (47820521250, 2026-12-07) and 330
  (48059889759, 2026-12-08) both reported `rbac-gaps (groundtruth RBAC
  pre-flight: 12 of 15 list probes denied)` with the identical split -
  `apps/deployments` allowed on ks-console-ci-1/2/3 while `apps/replicasets`,
  `apps/statefulsets`, `apps/daemonsets` and
  `autoscaling/horizontalpodautoscalers` are denied on every one of them. The
  split matches the manifest's own history: the four denied kinds are exactly
  the rules #24529 added (2026-10-24), and `apps/deployments` is the one rule
  that has been applied since the harness landed (#20026) - the CI clusters are
  running the pre-#24529 reader. Cross-check the pod-side view before acting:
  `live-pod-logs-pre-rollback.log` in the same artifact shows the apiserver's
  `forbidden: User "system:serviceaccount:default:visual-login-groundtruth-reader"
  cannot list resource "<kind>" ...` line for each denied kind.
- **`clean`** — the identity can list every probed kind, which rules the
  per-cluster RBAC hypothesis OUT for the mounted kubeconfig: a route-selective
  503 with a clean pre-flight points at the backend's per-cluster client
  construction (the credential path itself, e.g. token/impersonation on the
  per-cluster client) rather than authorization, and a cross-route burst remains
  the capacity/limiter class (#24937).
- **`skipped` / `not-run`** — `LIVE_CLUSTER_CONTEXTS` was empty, or the step
  itself failed (it is `continue-on-error`); fall back to reading the
  recovery-probe bodies.

The step never fails the run and never mutates cluster state: it is read-only
(`auth can-i` on the workflow's own identity) and runs before the rollback so it
is captured while the candidate pod is still the serving pod.

### Applying the RBAC fix (the operator step a `rbac-gaps` verdict asks for)

Nothing in this repository can land this fix: the CI clusters are live
infrastructure, the RBAC objects live outside the repo, and no workflow applies
the manifest (by design - this runbook records it as an operator-applied fix).
The manifest is idempotent (ServiceAccount + ClusterRole + ClusterRoleBinding,
all named `visual-login-groundtruth-reader`), so re-applying it on a cluster
that already has the current rules is a no-op. Run from any checkout of
kubestellar/console with a kubeconfig that can reach the three CI clusters (the
owner's `KUBECONFIG_B64` identity is the one the live backend mounts):

```bash
kubectl --context ks-console-ci-1 apply -f deploy/testing/visual-login-groundtruth-reader.yaml
kubectl --context ks-console-ci-2 apply -f deploy/testing/visual-login-groundtruth-reader.yaml
kubectl --context ks-console-ci-3 apply -f deploy/testing/visual-login-groundtruth-reader.yaml
```

Verify without waiting for the next daily promote - the same
SelfSubjectAccessReview the pre-flight runs, by hand:

```bash
for ctx in ks-console-ci-1 ks-console-ci-2 ks-console-ci-3; do
  for kind in apps/deployments apps/replicasets apps/statefulsets apps/daemonsets autoscaling/horizontalpodautoscalers; do
    kubectl --context "$ctx" auth can-i list "${kind#*/}.${kind%%/*}" || echo "DENIED: $ctx $kind"
  done
done
```

All 15 probes must answer `yes`. The next scheduled promote run's pre-flight
should then report `clean (groundtruth RBAC pre-flight: 0 of 15 list probes
denied)`, the deployments page semantic test should pass (its network assertion
is the one the four denied kinds' 503s fail), and the workflow's advisory
tracking issue stops being refreshed - a run whose semantic gate passes closes
nothing by itself, so if the issue stays open past the first green run, check
that run's `Report advisory live semantic failure` step before treating the
issue as stale (the runbook's Detecting-a-Failure section covers the stale-case
diagnosis).

One gap this fix does NOT close: the reader manifest grants `list` on
`nodes`, `namespaces`, `pods`, `events`, the four workload kinds, HPAs and
PVCs - it does not grant `services`. Run 330's pre-rollback pod log shows 12
`services is forbidden` WARN lines for the same identity (`GetServices`
per-cluster fan-out), yet `/api/mcp/services` still answered 200, because the
MCP handler treats a per-cluster list failure as that cluster contributing
zero services (`slog.Warn` + continue) rather than failing the request. The
`service_status` card (`/services`, `/network` dashboards) therefore renders
cluster counts of 0 from live clusters. That is a data-accuracy gap, not a
gate failure; if it matters for a test, the fix is a manifest rule plus this
runbook's probe set growing together - never a probe added without the grant.

## Escalation

If a scheduled `console-live-promote.yml` run is found to have failed, check which
step failed. **Run-red failure classes** (`deploy_live`, `live_smoke`,
`session_smoke`, `live_browser_matrix`): check whether the automatic
`helm rollback` succeeded (search the run log for `live-rollback.log` contents). If
rollback also failed, treat as a P1: the public `console-live` environment may be
running a broken candidate. If rollback succeeded, it is still a P2 — investigate
why the candidate failed its live canary tests.

**Advisory semantic failure class** (`live_semantic`, green run since #24963): the
run is red-free by design; production was still rolled back when the semantic step
failed. This is not an application-regression P2. Follow the #24937 owner decision:
a live MCP backend 503 on `/api/mcp/{hpas,replicasets}` for `ks-console-ci-*`
clusters is an infra signal, not an application regression. Which infra cause
depends on the shape (see "Recurring semantic 429/503 failures"): a cross-route
burst is the capacity/limiter class (#24937), while the route-selective shape seen
on runs 326, 327 and 328 points at the live backend's per-cluster credential path -
the parked owner check on #25271 covers it, and the groundtruth reader
(`deploy/testing/visual-login-groundtruth-reader.yaml`) on each CI cluster is only
an operator-applied fix (see the operator check embedded in the tracking issue the
workflow maintains). That owner check is now settled, not open: runs 329 and 330
returned `rbac-gaps (12 of 15 list probes denied)` with
`apps/deployments` allowed and the four #24529 kinds denied on all three CI
clusters, and run 330's pre-rollback pod log shows the apiserver's `forbidden`
line for the same four kinds as the serving identity - the cause is the missing
RBAC grant, not the credential path. Before escalating, read the run's RBAC
pre-flight verdict (quoted in the tracking issue as "Groundtruth RBAC
pre-flight"): `rbac-gaps` turns
the owner check into a concrete re-apply of the manifest on the named clusters,
while `clean` shifts the question to the backend's per-cluster client construction.
Escalate to a P2 investigation only when
the failure signature is NOT the backend-RBAC 503 class (for example a real UI
invariant failure or a shell-rendering failure, which retries must not replace),
when the rollback itself failed, or when the advisory tracking issue stops being
refreshed after a known-failing run.

Separately, confirm the alert workflow (`console-live-promote-failure-issue.yml`)
created/updated an issue as expected; if it did not, that indicates a regression in
the alert mechanism itself and should be filed as a new, distinct finding.

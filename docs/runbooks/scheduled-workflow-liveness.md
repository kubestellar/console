# Scheduled Workflow Liveness — Never-Started Class Runbook

**Repository:** `kubestellar/console`
**Applies to:** every `schedule:`-triggered workflow under `.github/workflows/` (49 today; 40 when the script half landed). This runbook's patrol covers the never-started half; the runs-and-fails half is [its own section](#the-other-half-of-the-same-gap-a-scheduled-workflow-that-runs-and-fails).
**Tracker:** [#25435](https://github.com/kubestellar/console/issues/25435)

---

## Current Status

**Both halves are landed.** The tested detector script
(`scripts/scheduled_workflow_liveness.sh`) landed in PR #25436, and
the scheduled job that runs it and files a deduplicated issue landed
as `.github/workflows/scheduled-workflow-liveness.yml` (daily 09:26
UTC, watching itself through its own `WATCHED_SCHED` line). The manual
command in
[Detecting a Failure Today](#detecting-a-failure-today) remains
available for an operator who wants the check outside the cron window;
the scheduled job is the standing detector for this class.

## The Gap

A scheduled workflow that stops triggering entirely produces no run and
no `workflow_run` event, so every alerting layer in this repository is
blind to the class:

| Layer | Why it cannot see a never-started workflow |
|---|---|
| `workflow-failure-issue.yml` | triggers on `workflow_run: [completed]`, gated on `conclusion == 'failure'` — a workflow that never starts has no completed run, so no event, so no alert, ever |
| `stuck-detection.yml` | queries runs with `status == "in_progress"` older than 6h — a never-started workflow has no in_progress run either |
| `main-broken.yml` | watches `pull_request`-triggered gates, which stay green in this class |

## The other half of the same gap: a scheduled workflow that RUNS and FAILS

The liveness patrol this runbook documents detects only a workflow that
stops **triggering**. Its single signal is the newest run's
`created_at`, and a workflow that runs and fails every single time
updates that timestamp exactly like a healthy one; to this patrol, a
daily-failing workflow looks perfectly alive. The failure half needs
its own detector, and this repository has exactly two shapes of it:
the `workflow-failure-issue.yml` `workflow_run` catch-all (plus the
`console-live-promote-failure-issue.yml` special case), and the
workflows that file their own issues on failure from inside their flow
(`kb-nightly-validation.yml`'s `if: failure()` step,
`nightly-test-suite.yml`'s per-failing-suite issues,
`console-app-roundtrip.yml`'s contract-violation issue).

**Measured on 2026-12-09: 7 of the 47 watch-table workflows had
neither shape.** (Resolved the same day; see the landed-record
paragraph below the table.) Six of the seven landed in the two days
after the liveness finding #25435 closed (Dec 7-8), and two of them
had already failed their only scheduled runs with no issue filed
anywhere. The table records both states: what the measurement day
saw, and where each workflow stands after the #25607 wiring (a row
that only said "no failure detector since landing" kept reading as
current fact days after the detector landed - the exact drift this
runbook exists to prevent):

| Workflow | Landed | Evidence at the 2026-12-09 measurement | Post-wiring state |
|---|---|---|---|
| `startup-failure-patrol.yml` | 2026-12-08 | run [48261073240](https://github.com/kubestellar/console/actions/runs/48261073240) failed 2026-12-09 08:27Z on its own page-cap contract (the burst window held 1082 runs against the 10-page cap); the finding #25592 was filed 32 minutes later by a scanner lane reading the Actions page, not by any detector | in the catch-all since #25607; no failed run since the wiring (the 2026-12-10 08:28Z slot succeeded after the slice-walk fix for the 1000-item enumeration ceiling), so the catch-all leg is wired but not yet exercised by a real patrol failure |
| `pr-sla-monitor.yml` | 2026-12-08 | run [48284338828](https://github.com/kubestellar/console/actions/runs/48284338828) failed 2026-12-09 10:45Z, its only scheduled run, with a deterministic octokit bug (see below); no issue was ever filed | corrected by #25604; first post-fix run [48528352141](https://github.com/kubestellar/console/actions/runs/48528352141) went green 2026-12-10 10:45Z; in the catch-all since #25607 |
| `pr-triage-report.yml` | 2026-12-08 | carried the same octokit bug on 2 call sites (openIssues and breachIssues); no issue was ever filed | both call sites corrected by [#25604](https://github.com/kubestellar/console/pull/25604) on 2026-12-09; the first cron (Monday 2026-12-14) crashed on the #25842 double-`.data` deref (filed by the catch-all as #25842, fixed by #25843), and the first green run (2026-12-21, 50788672917) posted "PRs merged in window: 0" while 290 merged — the job token's permissions block replaced the workflow-level `read-all` and had no pull-requests scope, so the `is:pr` searches silently returned zero ([#26290](https://github.com/kubestellar/console/issues/26290), `pull-requests: read` added to the job; the run stayed green throughout, which is why the catch-all never fired); in the catch-all since #25607 |
| `adoption-metrics-ga4.yml` | 2026-12-08 | weekly (Monday 08:17 UTC); no failure detector at the measurement | in the catch-all since #25607; zero runs so far (registered 2026-12-08 20:25Z, first cron Monday 2026-12-14 08:17 UTC) |
| `issue-labels-allowlist-refresh.yml` | 2026-12-08 | weekly (Monday 04:17 UTC); no failure detector at the measurement | in the catch-all since #25607; zero runs so far (registered 2026-12-08 21:00Z, first cron Monday 2026-12-14 04:17 UTC) |
| `scheduled-workflow-liveness.yml` | 2026-12-07 | the patrol itself; if its own check step dies, no late-workflow issue files (the alert-watching-the-alert gap) | in the catch-all since #25607, so its own failed runs now file through workflow-failure-issue.yml exactly like every other watched workflow |
| `stellar-ga-criterion1-verify.yml` | 2026-12-08 | weekly (Thursday 03:41 UTC), workflow_dispatch-first; the first cron is 2026-12-10, and a failed evidence run would have filed nothing | in the catch-all since #25607; the first cron (2026-12-10 03:49:57Z, run [48467342116](https://github.com/kubestellar/console/actions/runs/48467342116)) failed at `Set up job` on the setup-node pin typo and DID file [#25649](https://github.com/kubestellar/console/issues/25649) through the catch-all - the wiring's first live proof; the pin was corrected by [#25650](https://github.com/kubestellar/console/pull/25650) (merged 06:05:40Z), so the next slot (Thursday 2026-12-17 03:41 UTC, or an owner dispatch) is expected to run green |

The `pr-sla-monitor.yml` root cause (verified by replaying the exact
call): its script called
`github.rest.issues.list({ owner, repo, state: 'open', labels: ... })`,
which octokit maps to `GET /issues`, *list issues assigned to the
authenticated user*, not the repository's issues. A `GITHUB_TOKEN`
cannot resolve an authenticated user on that endpoint, so the call
returned 404 on every run, before a single reminder was considered. The
correct method is `github.rest.issues.listForRepo(...)` (the one
`auth-login-smoke.yml`, `coverage-hourly.yml`, `coverage-weekly-review.yml`
and `deploy-checksum.yml` already use). `pr-triage-report.yml` carried
the same wrong method at two call sites (its openIssues and breachIssues
reads; its `issues.listComments` call was the correct, repo-scoped
method and needed no edit).

**Landed 2026-12-09.** The three call-site corrections landed as
[#25604](https://github.com/kubestellar/console/pull/25604) (16:00 UTC)
and the seven catch-all names plus the exemption-list removal landed as
[#25607](https://github.com/kubestellar/console/pull/25607) (16:56 UTC),
closing the workflow-file half of
[#25602](https://github.com/kubestellar/console/issues/25602). The
enforcement evidence: `pr-sla-monitor.yml`'s first post-fix scheduled
run went green — run
[48528352141](https://github.com/kubestellar/console/actions/runs/48528352141),
2026-12-10 10:45:37 UTC, `Done: scanned=4 reminded=0 breaches=0`, the
`listForRepo` call completing with zero HTTP errors (the Dec-9 failure
run 48284338828 cited in the table above is the pre-fix evidence). The
reminder ladder is now live: its first green scan found no item past a
threshold, so no Day-N reminder or `sla-breach` label fired — that is
the expected clean state, not a silent one.

The regression suite
`scripts/__tests__/scheduled-workflow-liveness.test.sh` (case 17) now
fails any PR that lands a watch-table workflow with no failure
detector and no reasoned exemption, so this half of the gap cannot
silently reopen the way it did on Dec 7-8. The seven exemptions the
2026-12-09 baseline carried were removed by
[#25607](https://github.com/kubestellar/console/pull/25607) in the same
change that wired the seven names (the suite's `FAILURE_ALERT_EXEMPT`
array is empty and its stale-entry inversion keeps it that way).

The same `workflow_run` constraint is already documented in
[`docs/SLO.md`](../SLO.md)'s alert-coverage gap note for the
`startup_failure` class; this runbook covers the same constraint applied
to the `schedule:` trigger.

The three ways a workflow enters this class, none of which emit any
event:

1. **GitHub's 60-day repository-inactivity auto-disable.** GitHub
   disables every scheduled workflow in a repository with no activity
   for 60 days. Console's sub-daily canaries (route-smoke hourly,
   console-app-smoke every 30 min, upgrade-smoke 6-hourly) exist to
   catch regressions on a cadence; losing one means every later
   regression it would have caught ships undetected.
2. **A `schedule:` block dropped in a workflow-file refactor.** A PR
   that rewrites a workflow's `on:` block and loses the `schedule:`
   entry (or breaks the cron syntax) merges green: nothing validates
   cron cadence after merge, because nothing runs on a timer to check.
3. **A manual disable in the Actions UI.** Anyone with write access can
   disable a workflow; nothing in the repository observes that state.

## Detecting a Failure Today

```bash
REPOSITORY=kubestellar/console bash scripts/scheduled_workflow_liveness.sh check
```

- Prints nothing when every watched scheduled workflow's newest
  schedule-event run is within its cron period plus grace — a clean
  window.
- Prints one markdown line per late workflow (name, file, newest run
  timestamp, exact age, limit math) plus a header with the detection
  time and a link to this runbook.
- The newest-run query is filtered to the schedule trigger
  (`.../runs?per_page=1&event=schedule`). Three watched workflows
  (codeql, scorecard, nil-safety) also run on `push` and
  `pull_request`, and the newest run of ANY event is the wrong signal
  for them: a busy push stream keeps that timestamp young while the
  schedule stream is dead, so the check would read a stopped schedule
  as alive for exactly the workflows whose other triggers are busiest
  (scorecard gets daily pushes to `main`; measured 2027-01-02, its
  newest run of any event was 5 hours old - a push run - while its
  newest schedule-event run was 5 days old). Any by-hand re-check must
  carry the same filter, or it reproduces the masking the patrol
  fixed: `gh api "repos/kubestellar/console/actions/workflows/<file>/runs?per_page=1&event=schedule"`.
- A workflow with zero runs ever pages only once its first cron slot
  has passed (#25594): every scheduled workflow is runless between
  landing on `main` and its first cron slot by construction, so the
  check reads the workflow's registration timestamp (the workflows
  API's `created_at`, one extra query per runless workflow only) and
  pages a still-runless workflow only after one period plus grace from
  that instant. The 2026-12-09 patrol filed five false positives for
  workflows merged the evening before; the landing-to-first-cron
  window is now silent.
- Exits 0 on both clean and late output (late workflows are the
  output, not the failure) and 1 only on a failed Actions API query
  (runs or registration), so a broken check never reports a false
  all-clear.

The check needs `gh` authenticated with read access to this repository
(queries `repos/kubestellar/console/actions/workflows/<file>/runs?per_page=1&event=schedule`
for each of the 49 watched workflows, one run per query).

The watch table lives in the script
(`WATCHED_SCHED`, one `file:name:period:grace` line per workflow, all
scheduled workflows on the day the workflow half landed, including
the liveness workflow itself). The regression suite
`scripts/__tests__/scheduled-workflow-liveness.test.sh` pins the table
against the workflows directory in both directions: a new
`schedule:`-bearing workflow with no watch-table line fails the suite,
and a watch-table line naming a renamed or de-scheduled workflow fails
it too, as does a table period that no longer matches the workflow's
cron.

## Triage

0. **A `no runs found` line for a workflow registered recently is the
   landing window, not an outage.** The line itself carries the
   registration timestamp and the page deadline; a workflow that
   merged inside the last period-plus-grace cannot produce this line
   (the check silences it, #25594). If you see one anyway, first
   confirm the registration timestamp in the line is genuinely older
   than the stated limit before treating the workflow as stopped.
1. **Confirm the workflow is really stopped, not just late.** Open the
   workflow's Actions page from the reported line. GitHub marks an
   auto-disabled scheduled workflow with a banner ("The scheduled
   workflow is disabled because there hasn't been activity in the
   repository for at least 60 days") and an Enable button; a dropped
   `schedule:` block shows a workflow whose triggers no longer include
   a schedule; a manual disable shows the same Enable button without
   the banner.
3. **Check for a deliberate disable before re-enabling.** Search the
   issue tracker for the workflow's name; a maintainer may have
   disabled it on purpose (cost, noise, a broken job). Re-enabling
   over a deliberate disable recreates the problem the disable solved.
4. **If the cause is a dropped `schedule:` block**, the fix is a
   workflow-file PR restoring the trigger — see the gap note above for
   how it merges green otherwise.
5. **If the cause is the 60-day inactivity disable**, re-enabling via
   the UI is immediate; also note that the disable fires per-repository
   on repository activity, not workflow activity, so a busy repository
   should not hit it (its appearance means something else is wrong —
   check whether the repository's push activity actually stopped).

## Recovery

1. Re-enable the workflow (Actions UI, or `gh workflow enable <file> --repo kubestellar/console`).
2. Trigger one run immediately (`gh workflow run <file> --repo kubestellar/console`) so the cadence restarts now, not at the next cron slot.
3. Re-run the detection command above and confirm the workflow leaves the late list.
4. If the workflow was stopped long enough that its checks drifted
   (a route-smoke stopped for a week has a week of untested routes),
   consider a follow-up run of whatever the workflow gates before
   trusting green.

## The workflow half (landed)

The detector above is deliberately the tested half of a two-half
landing (the same shape as kubestellar/console-marketplace#1169 and
kubestellar/kubestellar-mcp#1432): the query and the output rendering
live in `scripts/scheduled_workflow_liveness.sh` with regression
coverage, while the orchestration — run on a schedule, file a
deduplicated issue on late output, watch itself — is workflow-file
territory. It landed as `.github/workflows/scheduled-workflow-liveness.yml`
(daily 09:26 UTC; the YAML this section carried while it was pending):

```yaml
name: Scheduled Workflow Liveness

on:
  schedule:
    # Daily at 09:26 UTC, offset from the 05:00-08:00 UTC nightly batch
    # (nightly-compliance 05:00, mission-control-kind-e2e 05:00, release
    # 05:00, nightly-dast 07:00, startup-smoke 07:00, auto-qa 07:17) so
    # the patrol does not contend with the same-window runners, and
    # before the ga4/weekly 09:00-09:17 batch.
    - cron: '26 9 * * *'
  workflow_dispatch:

permissions: read-all  # default read; writes scoped to job below

concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  liveness:
    permissions:
      actions: read   # needed: query this repository's workflow runs
      issues: write   # needed: comment on / open the late-tracking issue
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false

      - name: Check scheduled workflow liveness
        id: liveness
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          REPOSITORY: ${{ github.repository }}
          PATROL_RUN_URL: ${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}
        run: |
          LATE="$(bash scripts/scheduled_workflow_liveness.sh check)"
          if [ -n "$LATE" ]; then
            {
              printf '%s\n\n' "$LATE"
              printf 'Follow the [Scheduled Workflow Liveness runbook](https://github.com/%s/blob/main/docs/runbooks/scheduled-workflow-liveness.md): confirm the stop cause before re-enabling (a maintainer may have disabled the workflow deliberately), re-enable, trigger one run, re-check.\n\n' "$REPOSITORY"
              printf -- '---\n'
              printf '*This issue was automatically created by the scheduled-workflow liveness workflow.*\n'
            } > late-body.md
            echo "late=true" >> "$GITHUB_OUTPUT"
          else
            echo "late=false" >> "$GITHUB_OUTPUT"
          fi

      - name: Check for existing open issue
        if: steps.liveness.outputs.late == 'true'
        id: check
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: |
          TITLE="Scheduled workflows not running (liveness)"
          EXISTING=$(gh issue list --repo "$REPOSITORY" --state open \
            --label workflow-failure --search "in:title \"${TITLE}\"" \
            --json number,title \
            --jq ".[] | select(.title == \"${TITLE}\") | .number")
          if [ -n "$EXISTING" ]; then
            echo "exists=true" >> "$GITHUB_OUTPUT"
            echo "issue_number=$EXISTING" >> "$GITHUB_OUTPUT"
          else
            echo "exists=false" >> "$GITHUB_OUTPUT"
          fi

      - name: Comment on existing issue
        if: steps.check.outputs.exists == 'true'
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: gh issue comment "$ISSUE_NUMBER" --repo "$REPOSITORY" --body-file late-body.md

      - name: Open new issue
        if: steps.check.outputs.exists == 'false'
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: |
          gh label create "workflow-failure" --repo "$REPOSITORY" \
            --description "Automated: scheduled workflow failed" \
            --color "d93f0b" 2>/dev/null || true
          gh issue create --repo "$REPOSITORY" \
            --title "Scheduled workflows not running (liveness)" \
            --label "workflow-failure,bug" --body-file late-body.md
```

Design notes for the lane that lands it:

- **The patrol watches itself**: when the liveness workflow is the one
  that stopped, its own watch-table entry goes late from whatever run
  does execute — the same self-reference the
  console-marketplace patrol documents. A `workflow_run` arm could
  never do that for itself; a scheduled Actions-API query has no such
  constraint. Landing the workflow therefore requires adding its own
  line to the script's `WATCHED_SCHED` table in the same PR
  (`scheduled-workflow-liveness.yml:Scheduled Workflow Liveness:24:36`
  for the daily cadence above); the suite's completeness case enforces
  this automatically — a `schedule:`-bearing workflow file with no
  watch-table line fails `scripts/__tests__/scheduled-workflow-liveness.test.sh`.
- **Dedup by exact title** (`Scheduled workflows not running
  (liveness)`) with the `workflow-failure` label, the same shape
  `workflow-failure-issue.yml`'s check step uses, so a persistent
  outage comments on one issue instead of filing daily duplicates.
- **The workflow must not gate on `conclusion == 'failure'`**: late
  workflows are the script's output on a green exit code; the job's
  own failure (a failed query, exit 1) should NOT file a liveness
  issue — the script's stderr names the failure and the job goes red,
  which the ordinary workflow-failure catch-all can see if it is ever
  added to that watch list.

When this workflow landed, this runbook's Current Status section and
the not-landed sentence above were flipped in the same PR: the drift
suite (`scripts/__tests__/scheduled-workflow-liveness.test.sh`, case
16) enforces that, by design, so the runbook cannot keep claiming a
gap the workflow closed.

## The adoption-staleness arm (landed)

The patrol's job later gained a second watch, the publish-outcome half
of the adoption-metrics detector (issue #26170's workflow half,
delivered as issue #26227): the `Check adoption-metrics refresh PR
staleness` step runs `scripts/adoption_refresh_staleness.sh check`
(the same tested-script shape above) after the liveness check and
before the dedup steps, gated on its own `adoption_stale` output with
its own issue arm (`Adoption metrics refresh PR stalled`, the same
`select-tracker` dedup). The job's `permissions:` carries
`pull-requests: read` for the check's open-PR probe. The embedded YAML
block above predates the arm and shows the liveness half only;
`docs/runbooks/adoption-metrics-refresh.md` is the authoritative
runbook for the staleness class.

## Escalation

Sub-daily canaries (route-smoke, console-app-smoke, the perf gates,
upgrade-smoke, the macOS canary) going late is higher urgency than the
hygiene jobs: a missed regression window there can ship to users. The
alert layers themselves (workflow-failure-issue.yml's own trigger,
stuck-detection) going silent removes the failure-class coverage for
every other workflow — treat that as an alerting outage, not hygiene.

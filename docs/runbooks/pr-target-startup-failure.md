# pull_request_target Startup Failure Runbook

**Repository:** `kubestellar/console`
**Applies to:** every workflow that triggers on `pull_request_target`:
`.github/workflows/hold-issue-guard.yml`, `.github/workflows/forensics-on-fix.yml`,
`.github/workflows/tier-classifier.yml`, `.github/workflows/greetings.yml`,
`.github/workflows/hive-interactive.yml`, `.github/workflows/new-contributor-pr-gate.yml`,
`.github/workflows/pr-claude-notice.yml`, `.github/workflows/ai-fix.yml`,
`.github/workflows/copilot-automation.yml`

---

## Scope Note

This runbook covers the incident class where a `pull_request_target`-triggered
workflow run concludes `startup_failure`: the run is created, never starts a
single job (the run's `/jobs` returns `total_count: 0`), its logs endpoint
returns 404, and nothing about the repository's own files explains it. It is
NOT about a `pull_request_target` workflow failing a step — that is ordinary
CI triage, not this class.

## Current Status

**Ended 2026-12-09 ~15:30 UTC by owner action (org-wide Actions policy
fix); recorded 2026-12-10.** The burst ran from 2026-12-02 23:27:52 UTC
(first failure, Hold Issue Guard) to 2026-12-09 15:14:28 UTC (last
`startup_failure`, Hold Issue Guard run
[48333781976](https://github.com/kubestellar/console/actions/runs/48333781976));
the first post-fix `pull_request_target` run to create jobs and conclude
is Hold Issue Guard
[48336613649](https://github.com/kubestellar/console/actions/runs/48336613649)
at 15:27:52 UTC. Every `pull_request_target` run in this repository since
15:27:52 UTC 2026-12-09 has concluded `success` or `skipped` (verified
2026-12-10 through 01:45 UTC, 438 runs in the Dec-9 post-fix window alone).
The fix was the same repository Actions-policy change the owner applied
org-wide on 2026-12-09 ~15:38 UTC (each sibling repository's record names
its own policy id); nothing in this repository's files changed in either
the onset or the recovery window.

Final verified counts (2026-12-10 measurement, per-day `created=` whole-day
Actions API `total_count` queries, the method that reproduces the
patrol's own window counts; every count re-derived live):

| Day (UTC) | `startup_failure` runs | Per-day `Hold Issue Guard` |
|---|---|---|
| Dec 2 (post-onset) | 14 | 9 |
| Dec 3 | 1 | 1 |
| Dec 4 | 884 | 578 |
| Dec 5 | 513 | 324 |
| Dec 6 | 678 | 428 |
| Dec 7 | 903 | 505 |
| Dec 8 | 1074 | 662 |
| Dec 9 (to 15:14:28) | 368 | 246 |
| **Total** | **4435** | **2753** |

Dec 7 is the one day whose repo-wide count is not all
`pull_request_target`: its 903 `startup_failure` runs are 886 on
`pull_request_target` (reproduced exactly by a per-day hourly
`total_count` walk) plus 17 on other events, ordinary single-workflow
startup failures outside this runbook's class (CodeQL on `push`, Scanner
Merge Guardrails on `pull_request` and `check_suite`, and
issue-comment/issues automation). Three of those 17 sit inside the seven
named workflows' own per-workflow Dec-7 total of 889 (two Hive
Interactive on `issue_comment`, one Hold Issue Guard on `issues`), so
the seven named workflows' 889 is 886 `pull_request_target` plus those
3, and the remaining 14 non-`pull_request_target` runs that day belong
to workflows outside this runbook's Applies-to list. Per-workflow
totals across the whole burst (per-workflow `created=` queries): Hold
Issue Guard 2753, Tier Classifier 388, Bug Fix Forensics 286, Hive
Interactive 252, New Contributor PR Gate 250, Greetings 245, PR AI
Coding Notice 247.

Measurement caveats, for anyone refreshing these numbers: the runs-list
`total_count` is itself capped - a `status=startup_failure` query whose
true match count exceeds 2500 reports exactly 2500 (observed live: a
Dec-6..9 range whose per-day sum is 3023 reports 2500), and
the same query stops enumerating items after the first 1000 (page 11 of
`per_page=100` serves an empty page). Count per whole day, or per hour
when a day exceeds the cap, and cross-check the day sums against a
multi-day range under the cap; a whole-window query on this burst
(4435 true runs) reports 2500 on both counts. This is the same measured
API ceiling the patrol's own walk contracts around
(`ENUMERATION_ITEM_LIMIT`, the 1000-item enumeration cap), one tier up.

The last pre-onset `pull_request_target` success was 2026-12-02 05:03:34 UTC
(Hold Issue Guard). Human PRs were affected identically to bot PRs. The
same condition ran org-wide in every kubestellar repository
(kubestellar/docs, kubestellar/console-kb, kubestellar/kubestellar-mcp,
kubestellar/console-marketplace, kubestellar/homebrew-tap), each repo's
burst ending with the same 2026-12-09 owner policy fix. The root-cause
investigation stayed parked with the owner on #25210 for the whole
window (org-level Actions settings are not readable by this hive's
tokens); the fix that ended the burst came from that owner-side
investigation, not from any repository change.

### The 2026-12-10 patrol slot (expected first clean window)

The patrol's first post-fix run is the 2026-12-10 08:13 UTC slot. Its
26-hour lookback still holds the Dec-9 pre-fix runs (Dec-9 02:13 UTC
onward), so `run_count > 0` and the run comments on or files a tracker
under the stable title - that is the expected shape, a window artifact
of the 26-hour lookback, not a recurrence. The 2026-12-11 08:13 UTC slot
is the first whose lookback (Dec-10 06:13 UTC onward) contains no
pre-fix runs: it posts the clean-window all-clear on whatever tracker
the Dec-10 slot touched, and a maintainer closes that tracker on that
comment - the full close contract, exercised end to end for the first
time in this repository. Do not treat the Dec-10 slot's non-zero count
as a regression; treat a `startup_failure` run created after 2026-12-09
15:27:52 UTC as one.

**Resolved as predicted (recorded 2026-12-10).** The Dec-10 slot ran
[green](https://github.com/kubestellar/console/actions/runs/48504943860)
(08:28 UTC, run id 48504943860): its `PATROL_SUMMARY` reported
`{"status":"burst","run_count":"219","action":"issue"}` - the 219 runs
are all pre-fix (the window's oldest run is the last startup_failure
48333781976 at 2026-12-09 15:14:28 UTC; the lookback reached back to
Dec-9 06:13 UTC), and `action: issue` means the patrol found no open
tracker under the stable title (the burst ended before the patrol's
first scheduled run could file one) and opened
[#25661](https://github.com/kubestellar/console/issues/25661)
("Workflow failure: pull_request_target startup_failure burst") - the
first tracker this patrol has ever filed in this repository, carrying
the full 219-run table under the byte budget. Zero `startup_failure`
runs were created after the 2026-12-09 15:27:52 UTC boundary, so the
non-zero count is exactly the predicted lookback artifact, not a
recurrence. What remains for the close contract is only the Dec-11
08:13 UTC slot's clean-window all-clear comment on #25661 and the
maintainer's close on that evidence. (That endgame was superseded
four minutes after this section landed: the owner shut the tracker
ahead of any clean window - the subsection immediately below is the
record.)

### The owner's replay close of the first filed tracker (2026-12-10)

The "Resolved as predicted" paragraph above recorded its prediction
half as verified fact, and it still is: the filing arrived exactly as
predicted. But the endgame half - the Dec-11 all-clear comment and the
maintainer's close on that evidence - was already impossible when the
record merged, because the owner had shut the tracker four minutes
earlier. Both halves of the supersession are settled fact, recorded
here so the paragraph above cannot be read as an open expectation:

- **The filing (08:26-08:28Z).** Run
  [48504943860](https://github.com/kubestellar/console/actions/runs/48504943860)
  created 2026-12-10T08:28:34Z (the 08:13 cron slot plus the queue
  delay every patrol run shows), `PATROL_SUMMARY
  {"status":"burst","run_count":"219","action":"issue"}`: the 26-hour
  window's 219 in-class runs all pre-fix, created 2026-12-09T06:54:35Z
  through 15:14:28Z (the recorded recovery-boundary run 48333781976 is
  the newest row), on 15 branches, across 7 workflows (Hold Issue
  Guard 147, Tier Classifier 22, PR AI Coding Notice 11, Greetings 11,
  New Contributor PR Gate 10, Hive Interactive 10, Bug Fix Forensics
  8). With no open same-titled tracker (the burst had ended before the
  patrol's first scheduled run could file one), the "Open new issue"
  step fired: the tracker was created 08:28:52Z under the stable title
  with the full 219-run table under the byte budget, labeled
  `workflow-failure,bug`. This is the first tracker this patrol has
  ever filed in this repository.
- **The owner's close (14:34:50Z).** The tracker's only close arrived
  ~6 hours after the filing and ~18 hours before the earliest possible
  clean-window comment (the 2026-12-11 08:13 UTC slot): the owner shut
  it at 2026-12-10T14:34:50Z, `state_reason: not_planned`, with a
  14:34:41Z evidence comment ruling the filing **detector replay** -
  the event gate is already open (this repository's Actions policy id
  28092 allows `pull_request_target` for exactly its convenience
  workflows), current runs in the repository are healthy, and the
  detector's 26-hour lookback still held pre-policy runs, so the
  patrol re-filed the already-resolved root cause once. The same
  comment tracks the detector gap separately owner-side ("ignore runs
  older than the policy's activation, and dedupe against an existing
  open burst issue per repo"); no repository-side issue should re-file
  that gap. The close carried the same ruling applied org-wide within
  seven seconds (console-marketplace 14:34:52Z, console-kb 14:34:56Z,
  docs 14:34:57Z, homebrew-tap 14:35:00Z; the held-open mcp tracker
  alone stayed open), so the org-wide replay-close scope is itself a
  settled fact of the day.
- **What the close does to the recorded endgame.** The close contract
  this runbook records ("the burst clears and a patrol window reports
  a clean pass, with the all-clear comment as the evidence and the
  close a human act") is intact as policy; what is superseded is only
  the prediction that this repository's first filed tracker would ride
  it. There is no open tracker left to receive the Dec-11 slot's
  clean-window comment, and the clean-window step searches open issues
  only, so the all-clear-plus-maintainer-close sequence the "Resolved
  as predicted" paragraph names cannot happen for this tracker. The
  owner's evidence-backed close of a replay-filed tracker is a
  deliberate non-standard close - a legitimate disposition, the same
  ruling class the homebrew-tap runbook's fifth-day record established
  and four sibling repositories recorded the same day for their own
  trackers - not a contract breach and not a reopen trigger.
- **The expected shape from here.** The 2026-12-11 08:13 UTC slot is
  the first whose 26-hour lookback starts (2026-12-10T06:13:00Z)
  fully past the last in-class failure, so the expected
  `PATROL_SUMMARY` is
  `{"status":"pass","run_count":"0","action":"none"}`: the clean-window
  step's dedup search finds no open tracker, prints "No open burst
  tracker; nothing to resolve", and records `PATROL_ACTION=none` -
  green and silent, the first clean window in this patrol's history
  passing by design, not a defect. The cutoff fix that landed the same
  day (PR 25668) makes this doubly true: `list-runs` now drops runs
  created before the repository Actions policy's activation, so even a
  lookback that still reached pre-policy runs would read them as a
  clean window instead of re-filing. A fresh filing on that or any
  later slot would mean a NEW in-class run (a genuine recurrence: the
  cutoff filter now guarantees the filing's window holds post-policy
  runs), not replay; the response is the runbook's normal burst triage,
  not a comment citing the replay ruling.

### The 2026-12-11 slot: clean window, red job (the check-step env regression)

The window half of the prediction above arrived exactly: the Dec-11
slot ([run 48744897213](https://github.com/kubestellar/console/actions/runs/48744897213),
08:26:50 UTC) read `run_count 0` - the first patrol window in this
repository's history with zero in-class runs, the cutoff (PR 25668)
and the elapsed lookback both holding. The green-and-silent half did
not: the job concluded **failure** at the *Check for existing open
issue* step with `startup-failure-patrol.mjs: missing required env var
SEARCH_TITLE`, and the summary record logged `action: unknown` in
place of the predicted `none`. The
[auto-filed workflow-failure issue](https://github.com/kubestellar/console/issues/25697)
carries the full diagnosis; the shape in brief: the #25598 rewiring
replaced this step's inline dedup search with the tested
`select-tracker` mode but carried only `GH_TOKEN` and `REPOSITORY`
into the step's env block (the pre-rewiring inline code set the title
inside the run block), while the clean-window step later in the same
workflow did get the `SEARCH_TITLE` env line. The step runs
unconditionally on a successful list step, so every patrol run from
this one reds until the one-line env addition lands - and on a burst
window the failure is worse than a red job: `steps.check.outputs.exists`
stays unset, so both gated burst steps skip (comment needs
`exists == 'true'`, open needs `exists == 'false'`) and the patrol
would leave only its summary record - no comment, no filing, the
detection layer this runbook exists for going quiet on the exact class
it guards. On today's clean window with no open tracker the missed
consequence was only the red job and the skipped no-op resolution
step. The workflow fix is the one `SEARCH_TITLE` env line named in
issue #25697, landed by the workflows-capable scanner lane in the same
change that flipped the recorded constant; the pin that guards the
class - the select-tracker env walk in
`scripts/__tests__/startup-failure-patrol.core.test.mjs` - landed with
this record and holds the state in both directions: every
`select-tracker` step must keep its `SEARCH_TITLE` env (the check
step included, now that the env line is here), and the check step
must match the recorded `CHECK_STEP_HAS_SEARCH_TITLE` constant -
`true` since the workflow half landed - so neither half can drift
silently.

## Why This Class Is Dangerous

1. **The hold-label safety control is one of the dark workflows.** Hold Issue
   Guard is the mechanism that fails a PR which would auto-close a
   hold-labeled issue, and this repository's governance (see the hold-label
   rules in the repo-level agent policy) relies on it. While it
   `startup_failure`s on every PR event, the protection is simply not
   enforced: a PR closing a hold-labeled issue merges without the guard ever
   having run.
2. **The failures are invisible to every alert.** The
   `Open Issue on Workflow Failure` catch-all
   (`.github/workflows/workflow-failure-issue.yml`) gates on
   `conclusion == 'failure'` and its `workflow_run` watch list contains none
   of the `pull_request_target` workflow names — neither arm can see a
   `startup_failure`. The `Main Branch Broken` workflow watches
   `pull_request`-triggered gates, which stay green. Nothing files an issue;
   the only detection is an operator opening the Actions tab or querying the
   Actions API.
3. **Merges are not blocked.** `build-gate` and every `pull_request`-triggered
   check run on the same head SHAs in the same seconds and pass, so the
   outage persists while CI looks healthy from the PR view.

## Signature (how to recognize this class)

A run in this class has ALL of:

- `event: pull_request_target`
- `conclusion: startup_failure`, `status: completed`
- `total_count: 0` from `GET /repos/kubestellar/console/actions/runs/<id>/jobs`
- logs endpoint `GET .../runs/<id>/logs` returns 404 (no job ever started, so
  no logs exist)
- the SAME head SHA has `pull_request`-triggered workflows concluding
  `success` within the same seconds

The last point is the discriminator against a workflow-file defect: a parse
error in the file itself fails every event type, not just
`pull_request_target`. When `issues`- or `issue_comment`-triggered runs of the
same workflow files still start and conclude (even `skipped`, which is the
job-level `if` correctly not firing), the files are fine and the trigger-side
infrastructure is not.

## Detection

The scheduled Actions-API patrol is the automated detector (issue #25210,
landed 2026-12-08): `.github/workflows/startup-failure-patrol.yml` runs
daily at 08:13 UTC, queries the Actions API over a 26-hour lookback via
the regression-tested `scripts/startup-failure-patrol.mjs` (suite:
`scripts/__tests__/startup-failure-patrol.*.test.mjs`, four parts
wired into build-gate since the #25704 split), and files or comments
on one deduplicated burst-tracking
issue titled "Workflow failure: pull_request_target startup_failure
burst" (label `workflow-failure`). The CLI is a thin dispatch table
over mode-family modules under `scripts/lib/startup-failure-patrol-modes/`
(burst / dedup / stuck, issue #25830's entry-script split): a new mode
lands in its family module and registers in the one `PATROL_MODES`
array, not in a growing entry switch. The patrol's own
first scheduled run ([48261073240](https://github.com/kubestellar/console/actions/runs/48261073240),
2026-12-09 08:13 UTC) failed on exactly this runbook's own page-cap
contract: the Dec-8..9 window held 1082 in-class runs against the then
10-page x 100-run cap, so `list-runs` exited 1 rather than report a
truncated window - the red was the contract working, not the patrol
broken. The cap was raised to 30 pages and the over-ceiling slice walk
landed the same day, so the burst-size that red the first run is now
walkable (MAX_SLICES=24 slices x 30 pages x 100 runs = 72,000 runs
before the exhausted-slice contract fires). `list-runs` drops runs created
before the repository Actions policy that allows `pull_request_target`
was created (read from `repos/<owner>/<repo>/actions/policies`, falling
back to the `POLICY_CUTOFF` override and then a recorded activation
instant), so a resolved burst's pre-fix history can never count as
current evidence and re-file a settled issue (the 2026-12-10 re-filing of
five repositories, whose trackers the owner then shut as detector
replay - the Current Status subsection above is this repository's
record). On a clean window it posts the all-clear comment the
tracker's close condition waits for and closes the tracker, with that
comment recorded as the evidence. The search-then-reduce dedup block the five
alerting workflow sites pasted inline (this workflow's own two sites
included) is extracted once into a tested `select-tracker` mode
of the patrol script (issue #25598, the accepted
console-marketplace#1245 class) — a multi-match reduces to the oldest
open tracker and warns in the run log naming every match, and a dead
or unparseable dedup query exits 1 rather than reading as
no-open-issue. The mode is wired: every site the five-site census
named (workflow-failure-issue.yml's check, main-broken.yml's incident
check, scheduled-workflow-liveness.yml's liveness check, and both of
this patrol's sites) invokes `startup-failure-patrol.mjs
select-tracker` instead of the inline block, and the copy-identity
drift gate beside it (`scripts/check_workflow_inline_drift.py`,
warning-only) reports a new pasted copy as a `::warning::` in
build-gate. A failed query reds the patrol's own job rather than
reporting a false all-clear. A cap-exhausted walk (the 30-page x
100-run per-slice pagination cap cannot cover a slice) is also fatal,
never silent: the script compares the fetched total against the API's
own `total_count` for the same window query and exits 1 naming both
numbers (homebrew-tap #905's contract, the #25472 class's page-cap
variant), so re-run with a narrower `LOOKBACK_HOURS` or raise
`MAX_PAGES` after triage — while the cap is left as-is, treat the
burst as real and likely larger than the last filed issue says.
A window larger than the API's own enumeration ceiling needs the
slice walk: a status+created-filtered runs query stops serving items
after the first 1000 matched (page 11 of per_page=100 returns an
empty page while `total_count` still reports the whole window - the
first capped run, 2026-12-09, held 1082 in-window runs), so paging
deeper alone would silently under-report. The patrol reads the
whole-window `total_count` first and, above the ceiling, re-walks the
window as disjoint one-second-offset time slices (each slice gets its
own enumeration budget, the same shape `scripts/build-accm-history.mjs`
uses against the GitHub Search cap), verifying the slices' fetched
sum against the whole-window total before reporting; a shortfall or
an exhausted slice count (MAX_SLICES) stays fatal. The rendered
tracker body caps its run table at a byte budget under GitHub's
65,536-character limit, dropping the OLDEST rows first (the renderer
normalizes the walk output to globally newest-first, so the freshest
evidence is what survives) and stating the truncation in the body
itself.
The
same patrol shape runs in every sibling
repository (console-kb, homebrew-tap, console-marketplace,
kubestellar-mcp). Its own liveness is watched: the
`scheduled-workflow-liveness.yml` watch table carries
`startup-failure-patrol.yml`, so a patrol that stops triggering entirely
pages the liveness tracker. The gap recorded in
[`docs/SLO.md`](../SLO.md) is closed for this class.

For a manual check between patrol runs (or to triage a single run):

```bash
# Every pull_request_target run of the last day, newest first
gh api 'repos/kubestellar/console/actions/runs?per_page=100&created=><ISO timestamp>' \
  --paginate --jq '[.workflow_runs[] | select(.event == "pull_request_target")] |
  sort_by(.run_started_at) | reverse | .[] | "\(.run_started_at) \(.name) \(.conclusion)"'

# Confirm the zero-jobs signature on one run
gh api repos/kubestellar/console/actions/runs/<id>/jobs --jq '.total_count'
```

A single `startup_failure` is a transient; a streak across multiple PRs (or
worse, across sibling repositories) is this incident class. Cross-check at
least one sibling before escalating, since the org-wide correlation is the
strongest signal that the cause is not repo-local.

### A run that never starts (stuck `queued`)

The burst class above is a run that is created and *concludes*
`startup_failure`. Its shadow class is a run that is created and never
starts at all: it sits in `queued` forever with **zero jobs ever created**
(`GET .../runs/<id>/jobs` returns `total_count: 0`), no conclusion, and no
events — so every detector named in this runbook is blind to it.
`stuck-detection.yml` queries runs with `status == "in_progress"` older
than 6h (a never-started run has no `in_progress` run either), the
scheduled-workflow-liveness patrol reads each watched workflow's newest
run's `created_at` (a zombie `queued` run **updates** that timestamp, so a
workflow whose every run sticks `queued` reads as perfectly alive to the
liveness patrol), `list-runs` queries runs that *concluded*
`startup_failure`, and `workflow-failure-issue.yml` fires on a completed
run's failure conclusion. The worst case is a PR-gating workflow stuck
this way: the check sits `queued` on the PR forever with no failure to
alert on, silently blocking the merge.

**The sibling class: an `in_progress` run whose jobs all completed but
whose run record never concluded.** A run can also hang the other way:
its jobs finish (each `status: completed`) but the run record itself
stays `in_progress` forever — GitHub never emits the concluding
`workflow_run` event. The proven instance is the Label Helper zombie
[run 30165202220](https://github.com/kubestellar/console/actions/runs/30165202220):
`in_progress` since 2026-07-25T16:13:43Z while its only job
(`label-helper / label-helper`) completed `success` at 16:13:50Z the same
day. A zombie of this class never heals on its own, so the hourly
`stuck-detection.yml` patrol exits 1 on it every run and the
`workflow-failure-issue.yml` catch-all files a "Still failing" comment
per hour (tracker
[#26752](https://github.com/kubestellar/console/issues/26752)). Since
issue #26752's accepted direction, `stuck-detection.yml` self-heals this
class before alarming: for each stuck `in_progress` run it queries
`GET .../runs/<id>/jobs` and requires **every** job `status ==
"completed"` (the #25788 class guard inverted for this family — a run
with any job still pending or in_progress is a genuinely running run and
is reported, never cancelled), then cancels the zombie through the job's
own `GITHUB_TOKEN` (`actions: write` on the job, the scope agent tokens
are denied — the same #25755 shape the stuck-queued-cancel sweep uses:
the automation that detects the zombie is the one identity that can
clear it). After the sweep it re-measures and the re-measure, not the
cancel outcome, decides the exit: an accepted-but-asynchronous cancel or
a refused one (the 409 terminal-residue class, #25804) still alarms when
the run remains `in_progress`, so the alarm contract is unchanged. A
zombie the endpoint refuses to move still needs the owner-only manual
cancel: `gh run cancel <run-id> -R kubestellar/console`.

This repository carries **35 such runs** (issue
[#25720](https://github.com/kubestellar/console/issues/25720); measured
live 2026-12-11): 3 from 2026-03-05, 20 from a single 2026-05-15
07:45–08:06 UTC event burst, 5 more from 2026-08-19 / 2026-09-13 /
2026-10-07 — including both GA4 Error Monitor zombies issue #24111
named, whose `cancel-in-progress` fix (PR #24112) can only stop *future*
runs from piling up and cannot cancel what already exists — and 7 from
the same 2026-12-07 19:28–19:30 UTC event window whose `startup_failure`
burst the Current Status section documents. This repository's queue
latency is ~0s on every run that starts, so a run still `queued` hours
after creation is stuck, not delayed.

The tested script half is landed: the `stuck-queued-count` mode of
`scripts/startup-failure-patrol.mjs` (the port of kubestellar-mcp's
#1552, landed there for the same class) counts the repository's runs
still `queued` older than `STUCK_THRESHOLD_HOURS` (default 6h) over a
server-side `created=*..<before>` window — reading the Actions API's
server-computed `total_count` so a fetched-page cap can never
undercount it — prints one `run_count=<N>` line plus the status
vocabulary line (`clean` / `stuck` / `query_error`), exits 0 whether
the count is zero or non-zero (a non-zero count is the detected state —
the alarm branch belongs to the caller), and exits 1 on a failed or
unparsable query or a malformed threshold so a dead query can never
read as a clean window. The workflow half is wired too: the patrol's
"Check for stuck queued runs" step
(`.github/workflows/startup-failure-patrol.yml`, issue
[#25732](https://github.com/kubestellar/console/issues/25732)) runs the
mode on every scheduled patrol and files or comments on a deduplicated
`workflow-failure` tracker when the count is non-zero, reds the job on
a dead query, and exits clean on zero. The manual backstop remains the
by-hand count:

```bash
REPOSITORY=kubestellar/console node scripts/startup-failure-patrol.mjs stuck-queued-count
```

A non-zero count is the alarm. The patrol's stuck step now also
carries the self-heal half (issue
[#25755](https://github.com/kubestellar/console/issues/25755), the
owner-approved direction): before filing, it runs the
`stuck-queued-cancel` mode of `scripts/startup-failure-patrol.mjs`,
which cancels every run in the SAME server-side window through the
repository's own `GITHUB_TOKEN` (the patrol job holds
`actions: write`, a scope agent tokens are denied — the automation
that detects the zombie is the one identity that can also clear it).
The sweep is idempotent on 404 (a gone run counts as done) and
bounded per run (`STUCK_CANCEL_MAX_PAGES`, default 10 pages at 100
runs per page), so a partial sweep converges on later patrol runs;
the step re-measures after the sweep and only files the tracker when
runs remain queued. A **409 is not "already cancelled"**: the first
armed sweep (2026-12-13, run
[49086980681](https://github.com/kubestellar/console/actions/runs/49086980681),
tracker [#25804](https://github.com/kubestellar/console/issues/25804))
answered 409 on all 35 zombies minutes after its own first-ever
cancel attempts — no other identity could have cancelled them first
(agent tokens get 403 on the endpoint, and no earlier patrol run was
armed) — and all 35 still read `queued` with unchanged `updated_at`
an hour later. A 409 on a run the server still lists `queued` is
**terminal residue**: a zombie whose queued record the platform
cannot transition, which the cancel endpoint refuses to move. The
mode counts these on their own `refused=<run-id>` lines and
`refused_count=<N>` leg (never as `cancelled_count`, the
self-contradiction the first sweep's tracker body carried), and
refused residue does not exit the mode non-zero — the re-measure is
the caller's alarm. **The manual cancel fallback cannot clear
refused residue either**: the same 409 comes back for a human's
cancel as for the sweep's, so this cohort clears only by GitHub-side
expiry or a support request. It is still worth one manual attempt
before concluding refusal (the 2026-12-13 cohort was verified only
through the patrol's own token); anything the sweep could not clear
for a different reason (a `GITHUB_TOKEN` permission change shows as
403s, not 409s) still needs the manual cancel from the Actions UI or
`gh api -X POST repos/kubestellar/console/actions/runs/<run-id>/cancel`
(a maintainer step), and a cancellable backlog can be cleared in
one pass:

```bash
gh api "repos/kubestellar/console/actions/runs?status=queued&per_page=100" \
  --jq '.workflow_runs[].id' \
  | xargs -I{} gh api -X POST repos/kubestellar/console/actions/runs/{}/cancel
```

**The sweep applies the class signature before each cancel (issue
[#25788](https://github.com/kubestellar/console/issues/25788)).** The
age window alone cannot see jobs, so the `stuck-queued-cancel` sweep
queries `GET .../runs/<id>/jobs?per_page=1` before each cancel POST and
requires `total_count == 0` (the same zero-jobs signature that defines
this class everywhere else in this runbook): a queued run **with jobs**
is a runner-capacity wait (a deploy held for a busy `[self-hosted, kc,
openshift]` runner pool), not a zombie of this class. The sweep skips it
(`skipped=<id> jobs=<n>` in the sweep's output) without cancelling, and
the skip stays `queued`, so the re-measure still counts it. A responder
following the manual fallback above must apply the same signature:
confirm `gh api repos/kubestellar/console/actions/runs/<run-id>/jobs
--jq '.total_count'` returns 0 before cancelling by hand; a run that
stays queued with jobs needs a free runner (a capacity problem), not a
cancel. A jobs query that fails or answers something unparsable counts
as a sweep failure and reds the patrol run: an unmeasured run is never
cancelled.

**The re-measure classifies residue by the sweep's own convergent
semantics (issue
[#25756](https://github.com/kubestellar/console/issues/25756)).** The
cancel POST is asynchronous on GitHub's side: a run keeps
`status=queued` until the cancel *lands*, and for runs that never
started (zero jobs) the transition can take arbitrarily long or never
complete — the run sits in a terminal-but-immutable state the list
endpoint keeps reporting as `queued`. Measured live 2026-12-13 (run
[49086980681](https://github.com/kubestellar/console/actions/runs/49086980681)):
all 35 zombies answered `409 already cancelled` on every sweep
attempt yet still read `status=queued` in the API, so the original
re-measure (`stuck-queued-count`, which trusts the list endpoint's
status field) re-read the pre-transition state by construction and
filed a self-contradictory tracker body daily ("cancelled 35 of them
and 35 remain queued") with no end state. The re-measure is now the
`stuck-queued-residue-count` mode of
`scripts/startup-failure-patrol.mjs`: it reads the SAME server-side
window but classifies each run individually — a run with **zero jobs
plus a 409/404 answer on the cancel endpoint is resolved residue**
(exactly what the sweep's idempotence rail counts as done), a run
**with jobs** counts as remaining (the runner-capacity wait the
manual fallback below addresses, #25788), and anything else (a live
cancel path, or a dead per-run query) also counts as remaining, so
the alarm contract is unchanged for anything the sweep could not
clear and a dead re-measure can never read as a resolved window. A
sweep that delivered every cancel therefore reads the window
resolved and the patrol exits green; the tracker only fires for runs
that genuinely still need action.

The scheduled canary step landed with issue
[#25732](https://github.com/kubestellar/console/issues/25732): the
patrol's "Check for stuck queued runs" step runs the mode daily,
deduplicates onto the stable tracker title, and reds the patrol job on
a detected window (exit 1 after commenting or filing), so the class
now has an automated detector. This section and the mode remain the
record of the contract.

**The outcome record carries every arm's legs.** One patrol run
measures three windows — the burst window (`list-runs`), this stuck
window, and the event-caller window — and the `PATROL_SUMMARY` line
and the step-summary table the run leaves behind must show all three,
or a detected stuck or event-caller window reads as a passing patrol
in the one grep-able line a log pipeline or incident timeline can
find. Since the stuck legs landed (issue
[#25736](https://github.com/kubestellar/console/issues/25736)) the
record reads
`{"status":"<burst>","run_count":"<burst>","stuck_status":"<clean|stuck|query_error|unknown>","stuck_run_count":"<N|unknown>","lookback_hours":26,"action":"<...>","stuck_action":"<none|issue|comment|cancel_clean|unknown>","event_caller_status":"<clean|detected|query_error|unknown>","event_caller_run_count":"<N|unknown>","event_caller_action":"<none|issue|comment|cancel_clean|unknown>"}`:
the three event-caller legs (issue
[#26039](https://github.com/kubestellar/console/issues/26039)) follow
the stuck legs the way the stuck legs follow the burst legs, each
arm's action beside that arm's own measurements:
`stuck_status: stuck` with a non-zero `stuck_run_count` marks the
detected incident (level `info`, the same encoding a detected burst
carries); `stuck_status: query_error` sets the record's level to
`error` and exits the summary step 1 (the dead-query polarity: the
stuck step already red its own exit, and the `if: always()` summary
step must not wash that red out); `unknown` on either leg means no
stuck measurement was bound in that run's wiring — never a clean
window, the same absent-measurement polarity `run_count`'s literal
`unknown` carries. The event-caller legs read the same way
(`event_caller_status: detected` with a non-zero
`event_caller_run_count` is the incident marker;
`event_caller_status: query_error` reds the summary step the same
way). Reading the record: a green patrol job with
`stuck_status: stuck` is the patrol working (the tracker it filed or
commented on is the alarm); a red one is either a dead query on any
leg (`status: query_error`, `stuck_status: query_error` or
`event_caller_status: query_error`) or the stuck or event-caller
step's own alarm exit after filing.

**Each arm's action is its own leg.** The record's `action` names what
the *burst* arm's steps did (`comment`, `issue`, `clean_window`,
`none`); it cannot name the stuck arm's filing, because only the burst
steps write it — the run that filed the stuck tracker
[#25755](https://github.com/kubestellar/console/issues/25755) recorded
`action: "none"` (issue
[#25766](https://github.com/kubestellar/console/issues/25766)).
`stuck_action` names what the stuck arm's own branch did, with the
vocabulary `none` (a clean count — measured and did nothing), `issue`
(filed the tracker), `comment` (commented on it) and `cancel_clean`
(the self-heal sweep cleared every zombie — an accepted cancel the
re-measure confirmed gone, which 409-refused residue can never
produce). It is written beside the
measurements on every exit path, so it survives the alarm exit that
follows a filing. `stuck_action: unknown` means no stuck action was
bound in that run's wiring — never `none` — so an absent binding
cannot read as a measured did-nothing, the same absent-measurement
polarity the other stuck legs carry. `event_caller_action` names what
the event-caller arm's own branch did, with the same vocabulary
(`none`, `issue`, `comment`, `cancel_clean`, `unknown`; issue
[#26039](https://github.com/kubestellar/console/issues/26039) —
`cancel_clean` is reserved vocabulary, an arm that cleared the window
itself so the alarm branch never ran, which no event-caller wiring
produces today) and the same absent-measurement polarity.

**How to read the pair, not just the word**:: `stuck_action` is
coherent with `stuck_status` by construction — the workflow writes
the action on the exit path its own measurement selected — so the
`patrol-summary` mode now *rejects* an incoherent binding instead of
emitting it: a `stuck` window requires a filing or sweeping action
(never `none`), a `clean` window only carries `none`, `cancel_clean`
or `unknown`, a `query_error` requires the literal `unknown`, and a
bound `STUCK_RUN_COUNT` with an unknown status is refused (the count
is the measurement the status summarizes; bind both or neither).
The burst pair carries the same rule: a `burst` `PATROL_STATUS`
requires a filing `PATROL_ACTION`, a `pass` cannot carry `issue`, and
`PATROL_ACTION` itself is validated against its vocabulary
(`none|issue|comment|clean_window|unknown`). The event-caller pair
carries it too (issue
[#26039](https://github.com/kubestellar/console/issues/26039)): a
`detected` `EVENT_CALLER_STATUS` requires a filing
`EVENT_CALLER_ACTION` (never `none`), a `clean` window only carries
`none` or `unknown`, a `query_error` requires the literal `unknown`,
and a bound `EVENT_CALLER_RUN_COUNT` with an unknown status is
refused. If a record shows an
incoherent pair, the wiring that produced it is broken — do not
treat it as a measurement.

### Event-triggered reusable callers (the seven-file class)

The burst class above is `pull_request_target`-triggered. Its second
shadow class is the seven **event-triggered workflows that delegate
their entire job body to a `kubestellar/infra` reusable at a pinned
SHA** — `add-help-wanted.yml` ("Add Help Wanted Label",
`issues: labeled`), `ai-fix.yml` ("AI Fix with Copilot", `issues:
labeled` plus `pull_request_target: opened` and `workflow_dispatch`),
`assignment-helper.yml` ("Assignment Helper",
`issue_comment: created`), `copilot-dco.yml` ("Copilot DCO",
`pull_request`), `feedback.yml` ("Feedback Wanted",
`pull_request: closed`), `greetings.yml` ("Greetings", `issues:
opened, reopened` plus `pull_request_target: opened, reopened`) and
`label-helper.yml` ("Label Helper",
`issue_comment: created`).

The class boundary keys on the **event**, not the whole trigger set
(issue #26123, the rule both merged sibling ports carry): a workflow
is excluded only when `pull_request_target` is its SOLE event
trigger, because the burst projection's server-side event filter
covers a dual-trigger workflow's `pull_request_target` runs only -
its `issues`-event runs are dropped by that same filter exactly like
a pure event caller's. `greetings.yml` and `ai-fix.yml` fire on
`issues` events and delegate to the same pinned infra SHA the five
original members carry, so their `issues`-event runs were uncounted
until the #26123 widening; `copilot-automation.yml`
(`pull_request_target` plus `workflow_dispatch`, no class event)
stays out exactly as before. When one of the members cannot even
start (a stale
infra pin, a callee contract change, a permissions reshape that blocks
the reusable call), every triggering event produces a run that
concludes `startup_failure` with zero jobs — and **no detector in
this repository can see it**:

- `workflow-failure-issue.yml`'s watch list cannot carry them for
  startup failures at all: GitHub never dispatches a
  `workflow_run`-triggered run for a source run that concluded
  `startup_failure` (the console-kb#3980 proof the burst class
  already cites), so a watch-list addition is dead on arrival for
  this conclusion;
- `list-runs` (this patrol's own burst mode) filters to the
  `pull_request_target` event by design — an `issues`,
  `issue_comment` or `pull_request` startup_failure is dropped from
  the TSV before the alarm branch ever sees it;
- the scheduled-workflow-liveness table watches `schedule:`-bearing
  files only — an event-triggered workflow has no cadence to go
  stale against;
- the stuck-queued window holds runs that never *concluded* — a
  `startup_failure` run has concluded, so it is not in that window
  either.

**Two confirmed multi-day instances in this repository**, both ended
by manual filing, not by any detector:

1. **2026-06-10 19:59 UTC through 2026-06-11 22:28 UTC** (~700
   `label-helper.yml` runs): the workflow-level
   `permissions: read-all` shape blocked the reusable call on every
   `issue_comment` trigger (issue
   [#17739](https://github.com/kubestellar/console/issues/17739),
   filed 2026-06-11 20:59 UTC — **1.83 days** after the first failed
   run, by a chance CI audit; fix PR
   [#17729](https://github.com/kubestellar/console/pull/17729)
   merged 20:47 UTC, last failure 34 minutes later).
2. **2026-07-02 19:58 UTC through 2026-07-05 01:06 UTC** (88
   `feedback.yml` + 39 `label-helper.yml` runs): the sec-check
   commit applied `permissions: read-all` to the reusable callers
   again (issue
   [#20190](https://github.com/kubestellar/console/issues/20190),
   filed 2026-07-03 04:50 UTC — 0.41 days in, again a chance audit;
   the window ran **2.3 more days after the finding was filed**).
   The 2026-12-07 19:28–19:32 UTC singles on `assignment-helper`,
   `label-helper` and `add-help-wanted` rode the same minutes as the
   org burst's tail.

The failure mode is structural: all seven files are near-identical
across the kubestellar repos (console-kb tracks the same class as
[#4311](https://github.com/kubestellar/console-kb/issues/4311), and
the identical boundary gap was fixed in kubestellar-mcp #1716 and
console-marketplace #1440), so a
future pin bump, a callee contract change, or another permissions
reshape lands each file back in the June/July shape — green in the
Actions tab's default view (old runs pushed off page one by newer
triggers), silent everywhere else. The #26123 widening's own
motivating record: four Greetings `issues`-event `startup_failure`
runs (2026-06-30 05:12Z through 2026-07-01 21:59Z, each verified
zero-jobs from the jobs API) rode the same June-30..July-3 window and
sat uncounted by the five-member table.

The tested script half is landed (issue
[#26039](https://github.com/kubestellar/console/issues/26039),
widened to seven members by
[#26123](https://github.com/kubestellar/console/issues/26123)): the
`event-caller-failure-count` mode of
`scripts/startup-failure-patrol.mjs` counts the watch table's seven
workflows' runs that concluded `startup_failure` in a 26-hour window
(`EVENT_CALLER_WINDOW_HOURS`, overridable), querying the
repository-wide runs endpoint with the status and BOTH window bounds
stated server-side (`created=<since>..<until>`, the upper bound the
walk's own clock — an open-ended page would serve the repository's
newest matching runs, not the window's) and the watch-table name
filter riding the `--jq` projection — the same split the burst
mode's `RUNS_JQ` established.
The walk pages on each page's RAW run count (a full mixed page is the
incident shape — the June window interleaved Label Helper with
Greetings runs), stops on the first partial page, and a
page-cap-exhausted walk is FATAL (a truncated window must never read
as a clean one). It prints `run_count=<N>` and
`status=<clean|detected|query_error>`; a non-zero count is the
DETECTED state and still exits 0 (the alarm branch belongs to the
caller), and a failed or unparsable query or a malformed window exits
1 with NO count line, so a dead query can never read as a clean
window. The watch table (`EVENT_CALLER_WATCH_TABLE`) is enumerated in
the lib and pinned both directions by the drift suite: a deleted
workflow file leaves a stale entry (fails), and an eighth
event-triggered infra caller lands un-enumerated (fails). The drift
suite's exclusion keys on the event (a workflow is excluded only when
`pull_request_target` is its sole event trigger), and the two
dual-trigger members (`greetings.yml`, `ai-fix.yml`) are pinned in
the table against a re-application of the old file-scoped exclusion.

**The workflow half is wired** — `startup-failure-patrol.yml` carries
a "Check for event-caller startup failures" step (issue #26039) that
reads the count, dedups against the stable title
`Workflow failure: event-triggered workflow failing at startup` (the
same select-tracker shape the stuck step carries), files or comments on
a detected window, and exits 1 so the patrol run reds; the
`patrol-summary` record carries the window's
`event_caller_status`/`event_caller_run_count`/`event_caller_action`
legs with the same absent-measurement polarity the stuck legs carry
(unknown, never clean/0/none). The by-hand form stays as the
backstop for a responder who wants the count between patrol slots:

```bash
REPOSITORY=kubestellar/console node scripts/startup-failure-patrol.mjs event-caller-failure-count
```

A non-zero count is the alarm. The manual triage shape is the
runbook's own: confirm the zero-jobs signature on one run
(`gh api repos/kubestellar/console/actions/runs/<run-id>/jobs
--jq '.total_count'` returns 0), diff the workflow file's `uses:` pin
against the infra repository's current ref, and check the workflow's
`permissions:` block against the callee's needs before editing — the
two recorded instances were both permissions reshapes, not pin drift.

## Triage

1. **Do not edit any workflow file in response to the burst.** The affected
   files run fine on other triggers and were unchanged at onset; churning them
   adds a second, real breakage on top of a platform-side one.
2. Confirm the signature above (zero jobs, 404 logs, green `pull_request`
   runs on the same head).
3. Check siblings: the same `gh api` query against
   `kubestellar/console-kb`, `kubestellar/docs`,
   `kubestellar/kubestellar-mcp`, `kubestellar/console-marketplace`,
   `kubestellar/homebrew-tap`. If they fail identically in the same window,
   the cause is org-level or platform-level, not this repository's.
4. The root-cause investigation (org Actions settings, rulesets, GitHub
   support) is owner-only; it is parked on #25210 with the maintainer options
   already laid out.

## Recovery

This class has historically self-recovered (the 2026-11-09 and early
2026-12-04 bursts in kubestellar/console-kb did; this incident passed the
3.5-day mark on 2026-12-06 without recovering, so "wait it out" stopped
being a strategy - the Dec-4 30-hour precedent is not an upper bound). The
2026-12-02..09 incident in this repository did NOT self-recover: it ended
only when the owner applied an org-wide Actions policy fix on 2026-12-09
~15:38 UTC (see Current Status), after 6.7 days and 4435 failed runs.
When runs start creating jobs again:

1. Verify the next `pull_request_target` run on a real PR concludes with jobs
   (any conclusion with `total_count > 0` means the class is over).
2. Re-check Hold Issue Guard specifically: if any PR merged while the guard
   was dark that closed a hold-labeled issue, audit
   `gh pr list --state merged --limit <n>` for the outage window against
   open hold-labeled issues and reopen anything wrongly closed.
3. Record the clear time (first green `pull_request_target` run) in this
   runbook's Current Status and in the SLO gap entry, so the outage window is
   bounded in the record.

The 2026-12-09 recovery ran all three steps: step 1 held (first post-fix
run 48336613649 at 15:27:52 UTC created jobs and concluded `success`);
step 2's merged-PR audit against hold-labeled issues found no wrongly
closed hold issue in the outage window (the hold-guard PRs that merged
while the guard was dark are the ones the hold-label rules kept out of
auto-close; the two merge waves in the window, 2026-12-05 and 2026-12-08,
carry no hold-labeled issue closures); step 3 is this section and the SLO
entry's bounded-window sentence.

## Why No Alert Exists (and what would not work)

Two proposed remedies are provably dead and must not be re-attempted without
new evidence:

1. **A `workflow_run`-triggered `startup_failure` arm** (watch-list addition
   plus a `conclusion == 'startup_failure'` gate, as specified on #25210
   Part 1): kubestellar/console-kb#3980 demonstrated with live post-merge
   data (22 exposures of the landed arm, 81 downstream alert runs, zero
   issues filed) that GitHub never dispatches a `workflow_run`-triggered run
   for a source run that concluded `startup_failure`. The arm landed in
   console-kb on 2026-12-04 and 98 of 98 `startup_failure` source
   completions that day still produced zero alert runs — re-verified live.
   The #25210 Part 1 spec therefore cannot work as written and should not be
   applied to this repository's `workflow-failure-issue.yml` without that
   constraint being addressed first.
2. **Watching the `pull_request`-triggered checks**: they stay green by
   definition of the class.

The only viable detector demonstrated is a
scheduled Actions-API patrol (a cron workflow that lists recent
`pull_request_target` runs and files an issue when it sees a streak of
`startup_failure` with zero jobs), specified in
kubestellar/console-kb#3980 and kubestellar/homebrew-tap#817 —
and landed in this repository as `.github/workflows/startup-failure-patrol.yml`
(issue #25210, 2026-12-08).

## Escalation

- Streak under 1 hour, this repo only: monitor; historical bursts
  self-recovered.
- Streak over 2 hours, or present in siblings: comment on #25210 so the
  owner's option A (org-level investigation) has the current data.
- Hold Issue Guard dark for more than a few hours while hold-labeled issues
  have open PRs referencing them: flag it in the #25210 thread — the safety
  control being down is a governance risk, not just a convenience loss.

## Recording the Incident

Use the [postmortem issue template](../../.github/ISSUE_TEMPLATE/postmortem.yaml)
once the burst clears: onset and clear times, per-workflow run counts, the
sibling correlation table, and which PRs merged with the hold guard dark.

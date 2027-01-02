# Nightly Results Tracking — Silently Stopped Runbook

**Repository:** `kubestellar/console`
**Applies to:** `.github/workflows/nightly-test-suite.yml` (`Commit results to
repo`, `Generate comparison report`, `Fail on regression` steps),
`scripts/nightly-compare.sh`, `scripts/nightly-health-dashboard.sh`,
`scripts/nightly-weekly-summary.sh`, `test-results/nightly/`

---

## Symptom

The nightly test suite keeps running and keeps posting result comments on the
results tracker (#24312), but one or more of these holds:

- Every comment's "Comparison with previous run" names a date far in the past
  (during the 2026-06-13..12-19 incident: `2026-06-12T08:05:45Z`, in all 67
  comments between Oct 14 and Dec 19).
- `scripts/nightly-health-dashboard.sh` reports a `latest.date` months old,
  with trend/flaky stats frozen.
- `test-results/nightly/` on `main` has no file newer than some fixed date.
- The weekly summaries under `test-results/nightly/weekly-summaries/` stop at
  an old week.
- The nightly run is green and its log shows the dated branch pushed
  (`* [new branch] HEAD -> nightly-results/DATE`), but no
  `chore: nightly test results for DATE` PR is open - the create arm's
  abort (below).
- A `Nightly regression: unit-test` issue is open, but its body names no
  failing test: the "Log tail" block shows only passing output and ends
  with a green vitest summary (`Tests  N passed (N)`) - the green-tail
  shape (issue #26887). The failing test names belong in the body's
  "Failing tests" section; the section's absence means the extraction
  step regressed.

## Root Cause (the 190-day incident, issue #26152)

`test-results/.gitignore` carried the pattern `*` (landed by #18007 on
2026-06-12 to keep the per-suite report/summary files out of git). That
pattern also ignored `test-results/nightly/DATE.json` — the one path the
nightly workflow's `Commit results to repo` step adds and pushes. The
sequence that made it invisible:

1. The `Run full test suite` step writes `test-results/nightly/DATE.json`
   (copied from `/tmp/all-tests-report.json`) — the file exists in the work
   tree.
2. `Commit results to repo` runs `git clean -fd` before its pull (resetting
   untracked files), then re-copies the JSON, then
   `git add "${RESULTS_DIR}/${DATE}.json" 2>/dev/null || true`. The add of an
   ignored path is a no-op that the `2>/dev/null || true` swallows; `git
   commit` finds nothing ("No changes to commit"); `git push` reports
   "Everything up-to-date"; **the step is green**.
3. Every consumer reads the results directory from the checkout (tracked
   files only), so `nightly-compare.sh` picks `PREV_FILE` = the newest
   tracked JSON (2026-06-12.json, forever), the health dashboard and weekly
   summary compute from June data, and the `Fail on regression` gate compares
   today's suites against the June 12 baseline — a suite already failing on
   June 12 can never register as a new regression, and any suite that passed
   then registers as a regression no matter how long it has actually been red.

The fix (narrowing the ignore to un-ignore `nightly/*.json`,
`nightly/README.md`, and `nightly/weekly-summaries/` by name) landed with
issue #26152. Tests 11-12 of `scripts/__tests__/nightly-compare.test.sh`
(the suite the pre-merge gate already runs) fail any PR that re-broadens
the pattern: they evaluate the tracked patterns with `git check-ignore`
inside a scratch clone and assert the nightly paths stay trackable while
the per-suite output stays ignored.

### The create arm's head resolution (issue #26285, fixed Dec 21 2026)

The PR-publish path that replaced the protected-main rejection landed
Dec 20 (#26226) and aborted on its first live firing: the Dec 21 nightly
(run 50739774898, conclusion `success`) minted the dated-JSON commit,
pushed the branch `nightly-results/2026-12-21`, and then died at gh's
head-resolution refusal (the branch-needs-pushing abort), with the
step's `::warning::Failed to open results PR` fallback swallowing it -
green run, branch pushed, no PR open. The abort's exact wording is
quoted in issue #26285; this runbook deliberately does not repeat it,
because test 14 of `scripts/__tests__/nightly-compare.test.sh` reads its
presence here as "the create arm still aborts" and forces it out the
moment the workflow checks out its dated branch or passes `--head`.

The mechanism was structural, not intermittent: `actions/checkout` leaves
the runner on local `main` (`git checkout --progress --force -B main
refs/remotes/origin/main`), the step committed ON `main`, pushed
`HEAD:nightly-results/DATE` so the ref existed on the remote while the
local branch name stayed `main` ahead of its upstream, and then called
`gh pr create` with no `--head`. gh resolves the head from the current
branch when `--head` is absent, so it saw `main` holding the unpushed
dated commit and refused; the `|| echo "::warning::"` fallback swallowed
the abort and the run was green with the branch pushed and no PR open.

The fix (the workflows half of #26285) checks out the dated branch with
`git checkout -b "$BRANCH"` before the commit, pushes it by name, and
passes `--head "$BRANCH"` to `gh pr create` - the same shape the two
PR-publish siblings (`adoption-metrics-ga4.yml`,
`changelog-fragment-fold.yml`) already use. A second defect in the same
step was fixed with it: the commit message's `[skip ci]` trailer was
dropped, because the marker skips workflow runs for `pull_request`
events too and a results PR carrying it would never get the
`pull_request`-triggered `build-gate` that branch protection requires.
The `|| echo "::warning::"` fallback around `gh pr create` was also
removed: a results PR that cannot be opened must redden the run, since
every other detector (the failure issue on `conclusion == 'failure'`,
the liveness patrol on the trigger) is blind to the publish outcome.
The both-directions pin that forced this flip is test 14 of
`scripts/__tests__/nightly-compare.test.sh`.

## Detecting a Failure (manual check)

The one-command freshness probe — newest tracked results file vs today:

```bash
git ls-tree origin/main --name-only test-results/nightly/ \
  | grep -E '[0-9]{4}-[0-9]{2}-[0-9]{2}\.json$' | sort | tail -1
```

If that date is more than one day behind (allow the run's 06:02 UTC schedule
and its ~90-minute duration), the pipeline is dropping results again.

The tracker-level tell: the newest comment on #24312 opening with
"Comparison with previous run (OLD-DATE)" where OLD-DATE is not yesterday.

## Recovery

1. **Stop the drop**: check `git check-ignore test-results/nightly/probe.json`
   from a clean checkout — if it prints a matching pattern, the ignore
   regressed; restore the pattern set from the #26152 fix (the drift suite
   pins it).
2. **Check the workflow path**: the `Commit results to repo` step must still
   `git add "${RESULTS_DIR}/${DATE}.json"` and the `Generate comparison
   report` step must still pass `"$RESULTS_DIR"` to
   `scripts/nightly-compare.sh` (both pinned by the drift suite).
3. **Backfill is NOT possible**: the per-day JSONs exist only in the run
   artifacts (`nightly-test-logs-DATE.zip`, 30-day retention) and in the
   posted comments on #24312. The gap days stay missing; the consumers
   re-baseline on the next successful run's file. Do not hand-craft JSONs to
   fill the gap — the trend math reads timestamps from the files themselves.
4. Verify on the next scheduled run: a `chore: nightly test results for
   DATE` results PR (branch `nightly-results/DATE`) opened or force-pushed
   by the run, its required `build-gate` green, and — once Tide (or a
   maintainer) merges it — the dated JSON on `main` plus the tracker
   comment's comparison line naming the previous day. The workflow
   publishes through a PR rather than a direct push because `main`
   requires the `build-gate` check on every direct push (the Dec 20 2026
   rejection, issue #26208) — the same PR-publish shape
   adoption-metrics (#25880) and the changelog fold (#25886) already use.
   A results PR that sits open past the next night is the stall signal:
   the next run reuses and force-pushes its branch, so data never gaps,
   but the merge not landing means the tracked directory (and
   `PREV_FILE`) stays behind — check the PR's checks, not the workflow
   run, which exits green once the PR is open. Since the #26285 fix, a
   run that cannot open its results PR fails loudly instead of exiting
   green: the `gh pr create` call has no warning fallback, so the run
   log's conclusion is itself the publish-outcome signal (the
   PR-never-opens case the Dec 21 abort made possible now reddens the
   run; the stranded-branch recovery below is for the pre-fix branches
   only).
5. **The pre-fix stranded branch (issue #26285's Dec 21 legacy)**: the
   `nightly-results/2026-12-21` branch was pushed by the aborting run
   and holds the Dec 21 results JSON. Open the results PR by hand from
   it (`nightly-results/2026-12-21`, unprotected) if the data is still
   wanted; note that branch's commit carries `[skip ci]`, so a PR opened
   from it as-is may skip build-gate - if so, merge it by maintainer
   action or push an empty follow-up commit without the marker. With an
   open results PR, the next run's reuse arm force-pushes onto it and
   the pipeline resumes landing data.

## Related

- `scheduled-workflow-liveness.md` — the never-started class (this incident
  is the runs-but-drops-results class: the workflow fired every night and
  still lost its data).
- `nightly-compare.test.sh` — the comparison script's own logic tests (the
  baseline selection logic was always correct; it was fed a frozen directory).
  Its tests 15 and 15b pin the regression-issue body contract (issue #26887):
  the body's "Failing tests" section must name the failing tests, and
  `scripts/unit-test.sh`'s failure diagnosis must print the failing shard's
  vitest block instead of the last shard's green tail.

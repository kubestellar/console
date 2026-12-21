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

### The create arm's abort (issue #26285, first live firing Dec 21 2026)

The PR-publish path that replaced the protected-main rejection landed
Dec 20 (#26226) and aborted on its first live firing. The Dec 21 nightly
(run 50739774898, conclusion `success`) minted the dated-JSON commit,
pushed the branch `nightly-results/2026-12-21`, and then died at:

```text
aborted: you must first push the current branch to a remote, or use the --head flag
##[warning]Failed to open results PR (may already exist)
```

The mechanism is structural, not intermittent: `actions/checkout` leaves
the runner on local `main` (`git checkout --progress --force -B main
refs/remotes/origin/main`), the `Commit results to repo` step commits ON
`main` (the run log's own `[main e087a160f]` line), pushes
`HEAD:nightly-results/DATE` so the ref exists on the remote while the
local branch name stays `main` ahead of its upstream, and then calls
`gh pr create` with no `--head`. gh resolves the head from the current
branch when `--head` is absent, sees `main` whose tip is the unpushed
dated commit, and refuses. The `|| echo "::warning::"` fallback swallows
the abort, the step exits 0, and the run is green with the branch pushed
and no PR open. The two PR-publish siblings the shape was copied from
(`adoption-metrics-ga4.yml`, `changelog-fragment-fold.yml`) both
`git checkout -b` their dated branch before committing, which is why
they do not hit it.

A second defect rides in the same commit message: the trailer `[skip
ci]` skips workflow runs for `pull_request` events too, so even with the
head resolution fixed, a results PR whose single commit carries the
marker would skip the `pull_request`-triggered `pre-merge-gate.yml` -
the `build-gate` check branch protection requires - and could never
merge through Tide. The marker dates from the pre-protection era
(#2000), when the results landed by direct push to `main` and skipping
CI on that push was the point.

Issue #26285 records the exact workflow replacement (check out the
dated branch before the commit, push it by name, pass `--head`, drop the
`[skip ci]` trailer, and let a failed create redden the run instead of
the warning fallback). It needs a workflows-capable lane; this
repository's operations lane cannot push `.github/workflows/**`.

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
   run, which exits green once the PR is open.
5. **The PR-never-opens case (issue #26285)**: the run log's last lines
   show the branch pushed and then `aborted: you must first push the
   current branch to a remote, or use the --head flag` swallowed by a
   `::warning::` - the run is green, the branch exists, no PR does.
   Until the workflow fix lands (a workflows-capable lane; see the root
   cause section above), open the results PR by hand from the branch the
   run pushed (`nightly-results/DATE`, unprotected): with an open
   results PR, the next run's reuse arm force-pushes onto it and the
   pipeline resumes landing data. Note the stranded commit itself
   carries `[skip ci]`, so a PR opened from it as-is may skip
   build-gate; if so, merge it by maintainer action or push an empty
   follow-up commit without the marker.

## Related

- `scheduled-workflow-liveness.md` — the never-started class (this incident
  is the runs-but-drops-results class: the workflow fired every night and
  still lost its data).
- `nightly-compare.test.sh` — the comparison script's own logic tests (the
  baseline selection logic was always correct; it was fed a frozen directory).

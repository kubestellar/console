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
4. Verify on the next scheduled run: a new
   `chore: nightly test results for DATE` commit on `main` (skip-ci), and the
   tracker comment's comparison line naming the previous day. **This
   criterion is currently unreachable — the publish half is still dead
   (issue #26208)**: the step's `git push origin main` is rejected by branch
   protection (`GH006: Protected branch update failed for refs/heads/main` /
   `protected branch hook declined`, run 50588931563, the first run after
   the #26152 fix), because `main` requires the `build-gate` check on every
   direct push. The rejection is swallowed by the step's
   `|| echo "::warning::Failed to push results — will retry next run"`, so
   the step reads green while the dated JSON exists only in that run's
   artifact. Until the workflow publishes through a PR instead (the
   #25880/#25886 shape for adoption-metrics and the changelog fold; the
   exact replacement is recorded in #26208 and needs a workflows-capable
   lane — this lane's token cannot push workflow files), the commit the
   step mints never lands, `PREV_FILE` stays frozen at the last tracked
   JSON, and the only live record of each night is the tracker comment.

## Related

- `scheduled-workflow-liveness.md` — the never-started class (this incident
  is the runs-but-drops-results class: the workflow fired every night and
  still lost its data).
- `nightly-compare.test.sh` — the comparison script's own logic tests (the
  baseline selection logic was always correct; it was fed a frozen directory).

# Coverage Weekly Review Trend Runbook

**Repository:** `kubestellar/console`
**Applies to:** `.github/workflows/coverage-weekly-review.yml`, the Monday
09:00 UTC `weekly-review` job whose `Analyze past week's coverage runs` step
files the `[Coverage] N% test failure rate` tracker. Tracking issue
[#26620](https://github.com/kubestellar/console/issues/26620).

---

## What this workflow is

The only surface that reads the hourly Coverage Suite
(`coverage-hourly.yml`) week over week: every Monday it counts the trailing
week's completed runs, thresholds the failure percentage at 10%, and files
one `[Coverage]` tracker when the threshold is crossed. Nothing else
aggregates the hourly runs; `docs/TEST-COVERAGE-ARCHITECTURE.md` documents
the workflow as "Weekly trend analysis".

## Current Status

**All four defects fixed (2026-12-28, issue #26620, delivered by the
scanner workflows lane).** The `Analyze past week's coverage runs` step
now attributes every failed run before counting it, reads an exact
7x24h window, scopes its dedup to the same week, and lists the failed
runs in the tracker body. The drift suite that pins this runbook
reddened the workflow fix until this section flipped; both halves landed
in the same change.

1. **Resolved failures no longer count like open ones.** Each failed run
   in the window is bucketed `resolved` or `still open`: a run is
   resolved when a later run of the same workflow completed
   successfully in-window, or its own per-run tracker (the hourly
   workflow's `🐛 N test failure(s) in Coverage Suite run #N` issue,
   matched on the run number) is closed. The tracker body reports both
   buckets, and the 10% threshold applies to the still-open bucket
   only - a week whose failures all resolved (the 2026-12-28 shape,
   #26619) reads healthy and files nothing.
2. **The window is exactly 7x24h.** The list filter passes the full ISO
   timestamp in `created:` (no `.split('T')[0]` date floor), so no run
   is counted in two consecutive filings.
3. **The dedup is week-scoped.** The tracker title states the window's
   start date (`week of YYYY-MM-DD`) and the duplicate check matches
   that week, never the bare `[Coverage]` substring; the dead
   `titlePrefix` line is gone. A later week's crossing files its own
   tracker even while an earlier week's tracker stays open - the
   Nov-23/Nov-30 suppression cannot recur.
4. **The tracker body names its runs.** Still-open and resolved-in-window
   runs are listed with run numbers, links and dates, so triage starts
   from the tracker instead of re-deriving the week from scratch.

## Reading a `[Coverage]` tracker

Do not act on the percentage alone. In order:

1. **List the week's failed runs directly.** With the window's start
   date substituted for `YYYY-MM-DD`:

   ```
   gh run list --repo kubestellar/console \
     --workflow=coverage-hourly.yml \
     --status=failure --created=>YYYY-MM-DD
   ```

   The tracker's own count is reproducible from this list (the
   tracker body also lists its still-open and resolved runs since the
   #26620 fix).
2. **Attribute each failed run to its per-run tracker.** Each red hourly
   run files or appends to a `🐛 N test failure(s) in Coverage Suite run
   #N` issue (the routing contract in
   [`coverage-suite-failure-routing.md`](coverage-suite-failure-routing.md)).
   A per-run tracker that is closed with a merged fix behind it means the
   failure is resolved; count separately the failures whose trackers are
   still open.
3. **Report the split, then decide.** A week where every tracker is closed
   (the 2026-12-28 shape) is a healthy week misfiled as a bug: close the
   tracker with the attribution record; #25430 and #26619 are the
   precedents. A week with open trackers is real: work those trackers;
   the weekly issue adds nothing they do not carry.
4. **Check the run log before concluding nothing was filed.** A
   Monday at or below the threshold on the still-open bucket logs
   `All clear:` with the resolved/open split; a Monday above it that
   found a same-week duplicate logs `Skipped duplicate for week of
   YYYY-MM-DD:`. The label-wide `Skipped duplicate` that suppressed the
   Nov 23 and Nov 30 2026 filings (both 50%, the worst weeks on
   record) cannot recur: the dedup matches the week stated in the
   title, not the `[Coverage]` substring.

## The delivered change (#26620)

All four defects were fixed inside the same `Analyze past week's
coverage runs` step, workflow shape unchanged:

1. Bucket each failed run `resolved` vs `still open` (a later `success`
   run of the same workflow before the window's end, or its per-run
   tracker closed), report both numbers, threshold on the still-open
   bucket.
2. Pass the full ISO timestamp in `created:` so the window is exactly
   7x24h.
3. Scope the dedup to the same week (the window start is stated in the
   tracker title); the dead `titlePrefix` line is gone.
4. Carry the failed run numbers and their links in the body.

`docs/TEST-COVERAGE-ARCHITECTURE.md`'s CI-workflows table row for
`coverage-weekly-review.yml` records the resolved/open split.

## Drift guard

`scripts/__tests__/coverage-weekly-review-trend-drift.test.sh` pins this
runbook to the workflow's actual state in both directions: the workflow
must carry the attribution, the exact-window `created:` filter, and the
week-scoped dedup the Current Status section records, and the suite
reddens if either half drifts (a workflow change that drops a fixed
construct without flipping this runbook, or a runbook rewrite that
claims a state the workflow does not carry). The suite runs in the
pre-merge gate's repo-script battery
(`.github/workflows/pre-merge-gate.yml`, wired with the workflow fix in
the same #26620 change).

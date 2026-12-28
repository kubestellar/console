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

**Four known defects, all open (recorded 2026-12-28, issue #26620).** The
step is not yet fixed; this runbook records how to read its output until it
is, and what the fix must change. This section MUST be rewritten when the
workflow fix lands; the drift suite pins that move (see below).

1. **A resolved failure counts exactly like an open one.** The step counts
   `conclusion === 'failure'` runs in the window and thresholds on the
   percentage. It never reads whether a failed run's per-run tracker (the
   hourly workflow's `merge-coverage` step, `Open issue for test failures`)
   is still open, and never reads whether a fix has landed since. A week
   whose failures are all fixed reads identically to a deteriorating one:
   the 2026-12-28 filing (#26619, 11%, 9/85) had all nine failures in
   three already-fixed deterministic classes and zero flaky tests, yet
   reads as an open `bug` asking for flaky-test hardening.
2. **The window floors to calendar days.** The list filter passes
   `created: >=${since.split('T')[0]}` (the date part only), so every
   Monday review includes the whole of the day 7 days back and the same
   failed run can be counted in two consecutive filings while the title
   says "past week".
3. **The dedup is label-wide, not week-scoped, and it has already
   suppressed a real worsening.** The duplicate check is
   `existing.find(e => e.title.includes('[Coverage]'))` over open
   `auto-qa` issues (`titlePrefix` is computed and never used). Because it
   matches any open `[Coverage]` tracker regardless of week, the Nov 23
   and Nov 30 2026 reviews, both measuring 4/8 failed (50%, the worst
   rates in the workflow's history), logged `Skipped duplicate` against
   the open Nov-16 tracker (#25037, 14%) and filed nothing. The Dec-7
   review filed only because that tracker closed Dec 4. The class is the
   same one the Coverage Suite's own report routing fixed in #25641:
   dedup keys on the failure's identity, never on "an issue carrying the
   label exists".
4. **The tracker body names no tests.** The generated issue lists neither
   the failed run numbers nor the failing test names, both of which the
   hourly workflow's `merge-coverage` step already extracts
   (`FAILED_TESTS`, `FAILED_COUNT`). Every prior `[Coverage]` tracker
   needed a full manual re-triage (#25430's and #26619's close records
   are the shape).

## Reading a `[Coverage]` tracker until the fix lands

Do not act on the percentage alone. In order:

1. **List the week's failed runs directly.** With the window's start
   date substituted for `YYYY-MM-DD`:

   ```
   gh run list --repo kubestellar/console \
     --workflow=coverage-hourly.yml \
     --status=failure --created=>YYYY-MM-DD
   ```

   The tracker's own count is reproducible from this list; the run
   numbers it omits are here.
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
4. **Check the suppression log before concluding nothing was filed.** A
   Monday that crossed the threshold but filed nothing logged
   `Skipped duplicate: [Coverage] ...` naming the open tracker it
   deduplicated against. Read the run's step log for that line; the
   measured `Past 7 days:` line is one line above it. Two consecutive
   such Mondays (Nov 23 and Nov 30 2026) is the recorded instance.

## The fix (spec, from #26620)

All four defects are fixable in the same `Analyze past week's coverage
runs` step, workflow shape unchanged:

1. Bucket each failed run `resolved` vs `still open` (a later `success`
   run of the same workflow before the window's end, or its per-run
   tracker closed), report both numbers, threshold on the still-open
   bucket.
2. Pass the full ISO timestamp in `created:` so the window is exactly
   7x24h.
3. Scope the dedup to the same week (state the window start in the title
   or body, match on it); drop the dead `titlePrefix` line.
4. Carry the failed run numbers and their tracker links in the body.

`docs/TEST-COVERAGE-ARCHITECTURE.md`'s CI-workflows table row for
`coverage-weekly-review.yml` gains the resolved/open split sentence when
this lands.

## Drift guard

`scripts/__tests__/coverage-weekly-review-trend-drift.test.sh` pins this
runbook to the workflow's actual state in both directions: while the
defects stand, the runbook's four defect paragraphs and the workflow's
defective constructs (`split('T')[0]`, the label-wide `find`, the dead
`titlePrefix`) must stay in step, and the suite reddens if the workflow is
fixed without flipping this runbook's Current Status, and vice versa. The
suite's wiring rides the pre-merge gate's repo-script battery
(`.github/workflows/pre-merge-gate.yml`), which a workflows-capable lane
or a maintainer adds in the same change that wires the workflow fix.

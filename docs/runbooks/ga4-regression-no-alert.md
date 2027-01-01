# GA4 Error Rate Regression / Mobile Traffic Monitor — No Failure Alert Runbook

**Repository:** `kubestellar/console`
**Applies to:** `.github/workflows/ga4-error-regression.yml`,
`.github/workflows/ga4-mobile-monitor.yml`

---

## Current Status

**Red-run half: fixed.** `"GA4 Error Rate Regression"` and `"GA4 Mobile Traffic Monitor"` were
added to the `workflows:` catch-all in
`.github/workflows/workflow-failure-issue.yml` (PR
[#23521](https://github.com/kubestellar/console/pull/23521)), so a scheduled
failure of either workflow now opens/updates a tracked issue automatically.
Tracking issue [#23377](https://github.com/kubestellar/console/issues/23377) is
closed. The detection commands below remain a useful manual fallback.

**Green-run half: fixed 2027-01-01 (issue
[#26882](https://github.com/kubestellar/console/issues/26882)).** From
2026-04-15 (PR [#8138](https://github.com/kubestellar/console/pull/8138)
over issue [#8136](https://github.com/kubestellar/console/issues/8136))
the monitor's `MIN_DAILY_SESSIONS: 200` sample-size floor sat above the
site's traffic, so every day in every window was skipped and every run
reported `Mobile traffic healthy — no action needed` about a window it
never measured; the alert could not fire and a repeat of the March 2026
Sidebar.tsx render-loop collapse would have been invisible. The fix is the
two-arm contract recorded in "The inert-green window (all days skipped)"
below: the measurement floor is 50, days in the 50-199 band are judged by
an absolute mobile-session count, every run emits a `GA4_MOBILE_SUMMARY`
record, and a fully skipped window files a `[GA4-Mobile-Skipped]` tracker
instead of reading healthy. Read that section before trusting either a
green run or the alert's absence at current traffic.

## Why This Matters

`ga4-error-regression.yml` ("GA4 Error Rate Regression", weekly `cron: '0 9 * * 1'`)
and `ga4-mobile-monitor.yml` ("GA4 Mobile Traffic Monitor", daily
`cron: '15 8 * * *'`) each run their entire check — GA4 Data API auth, data fetch,
threshold comparison, and issue-creation-on-anomaly-detected — inside a single
script step, with no separate `if: failure()` step to alert if that step itself
throws or exits non-zero before reaching its own detection logic.

Neither workflow name previously appeared in
`.github/workflows/workflow-failure-issue.yml`'s `workflows:` catch-all list
(which at the time covered only `"GA4 Error Monitor"`, a different, hourly
workflow defined in `ga4-error-monitor.yml`). Both are now included, closing
the same gap class as #23144 (upgrade-smoke + 12 others), #23119 (CodeQL),
#23193 (Stale Issues), #23235 (ACMM Level Monitor job errors), and #23268
(MTTR Badge) — all now also resolved.

Failure modes that would go undetected today: `GA4_SERVICE_ACCOUNT_KEY` or
`GA4_PROPERTY_ID` secret rotation/expiry, a GA4 Data API rate-limit or schema
change, or a `googleapis` dependency install failure. Per the mobile monitor's own
header comment, a March 2026 render-loop regression already caused a 19-day
undetected mobile-traffic collapse before this monitor existed — a silent failure
of the monitor itself would reopen exactly that blind spot.

## Detecting a Failure Today

Check manually (the catch-all covers the red-run half automatically; this is
the fallback and the only window on the green-run half):

```bash
gh run list --repo kubestellar/console --workflow=ga4-error-regression.yml --limit 10
gh run list --repo kubestellar/console --workflow=ga4-mobile-monitor.yml --limit 10
```

A `conclusion: failure` entry with `event: schedule` in either command means a
scheduled check failed; the catch-all files a tracker for it, so treat a red
run with NO matching open tracker as a catch-all regression too.

For the green-run half, read the run's `GA4_MOBILE_SUMMARY` record, not the
conclusion:

```bash
gh run list --repo kubestellar/console --workflow=ga4-mobile-monitor.yml --limit 1 \
  --json databaseId --jq '.[0].databaseId' | xargs -I{} gh run view {} --log | grep GA4_MOBILE_SUMMARY
```

`"status":"all_skipped"` means the run measured nothing (see the next
section); `"status":"healthy"` with `measured_days > 0` is a measured
window with no low-mobile streak. A fully skipped window also leaves an
open `[GA4-Mobile-Skipped]` tracker behind, so
`gh issue list --repo kubestellar/console --search "[GA4-Mobile-Skipped]" --state open`
is the one-command check for the blind state.

## The inert-green window (all days skipped)

**What it was.** `MIN_DAILY_SESSIONS: 200` was raised from 10 on 2026-04-15
(PR [#8138](https://github.com/kubestellar/console/pull/8138)) to stop the
monitor flapping on sample-size noise: April traffic was 49-106
sessions/day, one mobile user was 1-2% of the daily total, and the same issue
opened and closed five days running (#5705, #5998, #6335, #7913, #8136).
The raise was correct against that flapping, and the PR's own "Effect"
section predicted exactly the state that followed: "every day in the current
report falls under 200 total sessions, so the monitor will skip all of them
and not open an issue."

**What it cost.** Traffic then stayed below the floor for 8+ months: the
daily totals the monitor's own logs record ran 42-179 sessions/day through
December 2026 (79-107 in the 2027-01-01 window, run
[53112411840](https://github.com/kubestellar/console/actions/runs/53112411840);
58-179 in the 2026-12-27 window, run
[52080500848](https://github.com/kubestellar/console/actions/runs/52080500848);
2-49 in the 2026-11-26 window, run
[45782629674](https://github.com/kubestellar/console/actions/runs/45782629674)).
Every scheduled run concluded green, printed `Max consecutive low-mobile
days: 0 (threshold: 3)` and `Mobile traffic healthy — no action needed`, and
filed nothing: the consecutive-low counter resets on every skipped day, so
the 3-day threshold could never accumulate while the floor sat above
traffic. No `[GA4-Mobile]` issue was created after the day of the raise
(#8136, 2026-04-15; zero matches for the alert title after that date). The
March 2026 Sidebar.tsx render-loop collapse the monitor was built to catch
(~20% to <3% mobile share, 19 days undetected) would have produced the same
byte-identical all-skipped report: mobile sessions dropping from ~5/day to
0/day changes nothing about a window whose days are all skipped for low
total traffic. Issue
[#26882](https://github.com/kubestellar/console/issues/26882) filed the
class; this section records both it and the fix.

**The fix (landed with #26882, 2027-01-01): the two-arm contract.** The
monitor now runs two judgment arms split by daily volume:

| Band (total sessions/day) | Arm | Low when |
|---------------------------|-----|----------|
| >= 200 (`PCT_SAMPLE_FLOOR`) | percentage | mobile share < `MIN_MOBILE_PCT` (5%) |
| 50 (`MIN_DAILY_SESSIONS: 50`) to `PCT_SAMPLE_FLOOR`-1 | count | mobile sessions < `MIN_MOBILE_SESSIONS` (2) |
| < 50 (`MIN_DAILY_SESSIONS`) | skipped | no judgment (a single visitor is 2%+ of the total) |

The count arm is what restores the crash class below the percentage arm's
sample-size floor: at 79-107 sessions/day, the March 2026 collapse shape
(mobile dropping from ~5/day to 0/day) reads as three consecutive days of
`mobile < 2` and fires the `[GA4-Mobile]` alert, while ordinary noise (1-3
mobile users bouncing day to day) does not reach three consecutive lows
(the #8136 flapping protection the count floor encodes). Three guards keep
the inert-green class from returning:

1. **The `GA4_MOBILE_SUMMARY` record.** Every run emits one grep-able line
   (`GA4_MOBILE_SUMMARY: {"status":"alert"|"healthy"|"all_skipped", ...}`)
   with window/measured/skipped day counts and both floors, so a window's
   measurement coverage is recorded on every exit path — the
   `PATROL_SUMMARY` shape (issue #25436's patrol record contract).
2. **The `[GA4-Mobile-Skipped]` tracker.** A window in which every day is
   skipped files/updates a dedicated tracker titled
   `[GA4-Mobile-Skipped] Mobile monitor window fully skipped — no measurement`
   instead of printing a healthy message, and that tracker auto-closes the
   first time a window measures a day. The blind state is now itself a
   tracked signal.
3. **The floor is a dispatch input.** `workflow_dispatch` accepts
   `min_daily_sessions`, so a responder can lower the measurement floor for
   an ad-hoc window (e.g. during a suspected incident at low traffic)
   without editing the workflow.

**Triage when you need a real answer now.** Dispatch the monitor with
`min_daily_sessions` set below the current daily totals (the
`GA4_MOBILE_SUMMARY` record's `min_daily_sessions` leg shows the floor the
run used), or query GA4 directly for the property (named by the
`GA4_PROPERTY_ID` secret) over the same window with dimensions `date` and
`deviceCategory`, metric `sessions`, and compare the mobile row against the
total per day. At 79-107 sessions/day, expect single-digit mobile-session
counts to be real signal and single-digit percentage moves to be noise —
the distinction the two arms encode.

## Proposed Fix (applied)

`"GA4 Error Rate Regression"` and `"GA4 Mobile Traffic Monitor"` (the exact
`name:` field values) were added to the `workflows:` list in
`.github/workflows/workflow-failure-issue.yml`, reusing the catch-all's
existing dedup-by-title-and-label and comment-on-recurring-failure logic.

## Escalation

Treat a confirmed silent failure of `ga4-mobile-monitor.yml` as higher urgency
(mobile traffic collapse has direct precedent, see "Why This Matters" above) than
`ga4-error-regression.yml`, which duplicates coverage already provided by the
hourly `ga4-error-monitor.yml`. Re-run via `workflow_dispatch` once the underlying
cause (secret rotation, GA4 API contract change, etc.) is resolved.

For a suspected mobile regression TODAY (a user report of a mobile-specific
crash, a nightly react-render-errors report with mobile-viewport failures):
the count arm now covers the current traffic band (the March 2026 collapse
shape fires the `[GA4-Mobile]` alert within three days), but do not wait
for the scheduled run during an active incident. Reproduce directly:

1. Open `console.kubestellar.io` on a mobile device or emulator.
2. Check for the React error boundary ("This page encountered an error").
3. Run the mobile Playwright leg: `npx playwright test e2e/smoke.spec.ts --grep "mobile"`.

Those steps are the alert-issue body's own investigate list; the monitor's
`workflow_dispatch` (with `min_daily_sessions` lowered if a window fell
below the 50-session floor) is the one-command re-check between them.

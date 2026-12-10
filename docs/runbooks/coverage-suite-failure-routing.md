# Coverage Suite Failure-Report Routing Runbook (RESOLVED)

**Repository:** `kubestellar/console`
**Applies to:** `.github/workflows/coverage-hourly.yml` — the `merge-coverage`
job's `Open issue for test failures` step

---

## Current Status

**Fixed (2026-12-10).** The step's dedup is scoped to the failure it dedups:
a red Coverage Suite run comments on an existing open `test-failure` issue
only when that issue is one of this step's own reports (a
`Coverage Suite run` title) **and** its body or comments already name one of
the run's failing test files; otherwise it files a fresh issue titled the
usual way. Tracking issue
[#25641](https://github.com/kubestellar/console/issues/25641).

The misrouting this fixed: the step used to take the **first open issue
labeled `test-failure`** (`listForRepo` with `per_page: 1`, no subject
check) and comment there unconditionally. That issue was
[#24889](https://github.com/kubestellar/console/issues/24889), the
console-live canary issue (`[console-live][canary-blocked][core-page-live-data-missing]`),
which has carried the label since 2026-11-09. **32 unrelated Coverage
Suite reports** accumulated on it (three in the week before the fix alone:
#25609 Dec 7, #25637 Dec 9, #25640 Dec 9 — none matching its subject),
while a maintainer watching for new CI issues saw none, because no issue
was created.

## Why This Matters

The dedup exists for a real purpose: a merge that breaks a test should not
file a new issue for every subsequent run that still fails it (#24985
records the rate-limit crash class in the same step). But "an open
test-failure issue exists" is not "this failure belongs to it". With a
long-lived labeled issue open — and canary issues live for weeks by design
— every red-on-main report became invisible-by-design: no fresh issue, no
signal on the issue whose subject it actually matched.

## Detection

- A comment of the shape `Coverage Suite run [#N](…) — **k test(s) failed**`
  appearing on an issue whose subject is not a Coverage Suite report
  (the signature of the misrouting; check the issue's title).
- A red Coverage Suite run with **no** comment on any open
  `test-failure` issue and no new issue created (check the step log in
  the run's `merge-coverage` job for `Could not open/update test-failure
  issue`).

## The Contract (what the step guarantees now)

1. **Scoped match.** The comment target must be one of this step's own
   open reports — a title containing `Coverage Suite run` — so a
   human-filed or canary issue carrying the label never absorbs a report
   again (#24889's shape).
2. **Same-failure check.** Within its own reports, the step matches on
   failing test file paths (the `path/to/file.test.tsx` prefix of each
   entry in `Failing tests`), read from the issue's body first, then its
   comments — **the issue's whole comment history**, paged to its end:
   the comments endpoint is oldest-first and ignores `sort`/`direction`
   (verified live on #24889), so a `per_page`-bounded read would see only
   the oldest comments and a report issue past one page would lose its
   newest reports from the match, filing a fresh issue per run. Two runs
   sharing a failing file dedup onto the
   first report — a re-run after a fix-attempt lands on the tracker it
   belongs to.
3. **No names extracted** (`FAILED_TESTS` empty): the no-names
   same-signature fallback matches any of this step's own open reports
   rather than filing per run — the pre-#25641 behavior, minus the
   foreign-issue misrouting.
4. **Fresh issue otherwise.** Any run whose failing files match none of
   the open reports files a new issue titled
   `🐛 k test failure(s) in Coverage Suite run #N`, so unrelated
   red-on-main is visible as a new issue the way it was before a
   long-lived labeled issue existed.

The same per-subject scoping the `select-tracker` mode
(`scripts/startup-failure-patrol.mjs`, #25598) applies by exact title in
the alerting workflows: dedup on the failure's identity, never on the
first label match.

## Repairing a Misrouted Report

If a report comment lands on the wrong issue (the Detection signature
above), the misroute is manual to undo: move the comment's content to a
new issue titled the current way, and delete the misfiled comment. The
step does not edit or delete comments; re-running the workflow does not
repair history.

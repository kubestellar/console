# Session: review-fix of ops/dec9-scheduled-failure-alert-coverage (#25603, 2026-12-09)

Follow-up commit on PR #25603 (issue #25602) fixing two review findings, both
stale counts in the prose the PR itself landed.

- Finding 1 (correctness/docs-currency, low): every "3 call sites" / "three
  call sites" claim for `pr-triage-report.yml`'s `github.rest.issues.list`
  bug was wrong. The file has exactly 2 call sites (line 109 openIssues,
  line 127 breachIssues); the third the original count came from is
  `issues.listComments` at line 93, which is a different (correct,
  repo-scoped) method that needs no fix. Corrected in the runbook table row
  and root-cause paragraph, the case-17 exemption entry, the changelog
  fragment, the PR body, and issue #25602 itself (table row, root-cause
  paragraph, Edit 2 heading, and the Done-when checkbox, where "four octokit
  call sites" became three: 1 in pr-sla-monitor + 2 in pr-triage-report).
  The issue is same-bot authored (hivecommons-hive), so the edit was in
  scope.
- Finding 2 (correctness/docs-currency, info): the case-17 comment baseline
  said "8 of 48 watch-table workflows" / "six of the eight uncovered" while
  the measured set is 7 of 47 (47 rows in WATCHED_SCHED, 7 exemption
  entries; runbook, changelog and issue all said 7 of 47). Corrected both
  comment lines to match.
- Verified: `issues.list` grep in pr-triage-report.yml returns exactly the
  two lines; WATCHED_SCHED row count is 47; suite passes 43/43 before and
  after; no remaining "3 call sites"/"three call sites"/"8 of 48"/"eight
  uncovered" strings anywhere in the repo's scripts/docs.

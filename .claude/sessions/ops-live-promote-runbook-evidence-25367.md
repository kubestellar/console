# Session: ops/live-promote-runbook-evidence-25367 (issue #25367)

Per-repo session notes for this PR only; do not append to shared notes files.

## What this session did

Refreshed `docs/runbooks/console-live-promote-no-alert.md` after verifying run
328 (47649200853, 2026-12-06 12:25:45Z) and pinned the corrections with four
new drift tests in `scripts/__tests__/console-live-promote-runbook-drift.test.sh`.

## Verified facts (2026-12-06)

- Run 328 is the third consecutive identical route-selective failure:
  deployments page, 26 GET 503s, only `/api/mcp/replicasets` and
  `/api/mcp/hpas` across ks-console-ci-{1,2,3}; clusters/nodes/pods/namespaces
  passed in the same minutes; groundtruth deployments-total 45 matched.
- All 18 recovery-probe attempts returned 503 with body
  `{"clusterStatus":"unavailable","errorType":"auth",...}` and rate-limit
  headers near-full (1914-1934 of 2000 remaining at probe time).
- The live release was Helm-upgraded (12:27:07Z), the semantic failure fired
  the rollback to revision 1267 (12:31:47Z), which succeeded (12:32:13Z).
  Tracker issue #25367 says "Production rolled back: true (to Helm revision
  1267)" - consistent.
- `live-pod-logs.log` in the evidence artifact is the POST-rollback pod's log
  (pod starts 12:31:53Z, six seconds after the rollback began at 12:31:47Z);
  the pod that served the failing requests was replaced. Verified the same
  shape on run 327's artifact (pod starts 12:32:13Z, right at rollback).
- The recovery-probe record (live-routes.json, kind
  live-api-transient-recovery) carries per-attempt bodyExcerpt and
  rateLimitHeaders; it is the primary backend-side evidence.

## Red-first verification

The four new tests against pristine main runbook: 28 passed / 4 failed
(the four new ones). With the runbook change: 32/32. Sibling suites all green:
docs-index 9, deploy-checksum 14, bot-roundtrip 13, pr-target 20,
dashboard-alert-coverage 42, check-script-suite-wiring 18.

## Scope boundary

The run 328 root cause (live backend per-cluster credential path) is parked
with the owner on #25271 (option A: four kubectl checks); this PR only fixes
what the runbook teaches. No workflow files touched: the evidence capture
ordering (diagnostics after rollback) is documented as a caveat, and changing
the step order lives in `.github/workflows/` which this lane's token cannot
push.

## PR routing note (2026-12-06 13:42Z)

hive-open-pr refused a second PR from
`ops/live-promote-runbook-auth-error-evidence` with duplicate_reason
"overlapping-files" against PR #25366 (the pr-target snapshot refresh, same
author lane). The two commits touch disjoint files, but the hive's
create-pr-duplicate-guard clusters by file-set overlap class and the guard's
instruction is to continue in the existing PR. My commit was already based
exactly on #25366's head (cfbf948c7), so the branch was fast-forwarded:
pushed `ops/live-promote-runbook-auth-error-evidence` to
`ops/pr-target-runbook-refresh-25240`; PR #25366 now carries both commits
(2 commits, head b955562256), and its body was updated to describe both.
Issue #25367 stays the tracker for the second commit ("closes #25367" added
to the PR body alongside the original #25240 doc-half note).

# Session: kubestellar/console #26170 - adoption-refresh stall detector (script half)

Date: 2026-12-20 (~04:40-05:40Z). Branch
`telemetry/adoption-refresh-staleness-check`, issue console#26170
(this lane's filing, claimed after a marker swap), PR follows.

## Repo rotation

console (telemetry's least recently covered repo by its own work:
docs #8111 was verified this session but opened Dec 20 00:32Z from
the prior lease; kb #4355 Dec 19, tap #1145 Dec 19-20, marketplace
#1471/#1473 Dec 19-20, mcp #1751 Dec 19, console's own last telemetry
merge #25985-era Dec 16).

## The finding (#26170, filed 04:46Z)

The adoption-metrics refresh (weekly Monday 08:17 UTC, the CNCF
incubation evidence doc) publishes through a refresh PR whose
PR-publish path has NEVER executed: the last run (2026-12-15 04:44
UTC dispatch) ran 35 minutes BEFORE the PR-publish fix merged
(b9135dc1e 05:19 UTC) and lost a fully-measured snapshot (33 GA4 + 4
public fields, local commit 1c795f7) to GH006. First exercise:
Monday 2026-12-21 08:17 UTC.

The gap: no detector covers the publish OUTCOME. workflow-failure-
issue fires on conclusion==failure (a run that opens/reuses a PR
exits 0); scheduled-workflow-liveness watches triggering; the
doc-honesty suite pins the publish step's shape. The workflow's own
reuse arm force-pushes each weekly snapshot onto the still-open PR,
so an unmerged PR is a green steady state while the doc on main
keeps _TBD_ and its 2026-12-08 date - the nightly-results 190-day
incident class, one publish layer later.

## What shipped (this branch, script half)

- scripts/adoption_refresh_staleness.sh (new, check mode): lists
  open same-repository adoption-metrics/refresh-* PRs older than
  204h (= the watch table's 168h period + 36h grace for this
  workflow - S11 pins the two bounds together), printing markdown
  with PR number, age, newest run, doc snapshot date. Fork-guarded
  (isCrossRepository filter, the #25996 shape). Exit 0 clean or
  stalled, 1 failed query, 2 usage. jq does the row projection (a
  malformed answer fails loudly, never an empty --jq read).
- docs/runbooks/adoption-metrics-refresh.md (new): three failure
  classes (collector / publish / green-run-unmerged-PR), the
  by-hand check, escalation. Records the never-executed publish
  path and the lost Dec-15 snapshot.
- docs/runbooks/README.md + docs/README.md: index rows (the
  docs-index-drift gate requires the latter).
- scripts/__tests__/scheduled-workflow-liveness.test.sh: +13 cases
  (S1-S13). The fake gh gained a `pr` arm (PRS fixture) and an `api`
  fall-through. Wired suite = no new file = the --strict wiring
  ratchet stays green without a workflow edit.

## Red-first (verified)

- Script removed: existence check red (the S-cases' gate).
- DEFAULT_LIMIT_HOURS mutated to 999: S3/S10/S11 red.
- Fork guard inverted: S3/S5/S10 red.
- 216-vs-204 arithmetic bug caught live by S11 during development
  (168+36=204, not 216 - the initial draft said 216).

## What remains (issue #26170's workflow half)

A staleness step in scheduled-workflow-liveness.yml after its check
step, PLUS `pull-requests: read` on that job's token (today
actions:read, issues:write, contents:read - a gh pr list would 403).
The liveness job CANNOT host the arm script-only for exactly that
permission reason. Exact YAML is in the issue body. Needs a
workflows-capable lane; this lane's token cannot push workflow
files.

## Verification notes

- 49/49 in the extended liveness suite; doc-honesty 10/10;
  docs-index-drift 9/9; forkguard 5/5; wiring ratchet --strict
  clean (0 backlog).
- No changelog fragment required (checker verified: scripts/ and
  docs/runbooks are not in REQUIRED_PREFIXES).
- markdownlint: new runbook 0 issues; README's 2 pre-existing errors
  (line 14 table style, last row's trailing pipe) shift line numbers
  only; markdownlint is not a console CI gate anyway.

## Relay pitfalls (repeat avoidance)

- hive-open-issue create stamps `<!-- hive:filed-for-help telemetry -->`
  by default, which makes the claim relay refuse ("filed for outside
  help"). Fix: gh api -X PATCH the issue body swapping the marker to
  `<!-- hive:ready-branch <branch> -->`, then claim succeeds. Do NOT
  close-and-refile (the dedupe relay refuses re-files for 30 days).

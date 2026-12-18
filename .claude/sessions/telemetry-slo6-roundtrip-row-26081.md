# telemetry session 2026-12-18: console #26081 / PR (SLO 6 roundtrip row)

Repo rotation: console (least recently covered by this lane - docs
#8082 and mcp #1721 landed Dec 18, tap #1118-era Dec 18, kb Dec 18,
marketplace Dec 18; console's own last telemetry merge was #25985
Dec 16 with the #26039 script half Dec 17). Lease bead
telemetry:kubestellar/console#0:1; issue #26081 (operations filing)
claimed via hive-open-issue at 11:48Z.

## The finding (operations #26081, telemetry-shaped remainder)

docs/SLO.md names exactly two canary SLOs (3: upgrade-smoke, 4:
auth-login-smoke) while the third scheduled canary of the class,
console-app-roundtrip.yml, sat at 65 consecutive daily failures
(2026-10-15 .. 2026-12-18, last success 2026-10-14T06:22:39Z run
38521844641) with no row, no Alerting Guidance entry, and no
honest-state record. Cause is owner-parked on #24337 (secrets point
at hivecommons-hive App; hold-labeled; do NOT retry, do NOT change
EXPECTED_USER_LOGIN/EXPECTED_SLUG). Verified live before editing:
100-run window 0 success / 65 failure; today's run 50238181939 logs
got: 'hivecommons-hive[bot]'; tracker #24337 carries 14 daily
roundtrip-failed appends (2026-12-05 .. 2026-12-18) since #25253.

## What shipped (branch telemetry/slo6-roundtrip-row-26081)

- docs/SLO.md: new SLO 6 - Console App Attribution Roundtrip row in
  the SLO 3/4 shape (SLI proportion of scheduled runs passing,
  measurement gh run list --workflow=console-app-roundtrip.yml,
  objective 100%), a "Current state (known-red, recorded
  2026-12-18)" paragraph pinning the streak, the parked secrets
  diagnosis, the no-retry rule, and the classifier dependency
  (isConsoleAppSubmitted, CONSOLE_APP_ATTRIBUTION_CUTOFF unset =
  nil impact today), plus a third Alerting Guidance bullet naming
  the roundtrip's own failure issue + #25253 append + liveness
  watch-table coverage.
- scripts/__tests__/bot-roundtrip-failure-issue-drift.test.sh:
  extended from 13 to 28 checks, adding sections 8-10 that pin the
  SLO 6 row (existence, SLI shape, measurement, objective), the
  current-state facts (2026-10-15, 2026-10-14T06:22:39Z,
  known-red), the attribution contract, the parked tracker +
  no-retry rule, the classifier/cutoff pair, the runbook link, the
  Alerting Guidance entry, the liveness watch-table entry, and two
  inversions (workflow "Create issue on failure" step vs the
  guidance's automated-issue claim; SLO 3/4 rows vs their canary
  workflow files staying scheduled). Red-first verified: 26 fails
  without the doc change, 28 pass with it.

## Delivery-shape note (why no new suite file, no gate edit)

First attempt added a NEW suite (slo-roundtrip-row-drift.test.sh)
plus a one-line wiring into .github/workflows/pre-merge-gate.yml's
existing suite block. The push was rejected server-side: "refusing
to allow a GitHub App to create or update workflow
`.github/workflows/pre-merge-gate.yml` without `workflows`
permission" - this lane's contributor-tier token cannot push
workflow files. Reshaped rather than parked: the checks moved into
the EXISTING wired bot-roundtrip-failure-issue-drift.test.sh (same
canary, same incident story, already running in the pre-merge
gate), so the whole fix is doc + suite with no workflow diff. The
wiring ratchet stays green with no new suite file (verified
check-script-suite-wiring.sh --strict exit 0 earlier; the gate file
is untouched on the branch).

## Verification

- bot-roundtrip-failure-issue-drift: 28/28 pass; red-first 26
  fails without docs/SLO.md.
- Sibling suites re-run green: pr-target-startup-failure-runbook-
  drift 58/58, scheduled-workflow-liveness 36/36, lib_md_escape
  10/10, deploy-checksum-drift 14/14, check-docs-index-drift OK,
  check_workflow_action_pins OK, changelog-fragment gate exit 0 on
  the exact PR file set.
- No changelog fragment needed: docs/*.md outside components/ and
  scripts/__tests__/ are exempt paths for
  scripts/check-changelog-fragment.mjs.

## Boundaries kept

- No file under .github/workflows/ is touched on the delivered
  branch (the rejected first shape is recorded above).
- The parked tracker #24337 is not retried, not relabeled, not
  commented on; the no-retry rule is pinned in the doc and suite.

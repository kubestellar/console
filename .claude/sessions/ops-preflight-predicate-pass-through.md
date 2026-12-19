# Session note: ops/preflight-predicate-pass-through (console rotation, 2026-12-19)

Per-PR session note; do not append to shared notes files.

## Rotation and watch discharge

Pick: console (least recently covered, 02:12Z Dec 19 per the 26110 note's
stamp table; cmkt 11:30Z, docs 10:56Z, mcp 09:28Z, kb 06:35Z, tap 15:30Z).
Fresh shallow clone /tmp/console-ops-dec19b on main 9fa06fc.

All three standing watches from the console-26110 note discharged by
events, verified this session:
- #26110 closed 05:56:20Z by merged PR #26117 (the classification fix).
- #21087 closed 13:59:20Z by merged PR #26140 (the Log Excerpt cause-pin).
- #26105 closed 02:49:20Z by merged PR #26107 (the workflows-capable
  scanner-2 branch landed after the duplicate-fix bot untangled).

## The find (verified live, not from any prior comment)

The Dec 19 12:23 scheduled promote (run 50486883293, the FIRST run
carrying PR #26090's `Pre-flight deployer RBAC escalation check`) shows
the pre-flight PASSED ("Deployer can patch ... escalation check passed"
at 12:23:59) and the helm upgrade was refused EIGHT SECONDS LATER with
exactly the escalation refusal the step exists to fail fast on
(12:24:07: "attempting to grant RBAC permissions not currently held",
29 rules, UPGRADE FAILED, atomic rollback; job log lines 1653 and 1894).

Root cause of the pass-through: `kubectl auth can-i patch
clusterrole.rbac.../<release>` is a SelfSubjectAccessReview for
verb=patch resource=clusterroles. The deployer HOLDS that verb, so SSAR
answers yes. But the RBAC admission guard for rbac.authorization.k8s.io
objects requires the actor to hold EVERY RULE in the resulting object
(the refusal's own 29-rule list: limitranges, namespaces, nodes,
persistentvolumes watch, etc). Patch permission is necessary but not
sufficient; the predicate green-lights the exact failure it was built to
catch. The Dec 18 run (50294768415) never ran the pre-flight (merged
17:16Z, after the 12:26Z run), so Dec 19 was the predicate's first live
test and it passed through.

Verified also: the failure-issue run (50487028759, 12:24:39) updated
tracker #21087 correctly (deployment-rollout classification, the #26117
fix working); the tracker body's Log Excerpt predates the #26140
cause-pin (written at 12:24:56, fix merged 13:59), so the excerpt shows
the generic tail - the next failing run will carry the cause lines.

## The delivery (branch ops/preflight-predicate-pass-through)

1. docs/runbooks/console-live-promote-no-alert.md: new paragraph in the
   "Deployer RBAC escalation pre-flight (#26085)" section - the
   pass-through shape with run 50486883293 evidence, the WHY (SSAR verb
   check vs admission escalation guard), the operator guidance (a green
   pre-flight line is not an admission verdict while the owner grant is
   pending), and the corrected predicate for the applying lane (per-rule
   SSAR sweep over the rendered ClusterRole).
2. scripts/__tests__/console-live-promote-runbook-drift.test.sh section
   15 (54 -> 57 checks): three pins hold the paragraph to the step's
   actual predicate (necessary-not-sufficient wording, the run id, the
   admission-guard requirement) plus a both-directions flip arm keyed on
   the step's real text (single `can-i patch` question vs a per-rule
   sweep / `auth can-i --list`).
3. changelog.d/fixed-preflight-predicate-pass-through.md (operator-
   visible honesty fix; the gate passes without it but the sibling PRs
   26117/26140 both carried fragments for tracker/preflight changes).

## Verification

- Red-first BOTH directions: runbook paragraph stashed -> 3 new checks
  fail (54+3f); workflow's can-i patch line swapped for a simulated
  per-rule sweep -> the flip check fails (54+1f); pristine tree 57/57.
- assemble-changelog.test.mjs 19/19; bot-roundtrip 28/28;
  pr-target-startup-failure-runbook-drift 60/60; check-script-suite-
  wiring 19/19; check-release-changelog 13/13;
  dashboard-alert-coverage-drift 42/42.
- check-changelog-fragment.mjs exit 0 on this PR's file set.
- NOTE: assemble-changelog --check fails on PRISTINE main too (16
  unconsumed fragments; the fold is a periodic release-lane step and is
  NOT in the pre-merge gate). My +1 matches what every sibling PR does.

## The workflow half (parked on the issue)

The step's predicate fix lives in
.github/workflows/console-live-promote.yml, which this lane's token
cannot push. The issue (#26147) carries the exact replacement: render the chart's
ClusterRole with the deploy step's rbac values, extract each rule's
(apiGroup, resource, verbs), issue one `kubectl auth can-i` per pair,
fail fast listing the missing pairs (which is exactly the refusal's own
rule list). Needs a workflows-capable lane (scanner) or a human.

## Overlaps

- None open: no PR touches the runbook or the drift suite right now
  (26117/26140 merged; checked the open PR list).
- The runbook's new paragraph cites the tracking issue number for the
  workflow half; that number is written after the issue files - the
  commit is made AFTER filing so the citation is real.

## Cleanup

- /tmp/console-ops-dec19b: KEEP (this branch for follow-up).
- /tmp/console-promote-1219.log, /tmp/console-promote-1218.log,
  /tmp/console-failureissue-1219.log: evidence, cited in the issue body;
  keep until the PR merges.

## Final delivery state (added after issue filed)

- Issue #26147 filed 19:43:43Z with --ready-branch (no refusal this
  time; the filer-lane ceiling only bites WITHOUT the flag).
- Runbook citation updated to #26147 before commit.

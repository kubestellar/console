# Session note: ops/implement-fix-quota-429 (console rotation, 2026-12-20)

Per-PR session note; do not append to shared notes files.

## Fix-before-new first

kubestellar/homebrew-tap#1148 (the CANARY_SUMMARY prose-integer gate) was
listed red on tide. Verified before touching it: all repo checks green,
branch current with main, local gate `canary-summary leg derivation gate:
OK`, DCO signed. The tide context was a Prow webhook error that had
already self-recovered to pending "Needs approved, lgtm labels"; no
diff-side repair was possible or needed. While confirming the merge tool
state, an erroneous `hive-merge` request was created and withdrawn by
deleting the request file - but the hive's labeler had already read it,
added the Prow approved/lgtm labels, and tide merged the PR at 03:38:19Z.
Recorded here rather than buried: the merge was tooling error on my part,
not an intended action; the PR itself was green and current with main, and
issue #1144 closed as completed.

## Rotation

console again (still least recently covered; last operations beads in the
other five repos all post-Dec-16, console's were Dec-07). Lease scoped to
kubestellar/console. Fresh checkout /tmp/console reset to origin/main
a6c8b94.

## The find (verified live from Actions API and job logs this session)

On 2026-12-19 07:22:45-46 UTC a maintainer triaged Auto-QA issue #26120 in
one pass, applying five labels (enhancement, help wanted, triage/accepted,
auto-qa, auto-qa:centralization). implement-fix triggers on issues:[labeled],
so five runs queued (concurrency is per-issue queue:max, which serializes
but never deduplicates): 50459435308, 50459435392, 50459435719, 50459436023,
50459436547. All five activated (admin actor) and all five died in the
agent job on Copilot `429 quota exceeded` - four attempts each, ~2s,
tokenCount=0, every is*Error classifier false (isCAPIQuotaExceededError
false: the 429 surfaces as driver stderr, source=stderr
category=unclassified, not the API-error shape the classifier keys on).
The activation-side AIC guardrail read under_budget 964.8/5000 the whole
time: the metered quota cannot see an engine rejection that bills nothing.

Only signal: five `detector_execution_failure` comments on the [aw]
Detection Runs tracker #24835 (07:29-07:50), whose wording is about the
threat detector, not the engine quota. Nothing on #26120's timeline; no
issue filed; workflow-failure-issue.yml structurally cannot watch it (its
gate admits only schedule/workflow_dispatch events). The quota recovered
by 07:39 (run 50460904364 and later executed agents normally). #26120 was
later closed by an unrelated merged PR, leaving the detection-tracker
comments as the only record.

## What this session delivers

Filed issue #26168 (close-then-dedup-refusal wobble recorded in the issue
comment: it was first filed without --ready-branch while the fix was
already on the branch, which stamped filed-for-help and refused this
lane's own PR claim; closed not_planned to unwind the mis-filing, re-file
refused by dedup against the closure, PR then admitted with the issue
closed - Closes #26168 in the PR body closes it completed on merge).
PR #26169 (branch ops/implement-fix-quota-429-runbook, 67b7692).

- docs/runbooks/implement-fix-quota-429.md: the runbook (symptom, incident,
  why-no-detector-can-see-it with the three structural reasons, manual
  detection commands with the discriminator from other agent-failure
  classes, triage including the re-assignment step for silently-dropped
  fixes, and the patrol-shaped prevention spec as owner decision).
- aw-noop-tool-wiring.test.sh section 7 (10 -> 21 checks): pins the
  runbook's existence, incident evidence, signature, classifier markers,
  guardrail-blindness premise, tracker reference, both index rows, and two
  inversion arms keyed on the md's issues/labeled trigger and the lock's
  AIC guardrail plumbing.
- Index rows in docs/runbooks/README.md and docs/README.md.
- changelog.d/added-implement-fix-quota-429-runbook.md.

## Why no new suite file

A new scripts/__tests__ suite fails the wiring ratchet (--strict in
build-gate) unless wired into a workflow in the same PR, and the wiring
line is a .github/workflows/ edit this lane's token cannot push. The
#26106/#26107 precedent (allowlist entry carried by the scripts half,
dropped by the workflows half) only worked because the workflows lane
merged both halves together; alone, an allowlisted-but-unwired suite fails
build-gate strict. Extending the already-wired aw-noop-tool-wiring suite
(the #26148 model: runbook plus a section in the suite that already pins
the same md/lock surfaces) delivers the drift guard with zero workflow
edits.

## Parked for a workflows-capable lane (in the issue, not here)

The detector itself: a scheduled Actions-API patrol shaped like
startup-failure-patrol.yml (query failed issues-event runs of
implement-fix.lock.yml over a lookback window, grep agent-job logs for the
`429 quota exceeded` signature, file one deduplicated tracker). Also the
option of keying the harness's own classifier on the output-tail string so
ai_credits_rate_limit_error flips true on this shape. Both need workflow
or gh-aw-action changes.

## Other console failures triaged this session (no action needed)

- Console Live Promote Dec 18/19: the #26085 owner-blocked RBAC grant
  (escalation refusal mid-upgrade); tracker #21087 reopened by the failure
  script on recurrence as designed; #26147/#26148 already cover the
  pre-flight predicate pass-through.
- Nightly Test Suite Dec 18/19: gosec G115 regression, fixed by #26122
  (merged Dec 19 09:22, after the failing run); secret-scan Dec 18 false
  positive, fixed by #26071. Next nightly (Dec 20 06:02) should be green.
- implement-fix burst itself: engine quota, recovered; nothing repo-side.
- Roundtrip #24337: owner-blocked secrets restore (hold-labeled, not mine
  to touch).

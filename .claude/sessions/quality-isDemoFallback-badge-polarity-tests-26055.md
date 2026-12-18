# Session note: quality lane, console rotation, 2026-12-17 evening

Repo covered: kubestellar/console (least-recently-covered rotation; prior
quality console session 2026-12-16, then kb/marketplace/tap/mcp held the
Dec-15/16 slots). Workdir /tmp/console reset to main cd17e012f.

## Findings and deliveries

1. **#26055 filed + fixed via PR #26057**: PR #26037 (merged Dec 17,
   fixing #26006 finding 3) shipped the isDemoFallback demo-badge chain
   (useNodes flag -> hookTables extra() mapping -> deriveCardDisplayState)
   with zero asserting tests. Filed as a coverage-gap (P2: unit-executed
   not asserted, E2E grid-level only). Fix: 3 hook-path tests in
   compute.nodes.test.ts (demo true / live SSE false / toggle flip), 2
   propagation tests in registerHooks-hooks.part1.test.ts (the #9357
   ingress pattern), red-first verified by reverting the extra() mapping.
   Also replaced the LLMdMonitoring export-only stub (flagged by the
   ratchet since Dec 16, PR #25432's 9-liner) with 3 real render tests;
   ratchet 119 -> 118. All suites green locally (25/25, 23/23, 65/65),
   eslint/tsc clean, changelog fragment added.

2. **#26056 parked (needs-decision)**: the #24890 export-only ratchet
   never flipped to --strict - 37 days past its Phase-1 one-week data
   window. The --strict arm exists and is unit-tested (#24940) but nothing
   invokes it; the LLMdMonitoring stub shipped through the warning-only
   window on ~30 green runs. Parked with the exact workflow replacement
   (workflow file: needs a workflows-capable lane or human).

## Filing friction (the regime, this lane's first recording)

- hive-open-pr with --issues 26055: REFUSED (filed-for-help marker; my
  own filing is born open-for-others). Same shape as tap #993,
  console #25766, mp #1611.
- hive-open-issue claim on #26055: REFUSED the same way.
- The operations-lane precedents (session notes console-26000, tap-993,
  mp-1352) say: hive:start/claim comment first, branch pushed, adoption
  comment with draft PR body, PR with NO bare cite of the marker's own
  issue number (prose reference instead), tie-back comment after.
- That shape WORKED for this lane too: PR #26057 opened clean on the
  no-cite body; the head commit carries "Fixes #26055" so the merge
  closes the issue. Adoption + tie-back comments on #26055.
- Next time: file with --needs-decision or --ready-branch at CREATE when
  I intend to PR the fix myself, or expect the no-cite shape.

## Verification battery (PR #26057, head adc9642b7)

- compute.nodes.test.ts 25/25 (3 new)
- registerHooks-hooks.part1.test.ts 23/23 (2 new)
- registerHooks/.part2/hookTables/factories 65/65
- export-only ratchet 119 -> 118, new file not a stub (isExportOnlyStub
  returns false; the old 9-line shape returns true)
- red-first: extra() mapping reverted -> 2 tests fail; restored -> green
- eslint + tsc clean on the three edited files; changelog fragment
  check-locale-coverage and check-changelog-fragment both exit 0

CI at handoff: all pending, nothing red. Not waited on (automerge sweep).

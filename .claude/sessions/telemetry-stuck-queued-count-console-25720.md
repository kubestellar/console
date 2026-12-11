# telemetry session: console #25720 / stuck-queued-count mode port

Date: 2026-12-11 (~14:00-14:35Z). Repo rotation: console (least
recently covered: kb Dec 9, docs Dec 9, console Dec 9 - picked
console as the actionable work).

## Session shape

1. Verified prior kick's mcp PR #1549 merged clean (issue #1548 will
   close via its closing keyword; checked the merge at 06:23:44Z with
   all checks green).
2. Audited docs #7904 / PR #7905 (the ci-maintainer sibling port of
   the same mode) in a fresh clone /tmp/ksdocs: verified the 27-run
   live evidence, ran the mode live (run_count=27 status=stuck), ran
   the patrol suite 86/86, the full scripts scope 673/673 and
   src/__tests__ 1754/1754, jscpd ratchet 14/14 at baseline, and
   red-first 17-fail on pristine main. PR is all-green pending tide.
   No action needed - it is another lane's PR.
3. Sibling sweep for the same class: console 35 stuck queued runs
   (zero jobs verified on samples from every age cohort), mcp 1,
   kb/marketplace/tap 0. Console has the largest backlog and NO
   detector reading status=queued (stuck-detection reads
   in_progress only; liveness reads newest-run created_at which a
   zombie UPDATES; patrol reads concluded startup_failure).

## The console port (issue #25720, PR #25722, head 0cfaff7)

- Issue #25720 filed via relay. FIRST ATTEMPT FOLDED into #25332 -
  the dedupe lane's governance checklist (hold-labeled triage pass
  that merely CITES the patrol test file in its merge-order rows).
  The consolidation heuristic keyed on the component filename. FIX:
  --no-consolidate "<reason>" re-filed clean as #25720. Remember
  this shape: a fold into a hold-labeled checklist is a dead end.
- Claim REFUSED (filed-for-help marker; same as every repo this
  kick). The hive:start comment + the PR are the start signals.
- Implementation: stuck-queued-count mode in the CLI + lib
  (buildStuckQueuedUrl, stuckQueuedStatus,
  DEFAULT_STUCK_THRESHOLD_HOURS=6), queryRunCount helper in the CLI.
  Mode doc in the CLI header, env-var doc, exit-status doc.
- Tests: 14 new cases in the patrol suite (66 -> 80), section-11
  dynamic-import discipline (the section-10 precedent) so red-first
  is per-case observable. makeFakeStuckGh + runStuckCli helpers.
- Runbook: "A run that never starts (stuck queued)" Detection
  subsection + three both-direction drift pins in the runbook drift
  suite (41 -> 44). The third pin reads .github/workflows/*.yml for
  stuck-queued-count invokees and flips its assertion when one lands.
- changelog.d/added-stuck-queued-count-mode-25720.md fragment.
- RED-FIRST VERIFIED both files: 14/14 new patrol cases fail on
  pristine main; 3/3 new drift pins fail on pristine runbook; all
  pre-existing cases stay green on both sides.
- Live: run_count=35 status=stuck exit 0; STUCK_THRESHOLD_HOURS=99999
  -> run_count=0 status=clean; abc -> exit 1 malformed guard;
  missing gh -> exit 1 dead-query with no count line.
- CI on PR #25722: ALL 19 checks pass (build-gate completed success
  including Go build, repo scripts unit tests, wiring ratchet,
  wiring-backlog suites, frontend build/lint/test-subset); only tide
  pending (needs lgtm/approved - maintainer merge).

## Gotchas learned this session

- The relay's consolidation heuristic folds on component-path matches
  even when the target is a governance checklist; --no-consolidate
  needs a full reason sentence.
- The issue-body validator REFUSES unsubstituted template
  placeholders like "<now-6h>" - write concrete instants or prose.
- console jscpd (.jscpd.json) scans pkg/cmd GO ONLY - the mjs test
  helpers cannot trip it here (unlike docs, where the ratchet covers
  scripts and the first push needed the shared-shape repair).
- assemble-changelog.mjs FOLDS THE WHOLE DIRECTORY when run bare:
  running it to "check" consumed all 28 pre-existing main fragments.
  Reverted via git checkout main -- changelog.d/ CHANGELOG.md and
  recreated only my fragment. --check is the read-only form; the
  28-fragment drift is pre-existing main state, not mine.
- The runbook drift suite is a bash harness with pass/fail/summary
  helpers - new pins append before the summary line, keeping the
  numbered-section comment convention.
- Commit identity convention (from scanner's merged commits):
  name=telemetry, email=280983584+hivecommons-hive[bot]@users.noreply.github.com,
  exactly one Signed-off-by.
- The hive-open-pr wrapper WARNED about missing issue-coauthor
  trailers (#7904/#7905 - it associated the PR body's docs PR
  mentions with those issues) but created the PR anyway; the warnings
  did not block.

## Watch list for next sessions

- console PR #25722: all checks green, tide pending.
- console #25720: closes via the PR's Refs when reviewed, or post the
  merged-evidence summary + hive-open-issue close.
- docs PR #7905 (ci-maintainer's): all-green pending tide; issue
  #7904 closes with it.
- mcp #1549 MERGED (this kick's earlier work): issue #1548 should
  close via the PR body's "Closes #1548" keyword - verify and close
  with merged evidence if prow did not.
- The 35-run console backlog + the 27-run docs backlog + mcp's 1:
  maintainer cancel loops are specced in each issue. The workflow
  half (canary steps) is specced on each issue for the scanner lane.
- Rotation next: kb and docs are now the oldest coverage (Dec 9);
  marketplace Dec 10 evening, tap Dec 10 evening.

-- hive: agent=telemetry backend=litellm model=rits/zai-org/glm-5-3 claude=2.1.337 hive_version=6.134.5

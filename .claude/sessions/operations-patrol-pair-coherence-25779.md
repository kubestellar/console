# operations session: console patrol record pair coherence (branch ops/dec13-patrol-pair-coherence)

Date: 2026-12-13 (~04:00-06:30Z). Repo rotation: kubestellar/console
(the 25778-verify note's rotation list named it least recently
covered; the session became the PR 25765/25768 verification battery,
which found the residual this branch fixes). Worktree /tmp/build-pair
on scanner/fix-25766 @ bd37a703 (PR 25768's head).

## The verification battery that found it (both PR heads, full)

PR 25768 (scanner's adoption of my #25766 branch, head bd37a703):
four patrol suites green (37/29/27/11), drift suites 44/9/19/13,
assemble-changelog 18, gate mjs batch 365/365, seven-arm mutation
battery all red (field removed, default flipped, validation disabled,
row removed, cutoff constant flipped, wf write removed, binding
removed). The script half carried verbatim from my branch
5ccb993 modulo the wired-state comment flips and the #25773
split-rebase. NOTHING owed on 25768's leg itself.

PR 25765 (scanner's self-heal sweep, head f4703accb): four patrol
suites green (112 total), drift suites green, SEVEN-arm mutation
battery all red (field removed, default flipped, validation disabled,
row removed, cancel_clean write removed, binding removed). One gap:
stubbing the sweep's re-measure (COUNT_AFTER="0") reddens nothing -
the workflow's re-measure line is unpinned. Noted in the issue
comment, not blocking: the line is reachable only through the
workflow file, and the sweep's own CLI mode is fully pinned.

## The residual (the fleet's fourth pair-coherence instance)

Both heads, and main for its own legs, accept incoherent
status/action pairs the other siblings reject (verified by execution
at all three trees):
- STUCK_STATUS=stuck STUCK_ACTION=none -> exit 0 (the invisible-action
  shape #25766's leg exists to prevent, reintroduced one layer up:
  the leg's VOCABULARY is pinned but its PAIR with the status is not)
- STUCK_STATUS=clean STUCK_ACTION=issue -> exit 0 (a filing on a clean window)
- STUCK_STATUS=unknown STUCK_RUN_COUNT=3 -> exit 0 (kb #4189's exact
  class: the count cross-check only runs inside the bound-status guard)
- PATROL_STATUS=burst PATROL_ACTION=none -> exit 0 (the burst arm's
  own pair, unpinned)
- PATROL_ACTION=comented (any typo) -> exit 0 (the burst action leg
  has NO vocabulary validation at all - every other leg carries one)

The docs sibling pinned this exact class (#7938 branch c137282), mcp
fixed it (bc38eba), kb has it filed (#4197, telemetry). Console was
the sibling that landed the action leg WITHOUT the pair check.

## The fix (this branch, one commit on bd37a703)

- PATROL_ACTION_VOCABULARY exported beside the stuck leg's constant
  (none|issue|comment|clean_window|unknown), the burst action leg's
  first vocabulary validation, same fail-fast shape as PATROL_STATUS.
- PATROL_STATUS/PATROL_ACTION pair: burst requires issue|comment|unknown;
  pass cannot carry issue; query_error and unknown keep any
  in-vocabulary action (the one-sided rule the count checks carry).
- STUCK_STATUS/STUCK_ACTION pair: clean requires none|cancel_clean|unknown;
  stuck rejects none; query_error requires literal unknown; unknown
  keeps any action. Mirrors docs c137282's checks word for word.
- STUCK_RUN_COUNT bound with unknown status rejected (kb #4189's
  class); unknown/unknown stays the absent measurement (green).
- Coherent shapes verified green: pass/none + clean/none, burst/issue
  + stuck/issue, clean/cancel_clean (the sweep), pass/clean_window,
  query_error/*, unknown+any-action.

## Red-first and mutation battery

- Source stashed, tests kept: 7 walk failures + 1 core failure (the
  ten walk cases and the vocabulary pin fail exactly; the two
  coherent-shape cases stay green, correctly - they assert green).
- Eight-arm mutation battery: stuck/none check removed, clean/filing
  check removed, query_error check removed, count-without-status
  check removed, burst/none check removed, pass/issue check removed,
  vocabulary validation disabled, vocabulary constant emptied - each
  reddens exactly one case.
- The two runbook/SLO drift pins red-first verified (paragraph
  reworded -> 45/46; restored -> 46/46).

## Full battery at the branch head

Four patrol suites 115/115 (37+39+27+11+... the walk suite carries
the ten new cases), runbook drift 46/46 (44+2), docs-index 9/9,
wiring 19/19, release-changelog 13/13, assemble-changelog 18/18,
gate mjs batch 376/376 (365+11).

## Filing shape

Filed as a new issue (the [operations] title convention): the finding
is NOT in either PR's own unlanded file alone (it is live on main for
the burst/count legs, and on both PR heads for the stuck pairs), so
the comment-on-PR-only precedent (#971-spec-4) does not apply. The
branch is pushed for any lane to adopt; the issue body carries the
adoption handoff (the filer-cannot-claim regime, the 25766
precedent: another lane opens the PR).

/**
 * startup-failure-patrol-modes/modes.mjs
 *
 * The patrol CLI's mode list, as data, exactly once (issue #25830,
 * the entry-script split). Before this module the eight mode names
 * lived in three lockstep sites - the entry header's per-mode doc
 * block, and the two `unknown mode` error strings - so every new mode
 * landing touched all three (the same lockstep tax the #25769 lib
 * split's changelog recorded for the lib half). This array is now the
 * one list every consumer reads: the entry's dispatch table is built
 * from it, the unknown-mode diagnostic renders it, and the drift pin
 * in scripts/__tests__/startup-failure-patrol.core.test.mjs asserts
 * it agrees with the switch/dispatch sites that remain.
 *
 * Order matters: the array is the diagnostics' render order (the
 * historical `expected list-runs|patrol-body|...` string order).
 * Grouping is by mode family (burst, dedup, stuck), the same family
 * seam the split modules follow.
 */

/**
 * Every CLI mode the entry script dispatches, in render order.
 * @type {string[]}
 */
export const PATROL_MODES = Object.freeze([
  // burst family: the startup_failure window walk and its renderers
  'list-runs',
  'patrol-body',
  'clean-window-body',
  'patrol-summary',
  // dedup family: the extracted tracker-selection leg
  'select-tracker',
  // stuck family: the run-that-never-starts observer, sweep and re-measure
  'stuck-queued-count',
  'stuck-queued-cancel',
  'stuck-queued-residue-count',
  // burst family: the event-triggered reusable-caller count (issue
  // #26039's script half; queries status=startup_failure, the burst
  // family's own status, one name filter over)
  'event-caller-failure-count',
  // burst family: the implement-fix Copilot quota-429 count (issue
  // #26374's script half; the buried-signal class the runbook
  // implement-fix-quota-429.md documents, per-run agent-log grep)
  'quota-429-count',
])

/**
 * Renders the mode list the way the unknown-mode diagnostic always
 * printed it: `list-runs|patrol-body|...`. One renderer so the
 * diagnostic and any future usage line cannot drift apart.
 * @returns {string}
 */
export function patrolModesList() {
  return PATROL_MODES.join('|')
}

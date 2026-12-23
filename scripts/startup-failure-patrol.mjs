#!/usr/bin/env node
/**
 * CLI entry point for the Actions-API `startup_failure` patrol (issue
 * #25210, the workflows-lane half of the maintainer's 2026-12-08
 * decision: "Route: the workflow-applier lane ... plus the App's
 * workflows permission. Do not weaken the workflows to work around
 * it."). The pure half lives in
 * scripts/lib/startup-failure-patrol.mjs; this file holds the process
 * plumbing, mirroring the lib-plus-thin-CLI convention
 * scripts/perf-regression-issue.mjs established for the perf gate.
 *
 * Modes:
 *   node scripts/startup-failure-patrol.mjs list-runs
 *     Queries the Actions API for runs concluded `startup_failure`,
 *     filters to the burst class (event `pull_request_target`, applied
 *     server-side by the --jq projection) and the last LOOKBACK_HOURS
 *     hours (default 26), and prints one TSV line per run:
 *     <run-id>\t<workflow-name>\t<created-at>\t<branch>.
 *     Prints nothing (exit 0) when the window is clean. Exits 1 on a
 *     failed query so a dead patrol never reports a false all-clear.
 *   node scripts/startup-failure-patrol.mjs patrol-body
 *     Renders the markdown body for the burst issue/comment from the
 *     TSV on stdin (the output of list-runs).
 *   node scripts/startup-failure-patrol.mjs clean-window-body
 *     Renders the resolution-comment body a clean window (run_count 0)
 *     posts on the still-open burst-tracking issue: the tracker's
 *     close condition ("the burst clears and a patrol window reports
 *     a clean pass") has no detector for its second half while every
 *     post-list workflow step is gated on run_count != '0'. Does NOT
 *     post the all-clear comment and close the tracker (the
 *     recurring-report generators' dedupe-and-close convention), with
 *     the comment as the recorded evidence.
 *   node scripts/startup-failure-patrol.mjs patrol-summary
 *     Emits the single-line structured outcome record
 *     `PATROL_SUMMARY: {status,run_count,stuck_status,stuck_run_count,lookback_hours,action,stuck_action,event_caller_status,event_caller_run_count,event_caller_action}`
 *     (level prepended; the stuck and event-caller legs default to
 *     "unknown" when that arm's measurement is not bound - see
 *     STUCK_STATUS / EVENT_CALLER_STATUS below),
 *     plus the $GITHUB_STEP_SUMMARY table when that variable is set.
 *     Meant for the workflow's final `if: always()` step so the record
 *     appears on every exit path: the patrol is the only detector for
 *     its class, so its own outcome record is the one place a
 *     silently skipped or failing patrol would otherwise leave nothing
 *     grep-able behind.
 *   node scripts/startup-failure-patrol.mjs select-tracker
 *     The dedup-selection leg (issue #25598, the accepted
 *     console-marketplace#1245 class, console instance): the
 *     search-then-reduce block the five alerting workflow sites each
 *     pasted inline (workflow-failure-issue.yml's check step,
 *     main-broken.yml's incident check, scheduled-workflow-liveness's
 *     check step, and this patrol's own burst and clean-window steps),
 *     extracted once so the copies cannot drift again - the class
 *     already fired in three sibling repositories. Reads SEARCH_TITLE
 *     (required) and LABEL (default "workflow-failure"), runs the
 *     gh issue list query with the reduce-to-one jq (a multi-match
 *     reduces to the OLDEST open tracker and warns on stderr naming
 *     every match), and prints ONLY the selected issue number on
 *     stdout - empty stdout with exit 0 when no open issue carries
 *     the title, so every caller collapses to one invocation plus its
 *     own exists/issue_number handling. A failed or unparseable
 *     query is fatal (exit 1): a dead dedup must never read as
 *     no-open-issue.
 *   node scripts/startup-failure-patrol.mjs stuck-queued-count
 *     The stuck-run observer (issue #25720, the run-that-never-starts
 *     class, the port of kubestellar-mcp's stuck-queued-count #1552
 *     and docs' #7905): counts the repository's workflow runs that
 *     are STILL `queued` older than a threshold. No existing detector
 *     can see this class - stuck-detection.yml queries runs with
 *     status == "in_progress" (a never-started run has no
 *     in_progress run either), the liveness patrol reads each
 *     workflow's newest run created_at (a zombie queued run UPDATES
 *     that timestamp, so a stuck workflow reads as alive), list-runs
 *     queries runs that CONCLUDED startup_failure, and
 *     workflow-failure-issue.yml fires on a completed run's failure
 *     conclusion. A run that never starts has no conclusion, no jobs
 *     and no events, so it sits invisible in the Actions tab forever
 *     while a PR-gating workflow stuck this way would block its
 *     merge with a pending check no gate can red. The live
 *     instances: 35 runs in this repository, oldest created
 *     2026-03-05, all with zero jobs ever created. Queries
 *     repos/<repo>/actions/runs?status=queued&created=*..<before>
 *     (the server-side window excludes legitimately-queued young
 *     runs: this repository's queue latency is ~0s, so
 *     STUCK_THRESHOLD_HOURS defaults to 6, far above any legitimate
 *     delay) and prints one `run_count=<N>` line where N is the
 *     API's server-computed total_count (per_page=1, the same
 *     exact-total mechanism the walk's whole-window probe uses). A
 *     non-zero count is the DETECTED state and still exits 0: the
 *     alarm branch (filing the stuck-run issue, exiting 1 to red
 *     the caller) belongs to the caller. A failed or unparsable
 *     query exits 1 with no count line, so a dead query can never
 *     read as a clean window.
 *   node scripts/startup-failure-patrol.mjs stuck-queued-residue-count
 *     The post-sweep re-measure (issue #25756, the re-measure defect
 *     run 49086980681 exposed): the sweep's cancel POST is
 *     asynchronous on GitHub's side - a run keeps status=queued until
 *     the cancel lands, and for runs that never started (zero jobs)
 *     the transition can take arbitrarily long or never complete, so
 *     a re-measure with stuck-queued-count re-reads the pre-transition
 *     state by construction and cannot distinguish "still queued"
 *     from "cancel accepted but not landed" (measured live
 *     2026-12-13: all 35 zombies answered 409 already-cancelled on
 *     every sweep yet still read status=queued, and the tracker body
 *     the re-measure filed said "cancelled 35 of them and 35 remain
 *     queued"). This mode reads the SAME server-side window but
 *     classifies each run by the sweep's own convergent semantics: a
 *     run counts as RESOLVED RESIDUE when it has zero jobs AND its
 *     cancel endpoint answers 409 (already cancelled) or 404 (gone) -
 *     the exact statuses stuck-queued-cancel counts as done. A run
 *     with jobs (a runner-capacity wait, #25788), a live cancel path,
 *     or any query failure counts as remaining, so the alarm contract
 *     is unchanged for anything the sweep could not clear. Prints one
 *     `resolved=<id> <why>` or `jobs_waiting=<id> jobs=<n>` line per
 *     classified run plus `run_count=<N>` (the remaining count) and
 *     `status=<clean|stuck|query_error>`; exits 0 on a successful
 *     walk whether N is zero or non-zero (the alarm branch belongs to
 *     the caller) and 1 on a dead list query, so a dead re-measure
 *     can never read as a resolved window.
 *   node scripts/startup-failure-patrol.mjs event-caller-failure-count
 *     The event-triggered reusable-caller observer (issue #26039's
 *     script half, widened to the seven-member class by #26123):
 *     counts the seven event-triggered workflows that
 *     delegate their entire job body to a kubestellar/infra reusable
 *     at a pinned SHA (add-help-wanted, ai-fix, assignment-helper,
 *     copilot-dco, feedback, greetings, label-helper - the watch
 *     table EVENT_CALLER_WATCH_TABLE) whose runs concluded
 *     `startup_failure` in the EVENT_CALLER_WINDOW_HOURS window
 *     (default 26). The class boundary keys on the event, not the
 *     whole trigger set: a dual-trigger workflow (greetings, ai-fix
 *     also carry pull_request_target) stays in the class because the
 *     burst projection's server-side event filter covers its prt
 *     runs only, never its issues-event runs. No existing detector
 *     can see this class: the
 *     alert's watch list cannot carry them for startup failures (no
 *     downstream workflow_run run ever starts for such a source,
 *     console-kb#3980), list-runs filters to the
 *     pull_request_target burst class by design, the liveness table
 *     watches schedule:-bearing files only, and the stuck-queued
 *     window holds runs that never concluded. The class has two
 *     confirmed multi-day instances in this repository, both ended
 *     by manual filing: label-helper 2026-06-10..11 (~700 runs,
 *     #17739/#17729) and feedback + label-helper 2026-07-02..05
 *     (88 + 39 runs, #20190), plus the four Greetings issues-event
 *     startup_failure runs of 2026-06-30..2026-07-01 the
 *     five-member table counted as zero (the #26123 widening's own
 *     motivating instance). Queries the repository-wide runs
 *     endpoint with status=startup_failure and a server-side
 *     created=<since>..<until> window (both bounds server-side, the
 *     burst walk's fetchWholeWindowPage bound - an open-ended page
 *     would serve the repository's newest matching runs, not the
 *     window's), with the watch-table name filter
 *     riding the --jq projection (the RUNS_JQ split, one filter
 *     over), pages on the RAW count (a full mixed page is the
 *     incident shape), stops on the first partial page, and fails
 *     LOUDLY on a page-cap-exhausted walk (a truncated window must
 *     never read as a clean one - the #25472 contract). Prints
 *     `run_count=<N>` and `status=<clean|detected|query_error>`; a
 *     non-zero count is the DETECTED state and still exits 0 (the
 *     alarm branch belongs to the caller); a failed or unparsable
 *     query or a malformed EVENT_CALLER_WINDOW_HOURS exits 1 with no
 *     count line, so a dead query can never read as a clean window.
 *
 * Required env vars (mirroring the alert workflow's context):
 *   REPOSITORY      - e.g. "kubestellar/console"
 *   PATROL_STATUS   - patrol-summary only: "pass" (query succeeded,
 *                     zero runs - a clean window), "burst" (query
 *                     succeeded, one or more runs - the patrol
 *                     detected its class; the record marks the
 *                     incident, not a patrol failure), or
 *                     "query_error" (the list step's query failed)
 *   RUN_COUNT       - patrol-summary only: the list step's run_count
 *                     output, or the literal "unknown" after a failed
 *                     query so the record can never be read as a
 *                     clean zero
 * Optional:
 *   LOOKBACK_HOURS  - lookback window (default 26)
 *   NOW             - override the clock for the window and the
 *                     timestamp line (used by tests)
 *   PATROL_RUN_URL  - link to the patrol run, appended to the body
 *   PATROL_ACTION   - patrol-summary only: what the workflow did
 *                     about the window ("none", "issue", "comment",
 *                     "clean_window", "skipped"); defaults to
 *                     "unknown". Must agree with PATROL_STATUS: a
 *                     burst requires a filing action (issue or
 *                     comment), a pass requires none, clean_window
 *                     or unknown - a disagreeing pair exits 1
 *   STUCK_STATUS    - patrol-summary only: the "Check for stuck
 *                     queued runs" step's stuck-window verdict
 *                     ("clean", "stuck", or "query_error"). Optional:
 *                     unset means no stuck measurement was bound in
 *                     this run's wiring, and the record carries
 *                     "unknown" - never "clean" - for both stuck
 *                     legs. A set value is validated against the
 *                     stuckQueuedStatus vocabulary; a typo exits 1
 *                     instead of emitting a record nothing can
 *                     interpret.
 *   STUCK_RUN_COUNT - patrol-summary only: the stuck window's
 *                     run_count output, or the literal "unknown"
 *                     after a failed query. Must agree with
 *                     STUCK_STATUS (0 pairs with clean, a positive
 *                     integer with stuck, "unknown" with
 *                     query_error); a disagreeing pair exits 1.
 *   STUCK_ACTION    - patrol-summary only: what the stuck arm did
 *                     about the stuck window ("none" for a measured
 *                     clean window, "issue" when the stuck step's
 *                     alarm branch filed the tracker, "comment" when
 *                     it appended to one, "cancel_clean" when the
 *                     self-heal sweep cleared the window). Optional:
 *                     unset means no stuck action was bound in this
 *                     run's wiring, and the record carries "unknown"
 *                     - never "none", the same absent-measurement
 *                     polarity the other stuck legs carry. A set
 *                     value is validated against the
 *                     STUCK_ACTION_VOCABULARY; a typo exits 1.
 *                     Must agree with STUCK_STATUS: a stuck window
 *                     requires a filing or sweeping action (never
 *                     none), a clean window only reaches the arm
 *                     that filed nothing (none, cancel_clean or
 *                     unknown), a query_error requires the literal
 *                     unknown, and an unknown status keeps any
 *                     in-vocabulary action - a disagreeing pair
 *                     exits 1.
 *   EVENT_CALLER_STATUS    - patrol-summary only: the "Check for
 *                     event-caller startup failures" step's
 *                     event-caller-window verdict ("clean",
 *                     "detected", or "query_error"). Optional:
 *                     unset means no event-caller measurement was
 *                     bound in this run's wiring, and the record
 *                     carries "unknown" - never "clean" - for the
 *                     event-caller legs. A set value is validated
 *                     against the eventCallerStatus vocabulary; a
 *                     typo exits 1 instead of emitting a record
 *                     nothing can interpret.
 *   EVENT_CALLER_RUN_COUNT - patrol-summary only: the event-caller
 *                     window's run_count output, or the literal
 *                     "unknown" after a failed query. Must agree
 *                     with EVENT_CALLER_STATUS (0 pairs with clean,
 *                     a positive integer with detected, "unknown"
 *                     with query_error); a disagreeing pair exits 1.
 *   EVENT_CALLER_ACTION    - patrol-summary only: what the
 *                     event-caller arm did about the event-caller
 *                     window ("none" for a measured clean window,
 *                     "issue" when the event-caller step's alarm
 *                     branch filed the tracker, "comment" when it
 *                     appended to one). Optional: unset means no
 *                     event-caller action was bound in this run's
 *                     wiring, and the record carries "unknown" -
 *                     never "none", the same absent-measurement
 *                     polarity the other arm legs carry. A set
 *                     value is validated against the
 *                     EVENT_CALLER_ACTION_VOCABULARY; a typo exits
 *                     1. Must agree with EVENT_CALLER_STATUS: a
 *                     detected window requires a filing action
 *                     (never none), a clean window only reaches the
 *                     arm that filed nothing (none or unknown), a
 *                     query_error requires the literal unknown, and
 *                     an unknown status keeps any in-vocabulary
 *                     action - a disagreeing pair exits 1.
 *   SEARCH_TITLE    - select-tracker only: the exact issue title to
 *                     dedup against (required; exported so the --jq
 *                     filter reads it via env.SEARCH_TITLE, the same
 *                     shell-injection hardening #13720 established
 *                     for the inline form)
 *   LABEL           - select-tracker only: the label filter of the
 *                     dedup query (default "workflow-failure", the
 *                     label every alerting site filters on;
 *                     main-broken passes its incident label)
 *   DEDUP_RUNBOOK_URL - select-tracker only: the runbook citation the
 *                     multi-match warning appends (default
 *                     docs/runbooks/scheduled-workflow-alert-gap-
 *                     remaining.md)
 *   GH              - override the gh binary (used by tests)
 *   POLICY_CUTOFF   - list-runs only: ISO-8601 instant used as the
 *                     burst cutoff when the repository Actions policy
 *                     lookup gives none (the "configurable date"
 *                     fallback). Defaults to
 *                     DEFAULT_POLICY_CUTOFF_ISO; a malformed value
 *                     fails the patrol (never silently widens it).
 *   STUCK_THRESHOLD_HOURS - stuck-queued-count, stuck-queued-cancel
 *                     and stuck-queued-residue-count: how old a run
 *                     still in `queued` must be before it counts as
 *                     stuck (default 6; this repository's queue
 *                     latency is ~0s, so 6h is far above any
 *                     legitimate delay while still catching a
 *                     same-day zombie). A malformed value exits 1
 *                     rather than silently widening or narrowing
 *                     the window (the same contract LOOKBACK_HOURS
 *                     carries).
 *   EVENT_CALLER_WINDOW_HOURS - event-caller-failure-count only: the
 *                     lookback window for the event-triggered
 *                     reusable-caller class (default 26, a separate
 *                     constant from LOOKBACK_HOURS; see
 *                     DEFAULT_EVENT_CALLER_WINDOW_HOURS). A
 *                     malformed value exits 1 rather than silently
 *                     widening or narrowing the window (the same
 *                     contract the other windows carry).
 *   STUCK_CANCEL_MAX_PAGES - stuck-queued-cancel and
 *                     stuck-queued-residue-count only: the page-walk
 *                     bound the bounded id walk reads (default 10
 *                     pages at 100 runs per page; a count beyond the
 *                     walk is classified by later patrol runs, so a
 *                     partial walk converges).
 *
 * Exit status: list-runs 0 on a successful query (an empty window is a
 * clean window, not a failure) and 1 on a failed query; patrol-body
 * and clean-window-body 0 on success, 1 on a missing env var;
 * patrol-summary 0 when PATROL_STATUS is "pass" or "burst" and 1 on
 * "query_error" or any other value, so a step wired with
 * `if: always()` still surfaces the query failure through the job
 * conclusion; the stuck legs carry the same rule into that exit: a
 * bound STUCK_STATUS of "query_error" returns 1 (the summary step
 * must not wash out the stuck step's own red) while "stuck" is the
 * detected state and returns 0 (the alarm exit belongs to the stuck
 * step that filed the tracker); select-tracker 0 on a successful query whether or not
 * an open tracker matched (no-open-issue is an output, printed as
 * empty stdout, not a failure) and 1 on a failed or unparseable
 * query, so a dead dedup never reads as no-open-issue;
 * stuck-queued-count 0 on a successful query whether the count is
 * zero or non-zero (a non-zero count is the detected state, the
 * alarm branch is the caller's) and 1 on a failed or unparsable
 * query or a malformed STUCK_THRESHOLD_HOURS, so a dead query can
 * never read as a clean window; stuck-queued-cancel 0 on a clean
 * sweep whether or not anything was cancelled (a non-zero
 * cancelled_count is the self-heal working, a non-zero
 * refused_count is terminal residue the endpoint cannot move,
 * issue #25804 - neither is a mode failure, the alarm branch is the
 * caller's) and 1 on a failed list query or any cancel that failed
 * outright; stuck-queued-residue-count carries the same polarity (0
 * on a successful walk whether the remaining count is zero or
 * non-zero, 1 on a failed list query so a dead re-measure can never
 * read as a resolved window); event-caller-failure-count 0 on a
 * successful walk whether the count is zero or non-zero (a non-zero
 * count is the detected state, the alarm branch is the caller's) and
 * 1 on a failed or unparsable query, a malformed
 * EVENT_CALLER_WINDOW_HOURS, or a page-cap-exhausted walk, so a dead
 * or truncated query can never read as a clean window.
 *
 * Stdout-only structured output: no exporter, metrics backend, or
 * off-box data flow is added. The query uses `gh api` with the
 * workflow's own token, projected server-side by a --jq expression so
 * the child's stdout stays in kilobytes (the raw 2026-12-04/05 burst
 * page exceeded execFileSync's 1 MiB default maxBuffer on page 1,
 * before pagination ran).
 *
 * #25830 split note: the eight mode arms no longer live here. The
 * entry is a thin dispatch table over the mode-family modules under
 * scripts/lib/startup-failure-patrol-modes/ (burst, dedup, stuck -
 * the same family seams the arm bodies already followed), the shared
 * env-parsing helpers live in that directory's env module, and the
 * mode list itself is data in its modes module - one list the
 * unknown-mode diagnostic renders and the drift test pins, replacing
 * the three lockstep sites every new mode landing used to edit (the
 * header doc block below names each mode once, in prose, not as the
 * diagnostic's contract).
 */
import { PATROL_MODES, patrolModesList } from './lib/startup-failure-patrol-modes/modes.mjs'
import {
  runListRuns,
  runPatrolBody,
  runCleanWindowBody,
  runPatrolSummary,
  runEventCallerFailureCount,
  runQuota429Count,
} from './lib/startup-failure-patrol-modes/burst.mjs'
import { runSelectTracker } from './lib/startup-failure-patrol-modes/dedup.mjs'
import {
  runStuckQueuedCount,
  runStuckQueuedCancel,
  runStuckQueuedResidueCount,
} from './lib/startup-failure-patrol-modes/stuck.mjs'

/**
 * The mode handlers, keyed by mode name. One table, one key per
 * PATROL_MODES entry - the drift pin in the core suite asserts the
 * key set and PATROL_MODES agree exactly, so a mode landing without
 * its handler (or a handler nothing dispatches to) fails the suite
 * instead of failing at 08:13 UTC.
 * @type {Record<string, (mode: string, env: object, stdout: object) => number>}
 */
const MODE_HANDLERS = {
  'list-runs': runListRuns,
  'patrol-body': runPatrolBody,
  'clean-window-body': runCleanWindowBody,
  'patrol-summary': runPatrolSummary,
  'select-tracker': runSelectTracker,
  'stuck-queued-count': runStuckQueuedCount,
  'stuck-queued-cancel': runStuckQueuedCancel,
  'stuck-queued-residue-count': runStuckQueuedResidueCount,
  'event-caller-failure-count': runEventCallerFailureCount,
  'quota-429-count': runQuota429Count,
}

export function main(mode, env = process.env, stdout = process.stdout) {
  const handler = MODE_HANDLERS[mode]
  if (handler === undefined) {
    process.stderr.write(
      `startup-failure-patrol.mjs: unknown mode '${mode}' (expected ${patrolModesList()})\n`,
    )
    process.exit(1)
  }
  return handler(mode, env, stdout)
}

// Run only when invoked directly (node --test imports the module for
// coverage attribution without running the CLI).
//
// process.exitCode, not process.exit(): stdout.write on a pipe is
// asynchronous past the OS pipe buffer (64 KiB on Linux), and a burst
// window's list-runs output is large exactly when the patrol matters
// (the slice walk's report for the 2026-12-09 1082-run window is
// ~262 KB; the workflow captures it with RUNS=$(node ...), a pipe
// consumer slower than the writer). process.exit() fires the moment
// main() returns and kills any write still queued, silently
// truncating the patrol's report mid-window - exactly the truncation
// the walk's cap contract exists to prevent, reintroduced on the
// write side (#25593 found the same race on the plain page walk).
// Setting exitCode lets the event loop drain stdout before the
// process exits, while keeping the exit status identical. The
// process.exit(1) calls inside main() are error paths whose only
// pending stdout is a diagnostic already written to stderr.
if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = main(process.argv[2])
}

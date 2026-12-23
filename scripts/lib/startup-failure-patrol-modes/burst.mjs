/**
 * startup-failure-patrol-modes/burst.mjs
 *
 * The burst family of the patrol CLI's modes (issue #25830, the
 * entry-script split): `list-runs` (the startup_failure window walk
 * with its slice-walk completeness contract), `patrol-body` and
 * `clean-window-body` (the two markdown renderers' CLI wrappers),
 * and `patrol-summary` (the single-line structured outcome record
 * plus the step-summary table). Each handler carries the exact body
 * it had in the entry script's switch arm - moved verbatim, no
 * behaviour change - behind a `(mode, env, stdout)` signature the
 * entry's dispatch table calls.
 *
 * The page-walk helpers the list-runs arm reads (fetchPage, the
 * bounded walkPages, the whole-window probe) moved here with the arm
 * they exist for: they are the burst family's own plumbing, distinct
 * from the stuck family's bounded id walk (which lives in stuck.mjs
 * as its own extraction).
 */

import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import {
  buildRunsUrl,
  lookbackCutoff,
  filterRunsToWindow,
  filterRunsAfterCutoff,
  stripPageMarkers,
  renderPatrolBody,
  renderCleanWindowBody,
  buildPatrolSummaryRecord,
  patrolStatus,
  stuckQueuedStatus,
  eventCallerStatus,
  buildEventCallerFailureUrl,
  buildEventCallerJq,
  EVENT_CALLER_WATCH_NAMES,
  EVENT_CALLER_MAX_PAGES,
  quota429Status,
  buildQuota429RunsUrl,
  buildQuotaAgentJobsUrl,
  QUOTA_AGENT_JQ,
  QUOTA_MAX_PAGES,
  QUOTA_429_SIGNATURE,
  QUOTA_AGENT_JOB_NAME,
  hasMorePages,
  pageRunCount,
  pageWindowTotal,
  renderRunTsv,
  parseRunTsv,
  newestFirstRuns,
  RUNS_JQ,
  MAX_BUFFER_BYTES,
  MAX_PAGES,
  PATROL_SUMMARY_ROWS,
  PATROL_ACTION_VOCABULARY,
  STUCK_ACTION_VOCABULARY,
  EVENT_CALLER_ACTION_VOCABULARY,
  windowSlices,
  ENUMERATION_ITEM_LIMIT,
  MAX_SLICES,
  PER_PAGE,
} from '../startup-failure-patrol.mjs'
import { readFileSyncUtf8 } from './stdio.mjs'
import {
  requireEnv,
  lookbackHours,
  eventCallerWindowHours,
  quotaWindowHours,
  envNow,
  policyCutoffMs,
} from './env.mjs'

function fetchPage(ghBin, repository, sinceIso, page, untilIso = null) {
  const url = buildRunsUrl(repository, sinceIso, page, untilIso)
  // Server-side --jq projection: the raw runs page for the
  // 2026-12-04/05 burst exceeded 1 MiB, past execFileSync's 1 MiB
  // default maxBuffer, which killed list-runs with ENOBUFS on page 1
  // on exactly the burst day the patrol exists for. RUNS_JQ projects
  // to the four TSV fields plus the page_runs marker so the child's
  // stdout stays in kilobytes regardless of window size; the
  // maxBuffer bound covers the degenerate projected case.
  return execFileSync(ghBin, ['api', url, '--jq', RUNS_JQ], {
    encoding: 'utf8',
    maxBuffer: MAX_BUFFER_BYTES,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
}

/**
 * Fetches page 1 of the WHOLE window query, bounded at the walk's own
 * clock, for its total_count marker: the API serves the whole-window
 * total on any page of the query regardless of the enumeration
 * ceiling (the total is response metadata, not enumerated items), so
 * this single call both seeds the sub-ceiling walk (its page-1 output
 * is reused, not re-fetched) and decides whether the window needs
 * slicing. The bound at `untilIso` (the walk's NOW, floored to the
 * second) is what makes the total comparable to the slice walk's sum:
 * an open-ended `..*` probe would count runs created after NOW - runs
 * the lookback filter drops and no slice covers - and a live burst
 * would then look like a permanent slice shortfall (observed live
 * 2026-12-09: open-ended total 1124 vs bounded 1079, 45 runs created
 * between NOW and the walk's arrival at the last slice).
 */
function fetchWholeWindowPage(ghBin, repository, sinceIso, untilIso) {
  try {
    return fetchPage(ghBin, repository, sinceIso, 1, untilIso)
  } catch (err) {
    process.stderr.write(
      `startup-failure-patrol.mjs: list-runs: gh api failed for repo=${repository} page=1: ${err.message}\n`,
    )
    process.exit(1)
  }
}

/**
 * Walks up to MAX_PAGES pages of one [since, until] range (until
 * null = open-ended `..*`), starting from `firstPage` when provided
 * (the whole-window page 1 already fetched) and stopping on the first
 * partial page. Returns the per-page TSV, the summed raw count, and
 * a fatal diagnostic when the page cap is exhausted with no partial
 * page (the caller exits on it: a capped SLICE or sub-ceiling walk
 * must never report a truncated range as complete - the #25472
 * class's page-cap arm, homebrew-tap #905's contract).
 * @returns {{runLines: string[], fetchedTotal: number, fatalDiagnostic: string|null}}
 */
function walkPages(ghBin, repository, sinceIso, untilIso, firstPage) {
  const runLines = []
  let fetchedTotal = 0
  for (let page = 1; page <= MAX_PAGES; page++) {
    let pageTsv
    if (page === 1 && firstPage !== null) {
      pageTsv = firstPage
    } else {
      try {
        pageTsv = fetchPage(ghBin, repository, sinceIso, page, untilIso)
      } catch (err) {
        process.stderr.write(
          `startup-failure-patrol.mjs: list-runs: gh api failed for repo=${repository} page=${page}: ${err.message}\n`,
        )
        process.exit(1)
      }
    }
    runLines.push(pageTsv)
    // Raw runs collected so far, summed per page (pageRunCount is the
    // current page's raw count, BEFORE the event filter): this is the
    // number the verification compares against the API's total_count,
    // so it must count every fetched page exactly once.
    fetchedTotal += pageRunCount(pageTsv)
    if (!hasMorePages(pageRunCount(pageTsv))) break
    if (page === MAX_PAGES) {
      // Cap-exhausted walk of this range: fatal, with the numbers the
      // contract names (the slice walk re-tries with more slices; a
      // sub-ceiling walk has no retry left, so the diagnostic names
      // MAX_PAGES).
      return {
        runLines,
        fetchedTotal,
        fatalDiagnostic:
          `startup-failure-patrol.mjs: list-runs: page cap exhausted for repo=${repository} range=${sinceIso}..${untilIso ?? '*'}: fetched ${fetchedTotal} runs in ${MAX_PAGES} full pages; raise MAX_PAGES (currently ${MAX_PAGES} pages x ${PER_PAGE} runs) so the patrol reports the whole window - the burst class's oldest runs, which establish burst duration, are the ones a cap drops first (#846's page-ceiling class, one tier up; tap #905's contract)\n`,
      }
    }
  }
  return { runLines, fetchedTotal, fatalDiagnostic: null }
}


/**
 * The `list-runs` mode handler: the startup_failure window walk.
 * @param {string} mode - the invoked mode name
 * @param {object} env
 * @param {object} stdout
 * @returns {number} exit status
 */
export function runListRuns(mode, env, stdout) {
  const repository = requireEnv('REPOSITORY', env)
  const ghBin = env.GH || 'gh'
  const hours = lookbackHours(env)
  const now = envNow(env)
  const sinceIso = lookbackCutoff(hours, now)
  // ── The slice walk ────────────────────────────────────────────
  // The Actions API stops ENUMERATING a status+created-filtered
  // runs query after 1000 matched items: page 11 of per_page=100
  // returns total_count 0 / empty workflow_runs while the window
  // holds more (verified live on the 2026-12-09 window of 1082).
  // The whole-window total_count stays servable (it is response
  // metadata, not enumerated items), so the walk is: query the
  // whole window first (open-ended `..*`, one page) to learn its
  // total; when the total exceeds the enumeration limit, re-walk
  // the window as disjoint one-second-offset time slices (each
  // slice gets its own enumeration budget - the same shape
  // scripts/build-accm-history.mjs uses against GitHub Search's
  // 1000-result cap) and verify the slices' fetched sum against
  // the whole-window total before reporting. A mismatch stays
  // fatal (the #25472 class: never report a truncated window as
  // complete); slices are doubled (up to MAX_SLICES) while a
  // mismatch persists, and an exhausted slice count fails the
  // mode loudly. The whole-window probe and every slice are bounded
  // at the walk's own clock (NOW floored to the second): an
  // open-ended `..*` probe would count runs created after NOW -
  // runs the lookback filter drops and no slice covers - and a
  // live burst would read as a permanent slice shortfall.
  const untilIso = new Date(Math.floor(now.getTime() / 1000) * 1000)
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
  const openPage = fetchWholeWindowPage(ghBin, repository, sinceIso, untilIso)
  const windowTotal = pageWindowTotal(openPage)
  if (windowTotal === null) {
    process.stderr.write(
      `startup-failure-patrol.mjs: list-runs: the API response carried no window total to verify against for repo=${repository} since ${sinceIso}; verify the window total by hand - a walk without its total cannot prove completeness (#846's page-ceiling class, one tier up; tap #905's contract)\n`,
    )
    process.exit(1)
}
let runLines = []
let fetchedTotal = 0
if (windowTotal <= ENUMERATION_ITEM_LIMIT) {
  // Sub-ceiling window: the bounded page walk covers it; the
  // page-1 output is already in hand.
  const walked = walkPages(ghBin, repository, sinceIso, untilIso, openPage)
  runLines = walked.runLines
  fetchedTotal = walked.fetchedTotal
} else {
  // Over-ceiling window: slice it. Slice counts double from 2
  // until the fetched sum covers the whole-window total or
  // MAX_SLICES is exhausted; each slice walks up to MAX_PAGES
  // pages of PER_PAGE runs.
  let slices = 2
  for (;;) {
    const pairs = windowSlices(sinceIso, slices, now)
    let sliceFetched = 0
    const sliceLines = []
    for (const [sliceSince, sliceUntil] of pairs) {
      const walked = walkPages(ghBin, repository, sliceSince, sliceUntil, null)
      sliceLines.push(...walked.runLines)
      sliceFetched += walked.fetchedTotal
      if (walked.fatalDiagnostic !== null) {
        process.stderr.write(walked.fatalDiagnostic)
        process.exit(1)
      }
    }
    if (sliceFetched >= windowTotal) {
      runLines = sliceLines
      fetchedTotal = sliceFetched
      break
    }
    if (slices >= MAX_SLICES) {
      process.stderr.write(
        `startup-failure-patrol.mjs: list-runs: slice walk exhausted for repo=${repository}: the API reports ${windowTotal} startup_failure runs since ${sinceIso} but ${slices} slices fetched only ${sliceFetched}; the burst exceeds what the slice walk can enumerate - narrow LOOKBACK_HOURS or raise MAX_SLICES (currently ${MAX_SLICES} slices x ${MAX_PAGES} pages x ${PER_PAGE} runs) so the patrol reports the whole window (#846's page-ceiling class, one tier up; tap #905's contract)\n`,
      )
      process.exit(1)
    }
    slices *= 2
  }
}
// Final verification: whatever path was walked, the fetched raw
// total must cover the whole-window total (fetched can exceed it
// when a slice boundary lands mid-page on runs the lookback
// filter later drops; it can never be under it on a complete
// walk).
if (fetchedTotal < windowTotal) {
  process.stderr.write(
    `startup-failure-patrol.mjs: list-runs: walk truncated the window for repo=${repository}: the API reports ${windowTotal} startup_failure runs since ${sinceIso} but the walk fetched only ${fetchedTotal}; a capped walk must not report a truncated window as complete (#846's page-ceiling class, one tier up; tap #905's contract)\n`,
  )
  process.exit(1)
}
// The pagination markers are bookkeeping between fetchPage and
// this point; the list-runs contract is TSV-only (the workflow
// counts lines and pipes the output into patrol-body, neither of
// which can consume a marker line).
//
// newestFirstRuns before the write: (a) the slice walk
// concatenates its slices oldest-slice-first (each slice's own
// pages are newest-first within it), and the contract downstream
// - the workflow's grep -c . line count and the body renderer's
// drop-oldest byte budget - assumes globally newest-first; (b) a
// slice boundary landing mid-page serves the same run in two
// slices, so the raw concatenated stream can carry a run twice
// and overstate the window (the fetch-side verification tolerates
// fetched > total for exactly this reason; the report must not).
//
// filterRunsAfterCutoff after the window filter: a run created
// before the repository's pull_request_target policy existed is
// settled history, not current evidence, even when it falls inside
// the 26-hour lookback. Filtering it out here makes the workflow's
// run_count-based gate carry the "at least one post-policy
// startup_failure before filing" rule with no extra wiring: a
// window holding only pre-policy runs reads as a clean window
// (run_count 0), so it resolves a tracker instead of re-filing a
// settled burst (the 2026-12-10 re-filing).
const cutoffMs = policyCutoffMs(ghBin, repository, env)
stdout.write(
  renderRunTsv(
    newestFirstRuns(
      parseRunTsv(
        filterRunsAfterCutoff(
          filterRunsToWindow(stripPageMarkers(runLines.join('')), hours, now),
          cutoffMs,
        ),
      ),
    ),
  ),
)
return 0}

/**
 * The `patrol-body` mode handler: renders the burst issue/comment
 * body from the TSV on stdin.
 * @param {string} mode
 * @param {object} env
 * @param {object} stdout
 * @returns {number}
 */
export function runPatrolBody(mode, env, stdout) {
  const repository = requireEnv('REPOSITORY', env)
  const hours = lookbackHours(env)
  const now = env.NOW
    ? envNow(env).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC')
    : new Date().toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC')
  const tsv = readFileSyncUtf8()
  stdout.write(
    renderPatrolBody({
      repository,
      tsv,
      lookbackHours: hours,
      now,
      patrolRunUrl: env.PATROL_RUN_URL || '',
    }),
  )
  return 0}

  /**
   * The `clean-window-body` mode handler: renders the resolution
   * comment body a clean window posts on the open burst tracker.
   * @param {string} mode
   * @param {object} env
   * @param {object} stdout
   * @returns {number}
   */
export function runCleanWindowBody(mode, env, stdout) {
  const repository = requireEnv('REPOSITORY', env)
  const hours = lookbackHours(env)
  const now = env.NOW
    ? envNow(env).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC')
    : new Date().toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC')
  stdout.write(
    renderCleanWindowBody({
      repository,
      lookbackHours: hours,
      now,
      patrolRunUrl: env.PATROL_RUN_URL || '',
    }),
  )
  return 0}

  /**
   * The `patrol-summary` mode handler: emits the single-line structured
   * outcome record plus the step-summary table, after validating every
   * bound leg's vocabulary and pair coherence.
   * @param {string} mode
   * @param {object} env
   * @param {object} stdout
   * @returns {number}
   */
export function runPatrolSummary(mode, env, stdout) {
  const repository = requireEnv('REPOSITORY', env)
  const status = requireEnv('PATROL_STATUS', env)
  const runCount = requireEnv('RUN_COUNT', env)
  const hours = lookbackHours(env)
  // Validate the caller's status against the vocabulary the record
  // documents, so a typo in the workflow's env wiring fails the
  // step instead of emitting a record nothing can interpret.
  const normalized = patrolStatus(status === 'pass' ? 0 : status === 'burst' ? 1 : 'unknown')
  if (normalized !== status) {
    process.stderr.write(
      `startup-failure-patrol.mjs: invalid PATROL_STATUS '${status}' (expected pass|burst|query_error)\n`,
    )
    process.exit(1)
}
// The stuck-queued legs (issue #25720's wiring half, #25732):
// STUCK_STATUS and STUCK_RUN_COUNT come from the "Check for
// stuck queued runs" step. Both are optional so a caller that
// measures no stuck window (a sibling port, a by-hand run)
// still gets a record - with unknown legs, never clean ones.
// A bound STUCK_STATUS is validated against stuckQueuedStatus's
// vocabulary for the same reason PATROL_STATUS is: a typo in the
// env wiring fails the step instead of emitting a record
// nothing can interpret.
const stuckStatus = env.STUCK_STATUS === undefined || env.STUCK_STATUS === '' ? 'unknown' : env.STUCK_STATUS
const stuckRunCount = env.STUCK_RUN_COUNT === undefined || env.STUCK_RUN_COUNT === '' ? 'unknown' : env.STUCK_RUN_COUNT
if (stuckStatus !== 'unknown') {
  const normalizedStuck = stuckQueuedStatus(stuckStatus === 'clean' ? 0 : stuckStatus === 'stuck' ? 1 : 'unknown')
  if (normalizedStuck !== stuckStatus) {
    process.stderr.write(
      `startup-failure-patrol.mjs: invalid STUCK_STATUS '${stuckStatus}' (expected clean|stuck|query_error)\n`,
    )
    process.exit(1)
  }
  // A bound status carries a count bound to the same vocabulary:
  // clean pairs with 0, stuck with a positive integer, and
  // query_error with the literal unknown - anything else is a
  // broken binding, not a measurement.
  const normalizedCount = stuckQueuedStatus(stuckRunCount)
  if (normalizedCount !== stuckStatus) {
    process.stderr.write(
      `startup-failure-patrol.mjs: STUCK_RUN_COUNT '${stuckRunCount}' does not match STUCK_STATUS '${stuckStatus}' (expected ${stuckStatus === 'clean' ? '0' : stuckStatus === 'stuck' ? 'a positive integer' : 'unknown'})\n`,
    )
    process.exit(1)
  }
} else if (stuckRunCount !== 'unknown') {
  // The mirror of the bound-status check (kb #4189's class, the
  // guard-shape gap its A/B review caught): a bound count with
  // an unknown status is just as incoherent - the count is the
  // measurement the status summarizes, so a numeric count with
  // no status word is a broken binding (the workflow writes
  // both lines from one capture, and a by-hand run binding only
  // STUCK_RUN_COUNT has the measurement without its verdict).
  // The unknown/unknown pair stays the absent measurement.
  process.stderr.write(
    `startup-failure-patrol.mjs: STUCK_RUN_COUNT '${stuckRunCount}' is bound while STUCK_STATUS is '${stuckStatus}' (a measured count requires its status word; bind both or neither)\n`,
  )
  process.exit(1)
}
// The burst arm's action leg: what the workflow's burst-arm
// steps did about the window PATROL_STATUS measured. Validated
// against its vocabulary for the same reason PATROL_STATUS is
// (a typo in the env wiring fails the step instead of emitting
// a record nothing can interpret), and cross-checked against
// the status the same burst arm measured: the pair is the
// record's one-line story of the run ("what happened" and
// "what was done about it"), so a filing action on a pass, or
// a did-nothing on a burst, is a broken binding, not a
// measurement. A query_error status keeps any in-vocabulary
// action (the arm that measured a dead query may still have
// filed on the partial window it saw); an unknown action is
// the absent-measurement default and pairs with any status.
const patrolAction = env.PATROL_ACTION === undefined || env.PATROL_ACTION === '' ? 'unknown' : env.PATROL_ACTION
if (!PATROL_ACTION_VOCABULARY.includes(patrolAction)) {
  process.stderr.write(
    `startup-failure-patrol.mjs: invalid PATROL_ACTION '${patrolAction}' (expected ${PATROL_ACTION_VOCABULARY.join('|')})\n`,
  )
  process.exit(1)
}
if (status === 'burst' && patrolAction !== 'issue' && patrolAction !== 'comment' && patrolAction !== 'unknown') {
  process.stderr.write(
    `startup-failure-patrol.mjs: a burst PATROL_STATUS requires a filing PATROL_ACTION, not '${patrolAction}' (got a ${patrolAction === 'none' ? 'measured did-nothing' : 'clean-window resolution'} action on a detected burst window)\n`,
  )
  process.exit(1)
}
if (status === 'pass' && patrolAction === 'issue') {
  process.stderr.write(
    `startup-failure-patrol.mjs: a pass PATROL_STATUS cannot carry the filing PATROL_ACTION '${patrolAction}' (a clean window only reaches the arm that filed nothing; clean_window is the tracker-resolution action)\n`,
  )
  process.exit(1)
}
// The stuck arm's action leg (issue #25766): the burst arm's
// steps are the only ones that write PATROL_ACTION, so a run
// that detected stuck runs and filed or commented on the stuck
// tracker recorded action "none" - the run's own filing was
// invisible in the one grep-able outcome line. STUCK_ACTION
// names what the stuck arm's own branch did, and is validated
// against its vocabulary for the same reason STUCK_STATUS is:
// a typo in the workflow's env wiring fails the step instead
// of emitting a record nothing can interpret. Unset or empty
// means no stuck action was bound in this run's wiring, and
// the record carries "unknown" - never "none" - so an absent
// binding cannot read as a measured did-nothing (the same
// absent-measurement polarity the other stuck legs carry).
const stuckAction = env.STUCK_ACTION === undefined || env.STUCK_ACTION === '' ? 'unknown' : env.STUCK_ACTION
if (stuckAction !== 'unknown') {
  if (!STUCK_ACTION_VOCABULARY.includes(stuckAction)) {
    process.stderr.write(
      `startup-failure-patrol.mjs: invalid STUCK_ACTION '${stuckAction}' (expected ${STUCK_ACTION_VOCABULARY.join('|')})\n`,
    )
    process.exit(1)
  }
}
// The status/action pair coherence (the fleet's fourth
// instance of the class mcp #1573's review caught, kb #4189
// flagged, and docs #7938 pinned; console is the sibling that
// landed the action leg without the pair check): the workflow
// writes stuck_action on the exit path its own measurement
// selected, so a measured stuck_status pins what its arm's
// action leg may say - a clean window only reaches the arm
// that filed nothing (none), the sweep that cleared it
// (cancel_clean) or no binding at all (unknown), a stuck
// window always reaches a filing or sweeping arm (never none:
// the arm that measured a stuck window and recorded doing
// nothing is the invisible-action shape the stuck_action leg
// exists to prevent), and a dead query exits before any write
// so its action stays the literal unknown. An unknown status
// keeps any in-vocabulary action, the same one-sided rule the
// count checks carry.
if (stuckStatus === 'clean' && stuckAction !== 'none' && stuckAction !== 'cancel_clean' && stuckAction !== 'unknown') {
  process.stderr.write(
    `startup-failure-patrol.mjs: a clean STUCK_STATUS requires STUCK_ACTION none, cancel_clean or unknown (got '${stuckAction}'; a clean window only reaches the arm that filed nothing)\n`,
  )
  process.exit(1)
}
if (stuckStatus === 'stuck' && stuckAction === 'none') {
  process.stderr.write(
    `startup-failure-patrol.mjs: a stuck STUCK_STATUS requires a filing or sweeping STUCK_ACTION, not none (got '${stuckAction}'; the arm that measured a stuck window and did nothing is the shape this record exists to prevent)\n`,
  )
  process.exit(1)
}
if (stuckStatus === 'query_error' && stuckAction !== 'unknown') {
  process.stderr.write(
    `startup-failure-patrol.mjs: a query_error STUCK_STATUS requires the STUCK_ACTION literal unknown (got '${stuckAction}'; a dead stuck query exits before any action write)\n`,
  )
  process.exit(1)
}
// The event-caller legs (issue #26039's workflow half, the stuck
// legs' shape one window later): EVENT_CALLER_STATUS and
// EVENT_CALLER_RUN_COUNT come from the patrol's "Check for
// event-caller startup failures" step. Both are optional so a caller
// that measures no event-caller window (a by-hand run, a pre-wiring
// sibling port) still gets a record - with unknown legs, never clean
// ones. A bound status is validated against eventCallerStatus's
// vocabulary and cross-checked against its count for the same
// reasons the stuck legs are: only the fallback pair unknown/unknown
// reads as an absent measurement (a successful query prints
// clean|detected and a dead query exits before any output, so an
// unknown status riding a numeric count is a broken binding), and a
// detected status requires a digit-only count (eventCallerStatus
// accepts any positive finite number, so a fractional value would
// pass while the workflow's -eq 0 guard needs an integer).
const eventCallerStatusLeg =
  env.EVENT_CALLER_STATUS === undefined || env.EVENT_CALLER_STATUS === '' ? 'unknown' : env.EVENT_CALLER_STATUS
const eventCallerRunCount =
  env.EVENT_CALLER_RUN_COUNT === undefined || env.EVENT_CALLER_RUN_COUNT === '' ? 'unknown' : env.EVENT_CALLER_RUN_COUNT
if (eventCallerStatusLeg === 'unknown') {
  if (eventCallerRunCount !== 'unknown') {
    process.stderr.write(
      `startup-failure-patrol.mjs: EVENT_CALLER_RUN_COUNT '${eventCallerRunCount}' is bound while EVENT_CALLER_STATUS is 'unknown' (a measured count requires its status word; bind both or neither)\n`,
    )
    process.exit(1)
  }
} else {
  const normalizedEventCaller = eventCallerStatus(
    eventCallerStatusLeg === 'clean' ? 0 : eventCallerStatusLeg === 'detected' ? 1 : 'unknown',
  )
  if (normalizedEventCaller !== eventCallerStatusLeg) {
    process.stderr.write(
      `startup-failure-patrol.mjs: invalid EVENT_CALLER_STATUS '${eventCallerStatusLeg}' (expected clean|detected|query_error)\n`,
    )
    process.exit(1)
  }
  const normalizedEventCallerCount = eventCallerStatus(eventCallerRunCount)
  const eventCallerCountIsInteger = /^\d+$/.test(eventCallerRunCount)
  if (
    normalizedEventCallerCount !== eventCallerStatusLeg ||
    (eventCallerStatusLeg === 'detected' && !eventCallerCountIsInteger)
  ) {
    process.stderr.write(
      `startup-failure-patrol.mjs: EVENT_CALLER_RUN_COUNT '${eventCallerRunCount}' does not match EVENT_CALLER_STATUS '${eventCallerStatusLeg}' (expected ${eventCallerStatusLeg === 'clean' ? '0' : eventCallerStatusLeg === 'detected' ? 'a positive integer' : 'unknown'})\n`,
    )
    process.exit(1)
  }
}
// The event-caller arm's action leg (issue #26039): what the
// event-caller step's alarm branch did about the window the
// event-caller legs measured. Optional like they are - unset means
// no event-caller action was bound, and the record carries
// "unknown", never "none" (an absent binding must not read as the
// measured did-nothing; "none" is the measured clean window's word).
// A bound value is validated against the EVENT_CALLER_ACTION_VOCABULARY
// for the same reason the other arm action legs are: a typo in the
// workflow's env wiring fails the step instead of emitting a record
// nothing can interpret.
const eventCallerActionLeg =
  env.EVENT_CALLER_ACTION === undefined || env.EVENT_CALLER_ACTION === '' ? 'unknown' : env.EVENT_CALLER_ACTION
if (!EVENT_CALLER_ACTION_VOCABULARY.includes(eventCallerActionLeg)) {
  process.stderr.write(
    `startup-failure-patrol.mjs: invalid EVENT_CALLER_ACTION '${eventCallerActionLeg}' (expected ${EVENT_CALLER_ACTION_VOCABULARY.join('|')})\n`,
  )
  process.exit(1)
}
// The event-caller status/action pair coherence (the stuck arm's
// rule one window over): the workflow writes event_caller_action on
// the exit path its own measurement selected, so a measured
// event_caller_status pins what its arm's action leg may say - a
// clean window only reaches the arm that filed nothing (none) or no
// binding at all (unknown), a detected window always reaches a
// filing arm (never none: the arm that measured a detected window
// and recorded doing nothing is the invisible-action shape the
// action leg exists to prevent), and a dead query exits before any
// write so its action stays the literal unknown. An unknown status
// keeps any in-vocabulary action, the same one-sided rule the stuck
// checks carry.
if (
  eventCallerStatusLeg === 'clean' &&
  eventCallerActionLeg !== 'none' &&
  eventCallerActionLeg !== 'unknown'
) {
  process.stderr.write(
    `startup-failure-patrol.mjs: a clean EVENT_CALLER_STATUS requires EVENT_CALLER_ACTION none or unknown (got '${eventCallerActionLeg}'; a clean window only reaches the arm that filed nothing)\n`,
  )
  process.exit(1)
}
if (eventCallerStatusLeg === 'detected' && eventCallerActionLeg === 'none') {
  process.stderr.write(
    `startup-failure-patrol.mjs: a detected EVENT_CALLER_STATUS requires a filing EVENT_CALLER_ACTION, not none (got '${eventCallerActionLeg}'; the arm that measured a detected window and did nothing is the shape this record exists to prevent)\n`,
  )
  process.exit(1)
}
if (eventCallerStatusLeg === 'query_error' && eventCallerActionLeg !== 'unknown') {
  process.stderr.write(
    `startup-failure-patrol.mjs: a query_error EVENT_CALLER_STATUS requires the EVENT_CALLER_ACTION literal unknown (got '${eventCallerActionLeg}'; a dead event-caller query exits before any action write)\n`,
  )
  process.exit(1)
}
const record = buildPatrolSummaryRecord({
  status,
  runCount,
  lookbackHours: hours,
  action: patrolAction,
  stuckStatus,
  stuckRunCount,
  stuckAction,
  eventCallerStatus: eventCallerStatusLeg,
  eventCallerRunCount,
  eventCallerAction: eventCallerActionLeg,
})
stdout.write(`PATROL_SUMMARY: ${JSON.stringify(record)}\n`)
if (env.GITHUB_STEP_SUMMARY) {
  const rows = PATROL_SUMMARY_ROWS.map(
    ([key, label]) => `| ${label} | ${record[key]} |`,
  ).join('\n')
  appendFileSync(env.GITHUB_STEP_SUMMARY, `### Startup Failure Patrol\n\n| Field | Value |\n|-------|-------|\n${rows}\n\n`)
}
// A query_error (or an unexpected status value) must not read as
// a passing patrol: the record is emitted first (so the failure
// is still grep-able), then the exit status carries it to the
// job conclusion for an if: always() step. The stuck legs carry
// the same rule: a stuck query_error reds this step even though
// the stuck step that measured it already red it (the summary
// step runs if: always(), so it is the step that can wash the
// red out), while a stuck detection (the patrol detecting its
// class) is an incident marker, not a patrol failure - the
// alarm exit belongs to the stuck step that filed the tracker.
// The event-caller legs (issue #26039) carry the same rule one
// window over: a dead event-caller query re-reds this step after
// emitting the record, while a detected event-caller window is an
// incident marker whose alarm exit belongs to the event-caller
// step that filed the tracker.
if (status !== 'pass' && status !== 'burst') return 1
if (stuckStatus === 'query_error') return 1
if (eventCallerStatusLeg === 'query_error') return 1
return 0}

/**
 * Fetches one page of the `event-caller-failure-count` walk: the
 * repository-wide startup_failure runs page with the watch-table name
 * filter projected server-side (the same execFileSync shape fetchPage
 * uses for the burst walk, one --jq program over).
 * @param {string} ghBin
 * @param {string} repository
 * @param {string} sinceIso - the window's lower bound
 * @param {string} untilIso - the window's upper bound (the walk's
 *   own NOW floored to the second; an open-ended page would serve
 *   the repository's newest matching runs, not the window's)
 * @param {number} page - 1-based page number
 * @returns {string} the projected page (markers + watched-name ids)
 */
function fetchEventCallerPage(ghBin, repository, sinceIso, untilIso, page) {
  const url = buildEventCallerFailureUrl(repository, sinceIso, page, untilIso)
  return execFileSync(
    ghBin,
    ['api', url, '--jq', buildEventCallerJq(EVENT_CALLER_WATCH_NAMES)],
    {
      encoding: 'utf8',
      maxBuffer: MAX_BUFFER_BYTES,
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  )
}

/**
 * The `event-caller-failure-count` mode handler (issue #26039's
 * script half, widened to seven members by #26123): counts the watch
 * table's seven event-triggered
 * reusable-caller workflows' runs that concluded `startup_failure`
 * in the EVENT_CALLER_WINDOW_HOURS window (default 26).
 *
 * The walk: pages of PER_PAGE raw runs, continuing while a page is
 * full on its RAW count (pageRunCount, before the name filter — a
 * full mixed page is the expected incident shape, the June 2026
 * window interleaved Label Helper with Greetings runs), stopping on
 * the first partial page, and failing LOUDLY on a page-cap-exhausted
 * walk (a truncated window must never read as a clean one — the
 * #25472 class's contract, the same rule the burst walk's walkPages
 * carries; no slice walk here because the mode's output is a count,
 * and the count a capped walk would emit is exactly the false
 * all-clear the cap arm forbids).
 *
 * Output and exit contract mirror stuck-queued-count: prints
 * `run_count=<N>` (the summed watched-name id lines) and
 * `status=<clean|detected|query_error>` back to back, exits 0 on a
 * successful walk whether N is zero or non-zero (a non-zero count is
 * the DETECTED state — the alarm branch, filing the tracker and
 * redding the caller, belongs to the caller), and exits 1 on a failed
 * or unparsable query or a malformed EVENT_CALLER_WINDOW_HOURS with
 * NO count line, so a dead query can never read as a clean window.
 * @param {string} mode
 * @param {object} env
 * @param {object} stdout
 * @returns {number}
 */
export function runEventCallerFailureCount(mode, env, stdout) {
  const repository = requireEnv('REPOSITORY', env)
  const ghBin = env.GH || 'gh'
  const windowHours = eventCallerWindowHours(env)
  const now = envNow(env)
  const sinceIso = lookbackCutoff(windowHours, now)
  // The upper bound is the walk's own clock, floored to the second
  // (the burst walk's fetchWholeWindowPage bound, verbatim): an
  // open-ended `..*` page serves the repository's NEWEST matching
  // runs - with 2500+ startup_failure runs on record, a historical
  // by-hand run (NOW set to a past instant) would page through every
  // newer run first and never reach its own window (measured live:
  // the open-ended June query served Dec-9 runs on page 1).
  const untilIso = new Date(Math.floor(now.getTime() / 1000) * 1000)
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
  let runCount = 0
  for (let page = 1; page <= EVENT_CALLER_MAX_PAGES; page++) {
    let pageOutput
    try {
      pageOutput = fetchEventCallerPage(ghBin, repository, sinceIso, untilIso, page)
    } catch (err) {
      process.stderr.write(
        `startup-failure-patrol.mjs: event-caller-failure-count: gh api failed for repo=${repository} page=${page} window=${sinceIso}..${untilIso}: ${err.message}\n`,
      )
      process.exit(1)
    }
    // The id lines are every non-marker, non-empty line of the
    // projected page. An id that is not a number is an unparsable
    // page (stub drift or a corrupt response), never a silent
    // undercount: fail loudly with the page named.
    const ids = pageOutput
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('#'))
    for (const id of ids) {
      if (!/^\d+$/.test(id)) {
        process.stderr.write(
          `startup-failure-patrol.mjs: event-caller-failure-count: unparsable run id '${id}' for repo=${repository} page=${page}\n`,
        )
        process.exit(1)
      }
    }
    runCount += ids.length
    const rawCount = pageRunCount(pageOutput)
    if (!hasMorePages(rawCount)) break
    if (page === EVENT_CALLER_MAX_PAGES) {
      // Cap-exhausted walk: fatal, with the numbers the contract
      // names. The watched-name count so far is deliberately NOT
      // printed as run_count (the alarm contract reads run_count as
      // a measured window; a capped one is a truncated measurement).
      process.stderr.write(
        `startup-failure-patrol.mjs: event-caller-failure-count: page cap exhausted for repo=${repository} window=${sinceIso}..${untilIso}: fetched ${page} full pages (${page * PER_PAGE} raw runs) without a partial page; raise EVENT_CALLER_MAX_PAGES (currently ${EVENT_CALLER_MAX_PAGES} pages x ${PER_PAGE} runs) so the mode reports the whole window - a truncated window must never read as a clean one (#25472's contract)\n`,
      )
      process.exit(1)
    }
  }
  // A non-zero count is the DETECTED state and still exits 0: the
  // alarm branch (filing the event-caller tracker, exiting 1 to red
  // the caller) belongs to the caller, the same polarity
  // stuck-queued-count carries for its window.
  stdout.write(`run_count=${runCount}\n`)
  stdout.write(`status=${eventCallerStatus(runCount)}\n`)
  return 0}

/**
 * Fetches one page of the `quota-429-count` walk: the implement-fix
 * workflow's failed issues-event runs page with the run id projected
 * server-side (the same execFileSync shape fetchEventCallerPage
 * uses). The page output is one run id per line (the projection
 * drops every other field; a failed run that is not the quota class
 * still appears here - the signature grep below is the class
 * filter, not this walk).
 * @param {string} ghBin
 * @param {string} repository
 * @param {string} sinceIso - the window's lower bound
 * @param {string} untilIso - the window's upper bound (the walk's
 *   own NOW floored to the second)
 * @param {number} page - 1-based page number
 * @returns {string} the projected page (run ids, one per line)
 */
function fetchQuota429Page(ghBin, repository, sinceIso, untilIso, page) {
  const url = buildQuota429RunsUrl(repository, sinceIso, page, untilIso)
  return execFileSync(
    ghBin,
    ['api', url, '--jq', '.workflow_runs[] | (.id | tostring)'],
    {
      encoding: 'utf8',
      maxBuffer: MAX_BUFFER_BYTES,
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  )
}

/**
 * The `quota-429-count` mode handler (issue #26374's script half):
 * counts the implement-fix workflow's failed `issues`-event runs in
 * the QUOTA_WINDOW_HOURS window (default 2) whose AGENT job log
 * carries the literal `429 quota exceeded` signature.
 *
 * The class (docs/runbooks/implement-fix-quota-429.md, the #26168
 * buried-signal finding): a maintainer's one-pass triage fires
 * several label events, each queueing an issues-triggered run of the
 * gh-aw implement-fix workflow, and an engine-quota 429 kills every
 * run's agent job after four ~2s attempts - invisible to every
 * detector (the catch-all's gate admits only schedule/dispatch
 * events, the harness's API-error classifiers read false through a
 * stderr-surfaced 429, and the AIC guardrail meters a different
 * quota). Five bursts since 2026-12-19 left no tracker until a
 * human filed one; the dropped fix assignments for #26358/#26359
 * (the 2026-12-23 ten-run burst) are this mode's first would-have-
 * been-caught instance.
 *
 * The walk: pages of PER_PAGE failed runs, continuing while a page
 * is full on its id-line count, stopping on the first partial page,
 * and failing LOUDLY on a page-cap-exhausted walk (the #25472
 * contract, the same rule event-caller-failure-count carries). For
 * each failed run the mode lists the run's jobs, projects the
 * `agent` job's id (QUOTA_AGENT_JQ), fetches that job's log, and
 * greps it for the signature. A run whose jobs page carries no
 * agent job, or whose agent-job log fetch or grep fails, is counted
 * as UNVERIFIED (never as clean): the signature check is the class
 * filter, and a run the mode could not verify must not silently
 * drop out of the count - the same dead-query-never-reads-clean
 * polarity every window carries. Unverified runs print on stderr so
 * an operator reading a detected window knows which count to trust.
 *
 * Output and exit contract mirror event-caller-failure-count:
 * prints `run_count=<N>` (the matched runs) and
 * `status=<clean|detected|query_error>` back to back, plus one
 * `run=<id>` line per matched run on stdout (the alarm branch needs
 * the run list for the tracker body); exits 0 on a successful walk
 * whether N is zero or non-zero (the alarm branch belongs to the
 * caller), and exits 1 on a failed or unparsable query or a
 * malformed QUOTA_WINDOW_HOURS with NO count line, so a dead query
 * can never read as a clean window.
 * @param {string} mode
 * @param {object} env
 * @param {object} stdout
 * @returns {number}
 */
export function runQuota429Count(mode, env, stdout) {
  const repository = requireEnv('REPOSITORY', env)
  const ghBin = env.GH || 'gh'
  const windowHours = quotaWindowHours(env)
  const now = envNow(env)
  const sinceIso = lookbackCutoff(windowHours, now)
  // The upper bound is the walk's own clock, floored to the second
  // (the burst walk's fetchWholeWindowPage bound, verbatim): an
  // open-ended `..*` page serves the workflow's NEWEST matching
  // runs - with 2447+ failed issues-event runs on record, a
  // historical by-hand run would page through months of runs before
  // reaching its own window.
  const untilIso = new Date(Math.floor(now.getTime() / 1000) * 1000)
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
  const matched = []
  let unverified = 0
  for (let page = 1; page <= QUOTA_MAX_PAGES; page++) {
    let pageOutput
    try {
      pageOutput = fetchQuota429Page(ghBin, repository, sinceIso, untilIso, page)
    } catch (err) {
      process.stderr.write(
        `startup-failure-patrol.mjs: quota-429-count: gh api failed for repo=${repository} page=${page} window=${sinceIso}..${untilIso}: ${err.message}\n`,
      )
      process.exit(1)
    }
    const ids = pageOutput.split('\n').filter((line) => line !== '')
    for (const id of ids) {
      if (!/^\d+$/.test(id)) {
        process.stderr.write(
          `startup-failure-patrol.mjs: quota-429-count: unparsable run id '${id}' for repo=${repository} page=${page}\n`,
        )
        process.exit(1)
      }
      if (quotaAgentLogHasSignature(ghBin, repository, id)) {
        matched.push(id)
      } else {
        // Counted unverified, not clean: a log the mode could not
        // read (or an agent job the page did not list) never drops a
        // failed run from the count silently. The caller's alarm
        // branch reports the unverified leg beside the matched
        // count, and a clean window with unverified runs still reads
        // as clean only because zero runs matched the signature the
        // mode COULD read - the stderr line keeps the gap visible.
        unverified++
        process.stderr.write(
          `startup-failure-patrol.mjs: quota-429-count: run ${id} signature unverified (no agent job on the page, or the log fetch failed)\n`,
        )
      }
    }
    if (ids.length < PER_PAGE) break
    if (page === QUOTA_MAX_PAGES) {
      // Cap-exhausted walk: fatal, with the numbers the contract
      // names. The matched count so far is deliberately NOT printed
      // as run_count (the alarm contract reads run_count as a
      // measured window; a capped one is a truncated measurement).
      process.stderr.write(
        `startup-failure-patrol.mjs: quota-429-count: page cap exhausted for repo=${repository} window=${sinceIso}..${untilIso}: fetched ${page} full pages (${page * PER_PAGE} failed runs) without a partial page; raise QUOTA_MAX_PAGES (currently ${QUOTA_MAX_PAGES} pages x ${PER_PAGE} runs) so the mode reports the whole window - a truncated window must never read as a clean one (#25472's contract)\n`,
      )
      process.exit(1)
    }
  }
  // A non-zero count is the DETECTED state and still exits 0: the
  // alarm branch (filing the quota-429 tracker, exiting 1 to red the
  // caller) belongs to the caller, the same polarity
  // event-caller-failure-count carries for its window.
  for (const id of matched) {
    stdout.write(`run=${id}\n`)
  }
  if (unverified > 0) {
    stdout.write(`unverified=${unverified}\n`)
  }
  stdout.write(`run_count=${matched.length}\n`)
  stdout.write(`status=${quota429Status(matched.length)}\n`)
  return 0
}

/**
 * Whether one failed run's agent job log carries the `429 quota
 * exceeded` signature (the `quota-429-count` mode's class filter).
 *
 * Two queries per run: the run's jobs page projected to the agent
 * job's id (QUOTA_AGENT_JQ; a page with no agent job means the run's
 * failure is a different class - an unstarted agent job never wrote
 * the signature), then the job's log grepped for the literal
 * signature. Both queries are best-effort BY DESIGN here (the caller
 * counts the failure as an unverified run, never a clean one): a
 * per-run query failure that killed the whole walk would let one
 * private or archived run blind the mode to every other run in the
 * window, while the unverified leg keeps the gap visible without
 * costing the window.
 * @param {string} ghBin
 * @param {string} repository
 * @param {string} runId
 * @returns {boolean} true when the agent job log carries the
 *   signature; false when it does not, when the page carries no
 *   agent job, or when either query failed (the caller's unverified
 *   leg distinguishes the last case)
 */
function quotaAgentLogHasSignature(ghBin, repository, runId) {
  let jobId
  try {
    jobId = execFileSync(
      ghBin,
      ['api', buildQuotaAgentJobsUrl(repository, runId), '--jq', QUOTA_AGENT_JQ],
      {
        encoding: 'utf8',
        maxBuffer: MAX_BUFFER_BYTES,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    ).trim()
  } catch (err) {
    process.stderr.write(
      `startup-failure-patrol.mjs: quota-429-count: jobs query failed for run ${runId}: ${err.message}\n`,
    )
    return false
  }
  if (jobId === '') {
    // No agent job on the page: the run's failure predates or
    // bypassed the agent job (a startup failure inside the run, not
    // the driver's quota rejection). Not the class.
    return false
  }
  let log
  try {
    log = execFileSync(
      ghBin,
      ['api', `repos/${repository}/actions/jobs/${jobId}/logs`, '--allow-escape-sequences'],
      {
        encoding: 'utf8',
        maxBuffer: MAX_BUFFER_BYTES,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    )
  } catch (err) {
    process.stderr.write(
      `startup-failure-patrol.mjs: quota-429-count: agent log fetch failed for run ${runId} job ${jobId}: ${err.message}\n`,
    )
    return false
  }
  return log.includes(QUOTA_429_SIGNATURE)
}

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
 *     `PATROL_SUMMARY: {status,run_count,lookback_hours,action}`,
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
 * read as a resolved window).
 *
 * Stdout-only structured output: no exporter, metrics backend, or
 * off-box data flow is added. The query uses `gh api` with the
 * workflow's own token, projected server-side by a --jq expression so
 * the child's stdout stays in kilobytes (the raw 2026-12-04/05 burst
 * page exceeded execFileSync's 1 MiB default maxBuffer on page 1,
 * before pagination ran).
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import {
  buildRunsUrl,
  lookbackCutoff,
  filterRunsToWindow,
  stripPageMarkers,
  renderPatrolBody,
  renderCleanWindowBody,
  buildPatrolSummaryRecord,
  patrolStatus,
  stuckQueuedStatus,
  buildStuckQueuedUrl,
  hasMorePages,
  pageRunCount,
  pageWindowTotal,
  renderRunTsv,
  parseRunTsv,
  newestFirstRuns,
  parseSelectResult,
  buildSelectArgv,
  RUNS_JQ,
  MAX_BUFFER_BYTES,
  DEFAULT_LOOKBACK_HOURS,
  DEFAULT_STUCK_THRESHOLD_HOURS,
  DEFAULT_STUCK_CANCEL_MAX_PAGES,
  DEFAULT_TRACKER_LABEL,
  MAX_PAGES,
  PER_PAGE,
  PATROL_SUMMARY_ROWS,
  PATROL_ACTION_VOCABULARY,
  STUCK_ACTION_VOCABULARY,
  windowSlices,
  ENUMERATION_ITEM_LIMIT,
  MAX_SLICES,
  PATROL_EVENT,
  buildPoliciesUrl,
  buildPolicyUrl,
  parsePolicyList,
  resolvePolicyCutoffMs,
  filterRunsAfterCutoff,
  DEFAULT_POLICY_CUTOFF_ISO,
  POLICY_CUTOFF_ENV,
} from './lib/startup-failure-patrol.mjs'

function requireEnv(name, env) {
  const value = env[name]
  if (!value) {
    process.stderr.write(`startup-failure-patrol.mjs: missing required env var ${name}\n`)
    process.exit(1)
  }
  return value
}

function lookbackHours(env) {
  const raw = env.LOOKBACK_HOURS
  if (raw === undefined || raw === '') return DEFAULT_LOOKBACK_HOURS
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    // A malformed window must fail the patrol, not widen it: a NaN or
    // negative cutoff read as "everything" or "nothing" would either
    // page to MAX_PAGES pointlessly or report a false all-clear.
    process.stderr.write(
      `startup-failure-patrol.mjs: invalid LOOKBACK_HOURS '${raw}' (expected a positive number)\n`,
    )
    process.exit(1)
  }
  return parsed
}

/**
 * The stuck-run threshold for `stuck-queued-count`, from
 * STUCK_THRESHOLD_HOURS. Malformed input fails loudly rather than
 * silently widening or narrowing the window — the same contract
 * lookbackHours carries: a NaN threshold read as "everything" would
 * count legitimately-queued young runs as stuck; read as "nothing",
 * it would never fire on any zombie (and this repository's 35
 * zombies would read as a clean window).
 * @param {object} env
 * @returns {number}
 */
function stuckThresholdHours(env) {
  const raw = env.STUCK_THRESHOLD_HOURS
  if (raw === undefined || raw === '') return DEFAULT_STUCK_THRESHOLD_HOURS
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    process.stderr.write(
      `startup-failure-patrol.mjs: invalid STUCK_THRESHOLD_HOURS '${raw}' (expected a positive number)\n`,
    )
    process.exit(1)
  }
  return parsed
}

/**
 * The page-walk bound for `stuck-queued-cancel` (the self-heal sweep,
 * issue #25755): how many pages of stuck run ids one sweep may list
 * and cancel. A count beyond the walk is cancelled by later patrol
 * runs over the same window, so a partial sweep converges instead of
 * growing without bound.
 * @param {object} env
 * @returns {number}
 */
function stuckCancelMaxPages(env) {
  const raw = env.STUCK_CANCEL_MAX_PAGES
  if (raw === undefined || raw === '') return DEFAULT_STUCK_CANCEL_MAX_PAGES
  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed <= 0) {
    process.stderr.write(
      `startup-failure-patrol.mjs: invalid STUCK_CANCEL_MAX_PAGES '${raw}' (expected a positive integer)\n`,
    )
    process.exit(1)
  }
  return parsed
}

/**
 * The count query behind `stuck-queued-count`: runs
 * `gh api <url> --jq .total_count` and returns the server-computed
 * integer. The count is the Actions API's own `total_count` for the
 * window (`per_page=1` keeps one run body on the wire while the
 * total stays exact no matter how many runs the window holds — the
 * same exact-total mechanism the walk's whole-window probe uses); the
 * `--jq` projection keeps stdout to the single integer.
 *
 * A dead query must fail the mode, never read as a clean window: this
 * helper exits 1 with a mode-scoped diagnostic and no count line is
 * printed by the caller (a false all-clear AND a false alarm are both
 * failures of the one detector the class has). An unparsable response
 * takes the same path — `total_count` is a JSON number, so anything
 * non-numeric is a corrupt or stub-drifted result, not a zero.
 *
 * @param {object} args
 * @param {string} args.ghBin - the gh binary (env.GH override or 'gh')
 * @param {string} args.url - the gh api path+query
 * @param {string} args.mode - the mode name, for the diagnostic
 * @param {string} args.context - the query's identifying context, for
 *   the diagnostic
 * @returns {string} the count as a string of digits
 */
function queryRunCount({ ghBin, url, mode, context }) {
  let count
  try {
    count = execFileSync(ghBin, ['api', url, '--jq', '.total_count'], {
      encoding: 'utf8',
      maxBuffer: MAX_BUFFER_BYTES,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    if (!/^\d+$/.test(count)) {
      throw new Error(`unexpected gh output (expected a count, got ${JSON.stringify(count)})`)
    }
  } catch (err) {
    process.stderr.write(
      `startup-failure-patrol.mjs: ${mode}: gh api failed for ${context}: ${err.message}\n`,
    )
    process.exit(1)
  }
  return count
}

/**
 * The clock `list-runs` computes its window from. `NOW` is a test
 * override only (the workflow never sets it); absent it, the real
 * clock. Reading it here — not just in patrol-body — keeps the two
 * modes on one clock in tests and stops the CLI tests aging out as
 * the fixture timestamps drift behind the wall clock: with the real
 * clock, filterRunsToWindow drops every fixture line once `now`
 * passes the newest `created_at` + LOOKBACK_HOURS.
 * @param {object} env
 * @returns {Date}
 */
function envNow(env) {
  const raw = env.NOW
  if (raw === undefined || raw === '') return new Date()
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) {
    // Same contract as LOOKBACK_HOURS: a malformed override fails the
    // patrol loudly rather than silently falling back to the real
    // clock (which would widen or narrow the window unnoticed).
    process.stderr.write(
      `startup-failure-patrol.mjs: invalid NOW '${raw}' (expected an ISO-8601 instant)\n`,
    )
    process.exit(1)
  }
  return parsed
}

/**
 * `maxBuffer` for the policy-list/detail calls. The responses are a few
 * kilobytes; 1 MiB is generous headroom without the runs query's own
 * large bound.
 */
const POLICY_MAX_BUFFER_BYTES = 1024 * 1024

/**
 * Best-effort read of the repository's Actions policy details. Returns
 * null (never throws) on any failure so the caller falls back to
 * POLICY_CUTOFF / DEFAULT_POLICY_CUTOFF_ISO; the failure is logged to
 * stderr because a silent fallback would hide a token-permission change
 * that quietly pins the cutoff to the built-in default.
 * @param {string} ghBin
 * @param {string} repository
 * @returns {Array<object>|null} policy detail objects, or null
 */
function fetchPolicyDetails(ghBin, repository) {
  try {
    const listJson = execFileSync(ghBin, ['api', buildPoliciesUrl(repository)], {
      encoding: 'utf8',
      maxBuffer: POLICY_MAX_BUFFER_BYTES,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const policies = parsePolicyList(listJson)
    const details = []
    for (const policy of policies) {
      const detailJson = execFileSync(ghBin, ['api', buildPolicyUrl(repository, policy.id)], {
        encoding: 'utf8',
        maxBuffer: POLICY_MAX_BUFFER_BYTES,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
      details.push(JSON.parse(detailJson))
    }
    return details
  } catch (err) {
    process.stderr.write(
      `startup-failure-patrol.mjs: list-runs: policy lookup failed for repo=${repository}: ${err.message}; falling back to ${POLICY_CUTOFF_ENV} / ${DEFAULT_POLICY_CUTOFF_ISO}\n`,
    )
    return null
  }
}

/**
 * The burst cutoff, in epoch milliseconds, that list-runs filters the
 * window against: a run created before the repository Actions policy
 * allowing `pull_request_target` existed cannot evidence a current
 * failure and must not count toward a burst (the 2026-12-10 re-filing
 * of five settled bursts).
 *
 * Resolution order: the policy API's earliest active enabling
 * `created_at`; then the POLICY_CUTOFF override; then
 * DEFAULT_POLICY_CUTOFF_ISO. A malformed POLICY_CUTOFF fails the patrol
 * loudly (same contract as LOOKBACK_HOURS): reading it as "no cutoff"
 * would re-open the re-filing bug, and reading it as "far future" would
 * blind the patrol.
 * @param {string} ghBin
 * @param {string} repository
 * @param {object} env
 * @returns {number} epoch ms
 */
function policyCutoffMs(ghBin, repository, env) {
  const details = fetchPolicyDetails(ghBin, repository)
  if (details !== null) {
    const fromPolicy = resolvePolicyCutoffMs(details)
    if (fromPolicy !== null) return fromPolicy
    process.stderr.write(
      `startup-failure-patrol.mjs: list-runs: no active policy allows ${PATROL_EVENT} in repo=${repository}; falling back to ${POLICY_CUTOFF_ENV} / ${DEFAULT_POLICY_CUTOFF_ISO}\n`,
    )
  }
  const raw = env[POLICY_CUTOFF_ENV]
  if (raw !== undefined && raw !== '') {
    const parsed = Date.parse(raw)
    if (!Number.isFinite(parsed)) {
      process.stderr.write(
        `startup-failure-patrol.mjs: invalid ${POLICY_CUTOFF_ENV} '${raw}' (expected an ISO-8601 instant)\n`,
      )
      process.exit(1)
    }
    return parsed
  }
  return Date.parse(DEFAULT_POLICY_CUTOFF_ISO)
}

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

export function main(mode, env = process.env, stdout = process.stdout) {
  switch (mode) {
    case 'list-runs': {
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
      return 0
    }
    case 'patrol-body': {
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
      return 0
    }
    case 'clean-window-body': {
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
      return 0
    }
    case 'patrol-summary': {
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
      const record = buildPatrolSummaryRecord({
        status,
        runCount,
        lookbackHours: hours,
        action: patrolAction,
        stuckStatus,
        stuckRunCount,
        stuckAction,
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
      if (status !== 'pass' && status !== 'burst') return 1
      if (stuckStatus === 'query_error') return 1
      return 0
    }
    case 'select-tracker': {
      // The extracted dedup selection (issue #25598, the accepted
      // console-marketplace#1245 class, console instance): the five
      // alerting workflow sites each pasted the same search-then-select
      // block inline; this mode is that block, once. Number on stdout,
      // the multi-match warning on stderr, exit 1 on a dead query or
      // an unparseable result so a broken dedup never reads as
      // no-open-issue. The workflow sites collapse to one invocation
      // each plus their own exists/issue_number handling.
      const repository = requireEnv('REPOSITORY', env)
      const searchTitle = requireEnv('SEARCH_TITLE', env)
      const label = env.LABEL || DEFAULT_TRACKER_LABEL
      const ghBin = env.GH || 'gh'
      // DEDUP_RUNBOOK_URL rides the environment (not the jq string) so
      // the warning's runbook citation stays testable and the jq
      // program itself stays a constant; the workflows pass the
      // scheduled-workflow-alert-gap-remaining runbook (this repo's
      // flap-adjacent alert-gap home; the marketplace sibling cites
      // its own scheduled-scan-alert-gap.md).
      const argv = buildSelectArgv(repository, searchTitle, label)
      const envWithRunbook = {
        ...env,
        SEARCH_TITLE: searchTitle,
        DEDUP_RUNBOOK_URL:
          env.DEDUP_RUNBOOK_URL ||
          'docs/runbooks/scheduled-workflow-alert-gap-remaining.md',
      }
      let result
      try {
        result = execFileSync(ghBin, argv, {
          encoding: 'utf8',
          maxBuffer: MAX_BUFFER_BYTES,
          stdio: ['ignore', 'pipe', 'ignore'],
          env: envWithRunbook,
        })
      } catch (err) {
        process.stderr.write(
          `startup-failure-patrol.mjs: select-tracker: gh issue list failed for repo=${repository} title="${searchTitle}": ${err.message}\n`,
        )
        process.exit(1)
      }
      const { number, warning } = parseSelectResult(result)
      if (number === null) {
        process.stderr.write(
          `startup-failure-patrol.mjs: select-tracker: unparseable gh issue list result for repo=${repository} title="${searchTitle}": ${JSON.stringify(result)}\n`,
        )
        process.exit(1)
      }
      if (warning !== null) {
        process.stderr.write(`${warning.replace(/^::warning::/, '')}\n`)
      }
      if (number !== '') {
        stdout.write(`${number}\n`)
      }
      return 0
    }
    case 'stuck-queued-count': {
      // The stuck-run observer (issue #25720, the run-that-never-starts
      // class, the port of kubestellar-mcp's stuck-queued-count #1552
      // and docs' #7905): counts this repository's workflow runs that
      // are STILL `queued` older than STUCK_THRESHOLD_HOURS. A run
      // that never starts has no conclusion, no jobs and no events,
      // so no other detector in this repository can observe it
      // (stuck-detection watches in_progress; the liveness patrol
      // reads newest-run created_at, which a zombie updates; list-runs
      // queries concluded startup_failure runs). The window is stated
      // once, server-side, in the created=*..<before> parameter, so
      // legitimately-queued young runs are excluded by the API, not by
      // a client-side filter that could disagree with it.
      const repository = requireEnv('REPOSITORY', env)
      const thresholdHours = stuckThresholdHours(env)
      const now = envNow(env)
      const beforeIso = lookbackCutoff(thresholdHours, now)
      const url = buildStuckQueuedUrl(repository, beforeIso)
      const count = queryRunCount({
        ghBin: env.GH || 'gh',
        url,
        mode: 'stuck-queued-count',
        context: `repo=${repository} status=queued window=*..${beforeIso}`,
      })
      // A non-zero count is the DETECTED state and still exits 0: the
      // alarm branch (filing the stuck-run issue, exiting 1 to red
      // the caller) belongs to the caller, not this mode - the same
      // polarity list-runs carries for its burst window.
      stdout.write(`run_count=${count}\n`)
      stdout.write(`status=${stuckQueuedStatus(count)}\n`)
      return 0
    }
    case 'stuck-queued-cancel': {
      // The remediation half of the run-that-never-starts class
      // (issue #25755, the owner-approved self-heal): lists this
      // repository's runs still `queued` older than
      // STUCK_THRESHOLD_HOURS over the SAME server-side window the
      // count mode reads (so the detector and the remedy can never
      // disagree about which runs are stuck) and cancels each through
      // the Actions cancel endpoint, printing one
      // `cancelled=<run-id>` line per accepted cancel, one
      // `refused=<run-id>` line per 409 refusal, plus a final
      // `cancelled_count=<N>` and `refused_count=<M>` pair. A run
      // still `queued` past the threshold has zero jobs and no
      // conclusion by definition
      // (#25720's census verified this live on every cohort: 0 jobs,
      // no events, never started), so cancelling it clears long-dead
      // residue and loses nothing. The mode exists because the cancel
      // endpoint is denied to agent tokens (HTTP 403 mode_denied,
      // re-verified on #25755) while the repository's own
      // GITHUB_TOKEN in the scheduled patrol job carries
      // actions:write - the automation that detects the zombie is
      // the one identity that can also clear it, which is what the
      // owner's approved direction on #25755 asked for: the queue
      // heals itself instead of waiting for a maintainer's manual
      // sweep of 35 zombie runs.
      const repository = requireEnv('REPOSITORY', env)
      const thresholdHours = stuckThresholdHours(env)
      const now = envNow(env)
      const beforeIso = lookbackCutoff(thresholdHours, now)
      const ghBin = env.GH || 'gh'
      const maxPages = stuckCancelMaxPages(env)
      // The run list: same window as stuck-queued-count, but the ids
      // are needed (not the total), so per_page=100 and a bounded
      // page walk. A dead list query is fatal before any cancel
      // (a dead query must never read as a clean queue).
      const runIds = []
      for (let page = 1; page <= maxPages; page++) {
        const url = `repos/${repository}/actions/runs?status=queued&created=*..${beforeIso}&per_page=${PER_PAGE}&page=${page}`
        let pageIds
        try {
          pageIds = execFileSync(ghBin, ['api', url, '--jq', '.workflow_runs[].id'], {
            encoding: 'utf8',
            maxBuffer: MAX_BUFFER_BYTES,
            stdio: ['ignore', 'pipe', 'ignore'],
          })
            .trim()
            .split('\n')
            .filter((line) => line !== '')
        } catch (err) {
          process.stderr.write(
            `startup-failure-patrol.mjs: stuck-queued-cancel: gh api failed for repo=${repository} status=queued window=*..${beforeIso}: ${err.message}\n`,
          )
          process.exit(1)
        }
        if (pageIds.length === 0) break
        // An unparsable page (an id that is not a number) must not
        // silently truncate the sweep: fail loudly instead.
        for (const id of pageIds) {
          if (!/^\d+$/.test(id)) {
            process.stderr.write(
              `startup-failure-patrol.mjs: stuck-queued-cancel: unparsable run id '${id}' for repo=${repository} status=queued\n`,
            )
            process.exit(1)
          }
        }
        runIds.push(...pageIds)
        if (pageIds.length < PER_PAGE) break
      }
      // Cancel each stuck run. A 404 answer is already-done (the
      // idempotence rail: a re-run after a partial sweep converges);
      // a 409 answer is a refusal the server still lists queued
      // (#25804's terminal-residue class, counted on its own
      // refused_count= leg so it can never read as cancelled); any
      // other failure counts to failedCount and reds the patrol
      // run after the sweep (every zombie still got its cancel).
      let cancelledCount = 0
      let refusedCount = 0
      let failedCount = 0
      for (const runId of runIds) {
        // The class guard (#25788): the zombie class is defined by the
        // zero-jobs check, and the queued window alone cannot see jobs.
        // A legitimately long-queued run (e.g. a deploy waiting on a
        // busy self-hosted pool) has jobs or is not the class, so it is
        // skipped, not cancelled. A jobs query that fails or answers
        // something unparsable is a failure, never a zero: no cancel.
        let jobCount
        try {
          jobCount = execFileSync(
            ghBin,
            ['api', `repos/${repository}/actions/runs/${runId}/jobs?per_page=1`, '--jq', '.total_count'],
            {
              encoding: 'utf8',
              maxBuffer: MAX_BUFFER_BYTES,
              stdio: ['ignore', 'pipe', 'ignore'],
            },
          ).trim()
          if (!/^\d+$/.test(jobCount)) {
            throw new Error(`unexpected jobs output ${JSON.stringify(jobCount)}`)
          }
        } catch (err) {
          failedCount++
          process.stderr.write(
            `startup-failure-patrol.mjs: stuck-queued-cancel: jobs query failed for run ${runId}, not cancelled: ${err.message}\n`,
          )
          continue
        }
        if (Number(jobCount) > 0) {
          stdout.write(`skipped=${runId} jobs=${jobCount}\n`)
          continue
        }
        let cancelErr = ''
        try {
          execFileSync(ghBin, ['api', '-X', 'POST', `repos/${repository}/actions/runs/${runId}/cancel`], {
            encoding: 'utf8',
            maxBuffer: MAX_BUFFER_BYTES,
            stdio: ['ignore', 'ignore', 'pipe'],
          })
          cancelledCount++
          stdout.write(`cancelled=${runId}\n`)
        } catch (err) {
          cancelErr = err.stderr?.toString() || err.message || ''
          // The status rails match the HTTP status line gh prints
          // ("gh: Conflict (HTTP 409)"), not bare substrings: the
          // unanchored shapes the finding called out (#25788's optional
          // step 4) counted ANY error text containing "Conflict" or
          // "Not Found" - including a live 500 whose hint mentioned the
          // words - as already-done, silently dropping a failed cancel
          // from the sweep's failure count. The anchored forms keep
          // the semantics: only 404 counts as done, 409 carries its
          // own refusal leg, and every other failure still reds the
          // patrol run.
          if (/HTTP 409/.test(cancelErr)) {
            // A 409 on a run the server still lists in this window's
            // status=queued answer is terminal residue, not a
            // convergent re-run (#25804): the endpoint refuses to
            // move a zombie whose queued record the platform cannot
            // transition (the first armed sweep, 2026-12-13 run
            // 49086980681, got 409 on all 35 zombies minutes after
            // its own first-ever cancel attempts, and all 35 still
            // read queued with unchanged updated_at an hour later).
            // The line is its own refused= word and its own
            // refused_count= leg so a caller can never read this
            // cohort as cancelled: counted separately, still exits 0
            // (the alarm branch is the caller's), and the
            // re-measure that follows is what separates a
            // refused-forever residue from an accepted-but-slow
            // cancel.
            refusedCount++
            stdout.write(`refused=${runId}\n`)
            process.stderr.write(
              `startup-failure-patrol.mjs: stuck-queued-cancel: run ${runId} cancel refused (409), server still lists it queued\n`,
            )
          } else if (/HTTP 404/.test(cancelErr)) {
            cancelledCount++
            stdout.write(`cancelled=${runId}\n`)
            process.stderr.write(
              `startup-failure-patrol.mjs: stuck-queued-cancel: run ${runId} gone (404), counted as done\n`,
            )
          } else {
            failedCount++
            process.stderr.write(
              `startup-failure-patrol.mjs: stuck-queued-cancel: cancel failed for run ${runId}: ${cancelErr}\n`,
            )
          }
        }
      }
      stdout.write(`cancelled_count=${cancelledCount}\n`)
      stdout.write(`refused_count=${refusedCount}\n`)
      if (failedCount > 0) {
        process.stderr.write(
          `startup-failure-patrol.mjs: stuck-queued-cancel: ${failedCount} cancel(s) failed for repo=${repository} window=*..${beforeIso}\n`,
        )
        return 1
      }
      return 0
    }
    case 'stuck-queued-residue-count': {
      // The post-sweep re-measure (issue #25756, the re-measure defect
      // today's 08:25 UTC patrol run exposed): the sweep's cancel POST
      // is asynchronous on GitHub's side - a run keeps status=queued
      // until the cancel LANDS, and for runs that never started (zero
      // jobs, some queued since March 2026) the transition can take
      // arbitrarily long or never complete, because the run sits in a
      // terminal-but-immutable state GitHub's list endpoint keeps
      // reporting as queued. Measured live 2026-12-13: all 35 zombies
      // answered 409 already-cancelled on every sweep attempt yet
      // still read status=queued in the API hours and days later.
      //
      // A re-measure with stuck-queued-count therefore re-reads the
      // pre-transition state by construction and cannot distinguish
      // "still queued" from "cancel accepted but not landed": the
      // sweep cancels 35, the re-measure reads 35 again, and the
      // tracker body it files says "cancelled 35 of them and 35 remain
      // queued" - self-contradictory, and re-filed daily forever.
      //
      // This mode reads the SAME server-side window (so the detector
      // and the re-measure can never disagree about which runs are in
      // the window) but classifies each run by the sweep's own
      // convergent semantics instead of by the list endpoint's stale
      // status field: a run counts as RESOLVED RESIDUE when it has
      // zero jobs AND its cancel endpoint answers 409 (already
      // cancelled) or 404 (gone) - the exact statuses stuck-queued-
      // cancel counts as done (the idempotence rail). A run still
      // queued with a live cancel path (any other status, or any
      // query failure) counts as remaining: the alarm contract is
      // unchanged for anything the sweep could not clear. A run with
      // jobs is counted as remaining too - a runner-capacity wait is
      // not this class, and the tracker body teaches the manual
      // fallback for it (issue #25788).
      //
      // Exit and output contract mirror stuck-queued-count: prints
      // run_count=<N> where N is the count of runs still needing
      // action, plus status=<clean|stuck|query_error>, exits 0 on a
      // successful walk whether N is zero or non-zero (the alarm
      // branch belongs to the caller), exits 1 on a dead list query
      // so a dead re-measure can never read as a resolved window.
      const repository = requireEnv('REPOSITORY', env)
      const thresholdHours = stuckThresholdHours(env)
      const now = envNow(env)
      const beforeIso = lookbackCutoff(thresholdHours, now)
      const ghBin = env.GH || 'gh'
      const maxPages = stuckCancelMaxPages(env)
      // The run list: same window and same bounded page walk the
      // cancel mode reads (the ids are needed for the per-run
      // classification). A dead list query is fatal before any
      // classification (a dead query must never read as resolved).
      const runIds = []
      for (let page = 1; page <= maxPages; page++) {
        const url = `repos/${repository}/actions/runs?status=queued&created=*..${beforeIso}&per_page=${PER_PAGE}&page=${page}`
        let pageIds
        try {
          pageIds = execFileSync(ghBin, ['api', url, '--jq', '.workflow_runs[].id'], {
            encoding: 'utf8',
            maxBuffer: MAX_BUFFER_BYTES,
            stdio: ['ignore', 'pipe', 'ignore'],
          })
            .trim()
            .split('\n')
            .filter((line) => line !== '')
        } catch (err) {
          process.stderr.write(
            `startup-failure-patrol.mjs: stuck-queued-residue-count: gh api failed for repo=${repository} status=queued window=*..${beforeIso}: ${err.message}\n`,
          )
          process.exit(1)
        }
        if (pageIds.length === 0) break
        for (const id of pageIds) {
          if (!/^\d+$/.test(id)) {
            process.stderr.write(
              `startup-failure-patrol.mjs: stuck-queued-residue-count: unparsable run id '${id}' for repo=${repository} status=queued\n`,
            )
            process.exit(1)
          }
        }
        runIds.push(...pageIds)
        if (pageIds.length < PER_PAGE) break
      }
      // Classify each run: resolved residue (zero jobs + 409/404 on
      // the cancel endpoint) no longer needs action; everything else
      // (jobs present, live cancel path, or any query failure)
      // counts as remaining. A per-run query failure is fatal: an
      // unmeasured run must never read as resolved (the same polarity
      // the cancel mode's jobs pre-check carries).
      let remainingCount = 0
      for (const runId of runIds) {
        let jobCount
        try {
          jobCount = execFileSync(
            ghBin,
            ['api', `repos/${repository}/actions/runs/${runId}/jobs?per_page=1`, '--jq', '.total_count'],
            {
              encoding: 'utf8',
              maxBuffer: MAX_BUFFER_BYTES,
              stdio: ['ignore', 'pipe', 'ignore'],
            },
          ).trim()
          if (!/^\d+$/.test(jobCount)) {
            throw new Error(`unexpected jobs output ${JSON.stringify(jobCount)}`)
          }
        } catch (err) {
          process.stderr.write(
            `startup-failure-patrol.mjs: stuck-queued-residue-count: jobs query failed for run ${runId}, counted as remaining: ${err.message}\n`,
          )
          remainingCount++
          continue
        }
        if (Number(jobCount) > 0) {
          // A runner-capacity wait, not this class: it stays counted
          // so the tracker body's manual fallback (find it a free
          // runner) still fires.
          remainingCount++
          stdout.write(`jobs_waiting=${runId} jobs=${jobCount}\n`)
          continue
        }
        // Zero jobs: probe the cancel endpoint the same way the sweep
        // does. 409 (already cancelled) and 404 (gone) are the
        // convergent statuses the sweep counts as done - the run is
        // resolved residue, not remaining. Any other answer (a live
        // cancel path, or a query failure) keeps the run counted: the
        // alarm contract is unchanged for anything the sweep could
        // not clear, and an unmeasured run is never resolved.
        let cancelErr = ''
        try {
          execFileSync(ghBin, ['api', '-X', 'POST', `repos/${repository}/actions/runs/${runId}/cancel`], {
            encoding: 'utf8',
            maxBuffer: MAX_BUFFER_BYTES,
            stdio: ['ignore', 'ignore', 'pipe'],
          })
          // A 2xx answer: the cancel just landed (the run transitioned
          // to cancelling/cancelled between the list read and this
          // probe). It is resolved, not remaining.
          stdout.write(`resolved=${runId} cancel_accepted\n`)
        } catch (err) {
          cancelErr = err.stderr?.toString() || err.message || ''
          if (/HTTP 409/.test(cancelErr)) {
            stdout.write(`resolved=${runId} already_cancelled\n`)
          } else if (/HTTP 404/.test(cancelErr)) {
            stdout.write(`resolved=${runId} gone\n`)
          } else {
            remainingCount++
            process.stderr.write(
              `startup-failure-patrol.mjs: stuck-queued-residue-count: run ${runId} still actionable (cancel probe answered: ${cancelErr})\n`,
            )
          }
        }
      }
      stdout.write(`run_count=${remainingCount}\n`)
      stdout.write(`status=${stuckQueuedStatus(remainingCount)}\n`)
      return 0
    }
    default:
      process.stderr.write(
        `startup-failure-patrol.mjs: unknown mode '${mode}' (expected list-runs|patrol-body|clean-window-body|patrol-summary|select-tracker|stuck-queued-count|stuck-queued-cancel|stuck-queued-residue-count)\n`,
      )
      process.exit(1)
  }
}

function readFileSyncUtf8() {
  // fd 0 (stdin): patrol-body pipes list-runs output in. An empty or
  // closed stdin is an empty window table, not an error (a clean
  // window's comment body still renders).
  try {
    return readFileSync(0, 'utf8')
  } catch {
    return ''
  }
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

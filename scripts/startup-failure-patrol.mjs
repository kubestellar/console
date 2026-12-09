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
 *     close the issue - ending an incident stays a human act.
 *   node scripts/startup-failure-patrol.mjs patrol-summary
 *     Emits the single-line structured outcome record
 *     `PATROL_SUMMARY: {status,run_count,lookback_hours,action}`,
 *     plus the $GITHUB_STEP_SUMMARY table when that variable is set.
 *     Meant for the workflow's final `if: always()` step so the record
 *     appears on every exit path: the patrol is the only detector for
 *     its class, so its own outcome record is the one place a
 *     silently skipped or failing patrol would otherwise leave nothing
 *     grep-able behind.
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
 *                     "unknown"
 *   GH              - override the gh binary (used by tests)
 *
 * Exit status: list-runs 0 on a successful query (an empty window is a
 * clean window, not a failure) and 1 on a failed query; patrol-body
 * and clean-window-body 0 on success, 1 on a missing env var;
 * patrol-summary 0 when PATROL_STATUS is "pass" or "burst" and 1 on
 * "query_error" or any other value, so a step wired with
 * `if: always()` still surfaces the query failure through the job
 * conclusion.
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
  hasMorePages,
  pageRunCount,
  pageWindowTotal,
  renderRunTsv,
  parseRunTsv,
  RUNS_JQ,
  MAX_BUFFER_BYTES,
  DEFAULT_LOOKBACK_HOURS,
  MAX_PAGES,
  PER_PAGE,
  PATROL_SUMMARY_ROWS,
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

function fetchPage(ghBin, repository, sinceIso, page) {
  const url = buildRunsUrl(repository, sinceIso, page)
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

export function main(mode, env = process.env, stdout = process.stdout) {
  switch (mode) {
    case 'list-runs': {
      const repository = requireEnv('REPOSITORY', env)
      const ghBin = env.GH || 'gh'
      const hours = lookbackHours(env)
      const now = envNow(env)
      const sinceIso = lookbackCutoff(hours, now)
      const runLines = []
      let windowTotal = null
      let fetchedTotal = 0
      // Pages are fetched until one returns fewer than PER_PAGE raw
      // runs (that partial page is the last), with the MAX_PAGES cap
      // so a pathological result set cannot loop a scheduled job
      // forever. The 2026-12-04/05 burst put 1000+ runs in this
      // repository alone: a single per_page=100 page silently
      // truncated the window by exactly the runs that mattered (the
      // oldest ones, which establish burst duration). The cap-exhaust
      // branch below fails the mode rather than reporting a truncated
      // burst as the whole window — a capped walk must not report a
      // ceiling as if it were the window.
      for (let page = 1; page <= MAX_PAGES; page++) {
        let pageTsv
        try {
          pageTsv = fetchPage(ghBin, repository, sinceIso, page)
        } catch (err) {
          process.stderr.write(
            `startup-failure-patrol.mjs: list-runs: gh api failed for repo=${repository} page=${page}: ${err.message}\n`,
          )
          process.exit(1)
        }
        runLines.push(pageTsv)
        // Raw runs collected so far, summed per page (pageRunCount is
        // the current page's raw count, BEFORE the event filter): this
        // is the number the cap check compares against the API's
        // total_count, so it must count every fetched page exactly
        // once. The window total rides the same projected page as a
        // marker line (no extra API call); once captured it is never
        // unset by a later page that omits it.
        fetchedTotal += pageRunCount(pageTsv)
        const pageTotal = pageWindowTotal(pageTsv)
        if (pageTotal !== null) windowTotal = pageTotal
        if (!hasMorePages(pageRunCount(pageTsv))) break
        if (page === MAX_PAGES) {
          // The cap-exhaustion contract (homebrew-tap #905's shape, the
          // contract the accepted #25472 class names): when the walk
          // consumed MAX_PAGES full pages without a partial one, the
          // fetched total is compared against the API's own
          // window_total for the same query, so the three real cases
          // are distinguished instead of all collapsing into one
          // blanket failure:
          //   - the window is larger than the cap fetched -> exit 1
          //     with a diagnostic naming BOTH numbers (a truncated
          //     burst must never be reported as the whole window; the
          //     runs a cap drops are the oldest ones, which establish
          //     burst duration);
          //   - the cap exactly covered the window (fetched >= total)
          //     -> exit 0 and report in full (the guard does not
          //     false-alarm on the exact 1000-run boundary);
          //   - no numeric total_count to verify against -> exit 1 as
          //     unverified-capped, never assumed complete (a stub or
          //     API variant that omits total_count leaves no silent
          //     path either way).
          if (windowTotal !== null && windowTotal > fetchedTotal) {
            process.stderr.write(
              `startup-failure-patrol.mjs: list-runs: page cap truncated the window for repo=${repository}: the API reports ${windowTotal} startup_failure runs since ${sinceIso} but the ${MAX_PAGES}-page walk fetched only ${fetchedTotal}; raise MAX_PAGES (currently ${MAX_PAGES} pages x ${PER_PAGE} runs) so the patrol reports the whole window - the burst class's oldest runs, which establish burst duration, are the ones a cap drops first (#846's page-ceiling class, one tier up; tap #905's contract)\n`,
            )
            process.exit(1)
          }
          if (windowTotal === null) {
            process.stderr.write(
              `startup-failure-patrol.mjs: list-runs: page cap reached for repo=${repository} and the API response carried no window total to verify against: fetched ${fetchedTotal} runs in ${MAX_PAGES} full pages; raise MAX_PAGES (currently ${MAX_PAGES} pages x ${PER_PAGE} runs) or verify the window total by hand - a capped walk must not report a truncated window as complete (#846's page-ceiling class, one tier up; tap #905's contract)\n`,
            )
            process.exit(1)
          }
        }
      }
      // The pagination markers are bookkeeping between fetchPage and
      // this point; the list-runs contract is TSV-only (the workflow
      // counts lines and pipes the output into patrol-body, neither of
      // which can consume a marker line).
      stdout.write(filterRunsToWindow(stripPageMarkers(runLines.join('')), hours, now))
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
      const record = buildPatrolSummaryRecord({
        status,
        runCount,
        lookbackHours: hours,
        action: env.PATROL_ACTION || 'unknown',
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
      // job conclusion for an if: always() step.
      if (status !== 'pass' && status !== 'burst') return 1
      return 0
    }
    default:
      process.stderr.write(
        `startup-failure-patrol.mjs: unknown mode '${mode}' (expected list-runs|patrol-body|clean-window-body|patrol-summary)\n`,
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
// asynchronous past the OS pipe buffer (64 KiB on Linux), and a
// large burst window's list-runs output is ~160 KiB at the observed
// peak (1092 runs) and grows with the burst. process.exit() fires the
// moment main() returns and kills any write still queued, silently
// truncating the patrol's report mid-window — exactly the truncation
// the walk's cap contract exists to prevent, reintroduced on the
// write side. Setting exitCode lets the event loop drain stdout
// before the process exits, while keeping the exit status identical.
if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = main(process.argv[2])
}

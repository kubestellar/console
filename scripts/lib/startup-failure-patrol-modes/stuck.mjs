/**
 * startup-failure-patrol-modes/stuck.mjs
 *
 * The stuck family of the patrol CLI's modes (issue #25830, the
 * entry-script split): `stuck-queued-count` (the run-that-never-starts
 * observer, issue #25720), `stuck-queued-cancel` (the self-heal
 * sweep, issue #25755) and `stuck-queued-residue-count` (the
 * post-sweep re-measure, issue #25756). Each handler carries the
 * exact body it had in the entry script's switch arm - moved
 * verbatim, no behaviour change - except the bounded id page-walk the
 * cancel and residue arms had pasted twice (near-identical: only the
 * mode name in the diagnostic differed, invisible to the jscpd gate
 * because it covers only pkg/ and cmd/), now extracted once as
 * listStuckRunIds so the sweep and the re-measure can never disagree
 * about which runs are in the window.
 */

import { execFileSync } from 'node:child_process'
import {
  stuckQueuedStatus,
  buildStuckQueuedUrl,
  MAX_BUFFER_BYTES,
  PER_PAGE,
} from '../startup-failure-patrol.mjs'
import {
  requireEnv,
  stuckThresholdHours,
  stuckCancelMaxPages,
  envNow,
  queryRunCount,
} from './env.mjs'
import { lookbackCutoff } from '../startup-failure-patrol-windows.mjs'

/**
 * The bounded id page-walk the stuck family's sweep and re-measure
 * share (issue #25830's duplication finding): lists this
 * repository's runs still `queued` older than the threshold over the
 * SAME server-side window stuck-queued-count reads (so the detector,
 * the remedy and the re-measure can never disagree about which runs
 * are stuck), per_page=100 and capped at maxPages pages. A count
 * beyond the walk is classified by later patrol runs, so a partial
 * walk converges.
 *
 * A dead list query is fatal before any cancel or classification (a
 * dead query must never read as a clean queue or a resolved window),
 * and an unparsable page (an id that is not a number) must not
 * silently truncate the walk: both fail loudly with the calling
 * mode's name in the diagnostic.
 * @param {object} args
 * @param {string} args.ghBin
 * @param {string} args.repository
 * @param {string} args.beforeIso - the window's upper bound (runs
 *   created before it are the candidates)
 * @param {number} args.maxPages - the page-walk bound
 * @param {string} args.mode - the calling mode, for diagnostics
 * @returns {string[]} the stuck run ids, in walk order
 */
function listStuckRunIds({ ghBin, repository, beforeIso, maxPages, mode }) {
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
        `startup-failure-patrol.mjs: ${mode}: gh api failed for repo=${repository} status=queued window=*..${beforeIso}: ${err.message}\n`,
      )
      process.exit(1)
    }
    if (pageIds.length === 0) break
    // An unparsable page (an id that is not a number) must not
    // silently truncate the sweep: fail loudly instead.
    for (const id of pageIds) {
      if (!/^\d+$/.test(id)) {
        process.stderr.write(
          `startup-failure-patrol.mjs: ${mode}: unparsable run id '${id}' for repo=${repository} status=queued\n`,
        )
        process.exit(1)
      }
    }
    runIds.push(...pageIds)
    if (pageIds.length < PER_PAGE) break
  }
  return runIds
}

/**
 * The `stuck-queued-count` mode handler.
 * @param {string} mode
 * @param {object} env
 * @param {object} stdout
 * @returns {number}
 */
export function runStuckQueuedCount(mode, env, stdout) {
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
  return 0}

  /**
   * The `stuck-queued-cancel` mode handler: the self-heal sweep.
   * @param {string} mode
   * @param {object} env
   * @param {object} stdout
   * @returns {number}
   */
export function runStuckQueuedCancel(mode, env, stdout) {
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
  // are needed (not the total), so the shared bounded page walk
  // (listStuckRunIds). A dead list query is fatal before any
  // cancel (a dead query must never read as a clean queue).
  const runIds = listStuckRunIds({ ghBin, repository, beforeIso, maxPages, mode })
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
return 0}

/**
 * The `stuck-queued-residue-count` mode handler: the post-sweep
 * re-measure.
 * @param {string} mode
 * @param {object} env
 * @param {object} stdout
 * @returns {number}
 */
export function runStuckQueuedResidueCount(mode, env, stdout) {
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
  // cancel mode reads (listStuckRunIds; the ids are needed for
  // the per-run classification). A dead list query is fatal
  // before any classification (a dead query must never read as
  // resolved).
  const runIds = listStuckRunIds({ ghBin, repository, beforeIso, maxPages, mode })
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
return 0}

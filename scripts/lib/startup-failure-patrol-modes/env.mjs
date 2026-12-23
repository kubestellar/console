/**
 * startup-failure-patrol-modes/env.mjs
 *
 * The env-parsing helpers every mode arm reads (issue #25830, the
 * entry-script split): requireEnv, the LOOKBACK_HOURS /
 * STUCK_THRESHOLD_HOURS / STUCK_CANCEL_MAX_PAGES numeric readers, the
 * NOW clock reader, the total-count query helper, and the policy
 * cutoff resolution. They were written for the first arm and reused
 * by copy in the entry script; the split moves them beside the mode
 * families they serve so a new mode imports them instead of growing
 * the entry file.
 *
 * The polarity contract is unchanged and shared: a malformed env
 * value fails the mode loudly (exit 1) rather than silently widening
 * or narrowing a window - a NaN lookback read as "everything" would
 * page to MAX_PAGES pointlessly or report a false all-clear, a NaN
 * stuck threshold would count legitimately-queued young runs as
 * stuck or never fire on any zombie, and a malformed NOW would widen
 * or narrow the window unnoticed.
 */

import { execFileSync } from 'node:child_process'
import {
  buildPoliciesUrl,
  buildPolicyUrl,
  parsePolicyList,
  resolvePolicyCutoffMs,
  DEFAULT_POLICY_CUTOFF_ISO,
  POLICY_CUTOFF_ENV,
} from '../startup-failure-patrol-windows.mjs'
import {
  MAX_BUFFER_BYTES,
} from '../startup-failure-patrol-pages.mjs'
import {
  PATROL_EVENT,
} from '../startup-failure-patrol-constants.mjs'
import {
  DEFAULT_STUCK_THRESHOLD_HOURS,
} from '../startup-failure-patrol-windows.mjs'
import {
  DEFAULT_LOOKBACK_HOURS,
  DEFAULT_STUCK_CANCEL_MAX_PAGES,
  DEFAULT_EVENT_CALLER_WINDOW_HOURS,
  DEFAULT_QUOTA_WINDOW_HOURS,
} from '../startup-failure-patrol.mjs'

/**
 * Reads a required env var. A missing binding fails the mode: the
 * workflow's own env wiring is the contract, and a silent default
 * would read as a measurement that was never made.
 * @param {string} name
 * @param {object} env
 * @returns {string}
 */
export function requireEnv(name, env) {
  const value = env[name]
  if (!value) {
    process.stderr.write(`startup-failure-patrol.mjs: missing required env var ${name}\n`)
    process.exit(1)
  }
  return value
}

/**
 * The lookback window, in hours, from LOOKBACK_HOURS (default 26).
 * @param {object} env
 * @returns {number}
 */
export function lookbackHours(env) {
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
 * silently widening or narrowing the window - the same contract
 * lookbackHours carries: a NaN threshold read as "everything" would
 * count legitimately-queued young runs as stuck; read as "nothing",
 * it would never fire on any zombie (and this repository's 35
 * zombies would read as a clean window).
 * @param {object} env
 * @returns {number}
 */
export function stuckThresholdHours(env) {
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
 * The window for `event-caller-failure-count`, from
 * EVENT_CALLER_WINDOW_HOURS (default 26, a separate constant from
 * LOOKBACK_HOURS - see DEFAULT_EVENT_CALLER_WINDOW_HOURS). Malformed
 * input fails loudly rather than silently widening or narrowing the
 * window, the same contract lookbackHours and stuckThresholdHours
 * carry: a NaN window read as "everything" would count long-settled
 * June/July history as a live incident on every run (the file
 * backstop re-alarming daily), and read as "nothing" would blind the
 * mode to any real window.
 * @param {object} env
 * @returns {number}
 */
export function eventCallerWindowHours(env) {
  const raw = env.EVENT_CALLER_WINDOW_HOURS
  if (raw === undefined || raw === '') return DEFAULT_EVENT_CALLER_WINDOW_HOURS
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    process.stderr.write(
      `startup-failure-patrol.mjs: invalid EVENT_CALLER_WINDOW_HOURS '${raw}' (expected a positive number)\n`,
    )
    process.exit(1)
  }
  return parsed
}

/**
 * The window for `quota-429-count`, from QUOTA_WINDOW_HOURS (default
 * 2, a separate constant from every other window - see
 * DEFAULT_QUOTA_WINDOW_HOURS). Malformed input fails loudly rather
 * than silently widening or narrowing the window, the same contract
 * lookbackHours and eventCallerWindowHours carry: a NaN window read
 * as "everything" would re-alarm on months of settled history every
 * 30 minutes, and read as "nothing" would blind the mode to any real
 * burst.
 * @param {object} env
 * @returns {number}
 */
export function quotaWindowHours(env) {
  const raw = env.QUOTA_WINDOW_HOURS
  if (raw === undefined || raw === '') return DEFAULT_QUOTA_WINDOW_HOURS
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    process.stderr.write(
      `startup-failure-patrol.mjs: invalid QUOTA_WINDOW_HOURS '${raw}' (expected a positive number)\n`,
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
export function stuckCancelMaxPages(env) {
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
 * The clock a mode computes its window from. `NOW` is a test override
 * only (the workflow never sets it); absent it, the real clock.
 * Reading it here - not just in patrol-body - keeps the modes on one
 * clock in tests and stops the CLI tests aging out as the fixture
 * timestamps drift behind the wall clock: with the real clock,
 * filterRunsToWindow drops every fixture line once `now` passes the
 * newest `created_at` + LOOKBACK_HOURS.
 * @param {object} env
 * @returns {Date}
 */
export function envNow(env) {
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
 * The count query behind `stuck-queued-count`: runs
 * `gh api <url> --jq .total_count` and returns the server-computed
 * integer. The count is the Actions API's own `total_count` for the
 * window (`per_page=1` keeps one run body on the wire while the total
 * stays exact no matter how many runs the window holds - the same
 * exact-total mechanism the walk's whole-window probe uses); the
 * `--jq` projection keeps stdout to the single integer.
 *
 * A dead query must fail the mode, never read as a clean window: this
 * helper exits 1 with a mode-scoped diagnostic and no count line is
 * printed by the caller (a false all-clear AND a false alarm are both
 * failures of the one detector the class has). An unparsable response
 * takes the same path - `total_count` is a JSON number, so anything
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
export function queryRunCount({ ghBin, url, mode, context }) {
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
 * `maxBuffer` for the policy-list/detail calls. The responses are a few
 * kilobytes; 1 MiB is generous headroom without the runs query's own
 * large bound.
 */
const POLICY_MAX_BUFFER_BYTES = 1024 * 1024

/**
 * Best-effort read of the repository's Actions policy details. Returns
 * null (never throws) on any failure so the caller falls back to
 * POLICY_CUTOFF / the built-in default; the failure is logged to
 * stderr because a silent fallback would hide a token-permission change
 * that quietly pins the cutoff to the built-in default.
 * @param {string} ghBin
 * @param {string} repository
 * @returns {Array<object>|null} policy detail objects, or null
 */
export function fetchPolicyDetails(ghBin, repository) {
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
 * `created_at`; then the POLICY_CUTOFF override; then the built-in
 * default. A malformed POLICY_CUTOFF fails the patrol loudly (same
 * contract as LOOKBACK_HOURS): reading it as "no cutoff" would
 * re-open the re-filing bug, and reading it as "far future" would
 * blind the patrol.
 * @param {string} ghBin
 * @param {string} repository
 * @param {object} env
 * @returns {number} epoch ms
 */
export function policyCutoffMs(ghBin, repository, env) {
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

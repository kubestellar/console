/**
 * startup-failure-patrol-windows.mjs (lib half, split from
 * startup-failure-patrol.mjs in #25769)
 *
 * The patrol's time-window and policy-cutoff helpers: the lookback and
 * slice arithmetic that bounds a walk, the client-side window filters,
 * and the repository-policy cutoff resolution the burst window is
 * trimmed by (issue #25687's re-filing fix). Pure functions, no
 * process plumbing - the CLI and the entry module import them.
 */

import { PATROL_EVENT } from './startup-failure-patrol-constants.mjs'
import { PAGE_RUNS_PREFIX, WINDOW_TOTAL_PREFIX } from './startup-failure-patrol-pages.mjs'

/**
 * The default stuck-run threshold for `stuck-queued-count`, in hours:
 * how old a run still in `queued` must be before it counts as stuck
 * (issue #25720, the port of kubestellar-mcp's stuck-queued-count
 * #1552 and docs' #7905 - the run-that-never-starts class). This
 * repository's queue latency is ~0s on every run that starts (the
 * 2026-12-11 `queued` set includes one legitimately in-flight run
 * that transitioned within the same second), so 6h is far above any
 * legitimate delay while still catching a same-day zombie. The
 * threshold is deliberately independent of the lookback window: the
 * lookback bounds a CONCLUDED run's class, this bounds a never-
 * started run's age, and coupling them would widen one by widening
 * the other.
 */
export const DEFAULT_STUCK_THRESHOLD_HOURS = 6

/**
 * The API path of the repository's Actions policies list (the
 * "Allow pull_request_target for PR automation workflows" repository
 * policy the 2026-12-09 remediation created in each managed repo,
 * policy ids 28092-28097). Its `created_at` is the activation instant
 * the burst cutoff is derived from.
 */
export function buildPoliciesUrl(repository) {
  return `repos/${repository}/actions/policies`
}

/**
 * The API path of one policy's detail (the list endpoint omits the
 * `rules` array, where the allowed-events list lives).
 * @param {string} repository - e.g. "kubestellar/console"
 * @param {string|number} policyId
 * @returns {string}
 */
export function buildPolicyUrl(repository, policyId) {
  return `repos/${repository}/actions/policies/${policyId}`
}

/**
 * Parses the policies-list response into the fields the cutoff needs
 * (`id`, `created_at`, `enforcement`). Throws on anything that is not
 * the documented `{total_count, policies: [...]}` shape: a caller that
 * cannot read the list must fall back to its configured cutoff, not
 * read a malformed response as "no policy".
 * @param {string} json - the raw response body
 * @returns {Array<{id: string|number, created_at: string, enforcement: string}>}
 */
export function parsePolicyList(json) {
  let parsed
  try {
    parsed = JSON.parse(json)
  } catch {
    throw new Error('policies response is not JSON')
  }
  if (!parsed || !Array.isArray(parsed.policies)) {
    throw new Error('policies response carried no policies array')
  }
  return parsed.policies.map((policy) => ({
    id: policy.id,
    created_at: typeof policy.created_at === 'string' ? policy.created_at : '',
    enforcement: typeof policy.enforcement === 'string' ? policy.enforcement : '',
  }))
}

/**
 * Whether one policy's rules allow `event`. Only `restrict_action_events`
 * rules constrain which events may start a workflow, and their
 * `allowed_events` is an allow-list, so a policy without such a rule
 * (or with a list that omits the event) does not permit it.
 * @param {object} policy - a policy DETAIL object (with `rules`)
 * @param {string} [event] - defaults to PATROL_EVENT
 * @returns {boolean}
 */
export function policyAllowsEvent(policy, event = PATROL_EVENT) {
  if (!policy || !Array.isArray(policy.rules)) return false
  return policy.rules.some(
    (rule) =>
      rule &&
      rule.type === 'restrict_action_events' &&
      rule.parameters &&
      Array.isArray(rule.parameters.allowed_events) &&
      rule.parameters.allowed_events.includes(event),
  )
}

/**
 * Resolves the burst cutoff, in epoch milliseconds, from the repository's
 * policy details: the EARLIEST `created_at` among active policies whose
 * rules allow `pull_request_target`.
 *
 * Earliest, not latest: the cutoff marks the instant the event became
 * allowed, and a `pull_request_target` run created before that instant
 * could not start under the then-current policy - it is settled history,
 * not evidence of a current burst (the 2026-12-10 re-filing: five repos
 * re-filed runs created 15:01-15:14Z against policies created 15:27Z).
 * A second, later-enabling policy must not push the cutoff forward past
 * genuine post-activation failures.
 *
 * Returns null when no active policy allows the event (the caller falls
 * back to its configured cutoff): "no enabling policy" is a state the
 * caller must name explicitly, never silently treat as "no cutoff".
 * @param {Array<object>} policyDetails - policy detail objects
 * @param {string} [event] - defaults to PATROL_EVENT
 * @returns {number|null} epoch ms, or null
 */
export function resolvePolicyCutoffMs(policyDetails, event = PATROL_EVENT) {
  if (!Array.isArray(policyDetails)) return null
  let earliest = null
  for (const policy of policyDetails) {
    if (!policy || policy.enforcement !== 'active') continue
    if (!policyAllowsEvent(policy, event)) continue
    const ms = Date.parse(policy.created_at ?? '')
    if (!Number.isFinite(ms)) continue
    if (earliest === null || ms < earliest) earliest = ms
  }
  return earliest
}

/**
 * Fallback burst cutoff (ISO-8601, whole seconds UTC), used only when
 * neither the repository's Actions policy API nor the POLICY_CUTOFF env
 * override yields an instant. The value is the earliest activation
 * instant recorded for the fleet's "Allow pull_request_target for PR
 * automation workflows" policies (2026-12-09T15:27:20Z), so a run
 * created before the remediation can never re-file a settled burst even
 * on a runner whose token cannot read the policies endpoint.
 */
export const DEFAULT_POLICY_CUTOFF_ISO = '2026-12-09T15:27:20Z'

/**
 * The env var a caller uses to override the cutoffs above (the
 * "configurable date" fallback): an ISO-8601 instant. Empty/unset
 * means "use the policy API, then DEFAULT_POLICY_CUTOFF_ISO".
 */
export const POLICY_CUTOFF_ENV = 'POLICY_CUTOFF'

/**
 * Splits a [since, until] window into disjoint [since, until] slices
 * whose endpoints differ by one second, so the inclusive-on-both-ends
 * `created=A..B` ranges the API serves never double-count a run that
 * lands exactly on a boundary instant (verified live 2026-12-09:
 * a run created exactly at instant T matches both `T-1..T` and
 * `T..T`, and the disjoint `06:28..08:26:54` + `08:26:55..08:30`
 * slices sum exactly to the whole window's total_count, 1081+1=1082).
 *
 * The number of slices is `slices` (>= 1). The first slice starts at
 * `since` and the last ends one second before `until` when the window
 * is open-ended (`untilIso` null, the whole lookback); the CLI slices
 * only when the API's own window total proves the whole window
 * exceeds the enumeration ceiling, so a normal sub-1000 window never
 * pays the extra queries.
 *
 * Second precision, not milliseconds: the API's `created` filter
 * matches at whole-second granularity, so millisecond-offset slice
 * bounds would re-introduce boundary runs into two slices.
 * @param {string} sinceIso - window start, whole-second ISO-8601
 * @param {number} slices - how many disjoint slices to produce
 * @param {Date} [now] - the walk's clock, for the open-ended end
 * @returns {Array<[string, string|null]>} per-slice [since, until]
 *   pairs; until is null only for the LAST slice of an open-ended
 *   window (the `..*` range), and a concrete whole-second instant for
 *   every other slice
 */
export function windowSlices(sinceIso, slices, now = new Date()) {
  if (!Number.isInteger(slices) || slices < 1) {
    throw new Error(`windowSlices: slices must be a positive integer, got ${slices}`)
  }
  const sinceMs = Date.parse(sinceIso)
  if (!Number.isFinite(sinceMs)) {
    throw new Error(`windowSlices: sinceIso must be a parseable ISO-8601 instant, got ${sinceIso}`)
  }
  const startSec = Math.floor(sinceMs / 1000) * 1000
  // The window ends "now": the CLI's own lookback filter
  // (filterRunsToWindow) drops anything past `now`, so slices may end
  // at now without losing runs. Whole-second floor keeps bounds at
  // the API's matching granularity. Slices are bounded (never
  // open-ended `..*`): every slice's total_count is then comparable,
  // and a run created after the walk's clock is outside the window
  // the lookback filter enforces anyway.
  const endSec = Math.floor(now.getTime() / 1000) * 1000
  const sliceSpan = Math.max(1, Math.ceil((endSec - startSec) / slices / 1000))
  const out = []
  let cursor = startSec
  for (let i = 0; i < slices; i++) {
    const last = i === slices - 1
    // Each slice covers [cursor, cursor + sliceSpan - 1] seconds; the
    // next starts one second later, so the inclusive-on-both-ends
    // ranges never share a boundary instant. The LAST slice ends at
    // the window's own end so no run inside [since, now] is dropped.
    const sliceEnd = last ? endSec : cursor + (sliceSpan - 1) * 1000
    out.push([isoSecond(cursor), isoSecond(sliceEnd)])
    cursor = sliceEnd + 1000
  }
  return out
}

/**
 * Formats a whole-second ISO-8601 instant with a trailing Z (the
 * `created=` filter's native shape).
 * @param {number} ms - epoch milliseconds (already floored to seconds)
 * @returns {string}
 */
function isoSecond(ms) {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

/**
 * The lookback cutoff for `LOOKBACK_HOURS` hours before `now`,
 * as an ISO-8601 instant with a trailing Z.
 * @param {number} lookbackHours
 * @param {Date} [now] - overridable for unit tests
 * @returns {string}
 */
export function lookbackCutoff(lookbackHours, now = new Date()) {
  return new Date(now.getTime() - lookbackHours * 3600 * 1000)
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
}

/**
 * Filters TSV run lines to the lookback window.
 *
 * Defense in depth: the server-side `created=` window already bounds
 * the pages this sees, but the client-side window re-filter keeps
 * LOOKBACK_HOURS overridable by tests and tolerates clock skew between
 * the runner and the API's created timestamps. Malformed created_at
 * values are skipped, not fatal (a run with no parseable timestamp
 * cannot be shown to be in or out of the window).
 *
 * Takes and returns TSV lines (the RUNS_JQ projection's run lines, or
 * renderRunTsv output): the burst-class event filter moved server-side
 * into RUNS_JQ, so the client-side half of the old filter is the window
 * check alone. The pagination marker lines a page carries
 * (`# page_runs <n>`) are passed through untouched so the CLI can strip
 * them from the stream while this filters the run lines around them.
 * @param {string} tsv - run lines (and optionally marker lines)
 * @param {number} lookbackHours
 * @param {Date} [now] - overridable for unit tests
 * @returns {string} the surviving lines, newline-terminated when
 *   non-empty; the empty string when no run is in the window
 */
export function filterRunsToWindow(tsv, lookbackHours, now = new Date()) {
  if (typeof tsv !== 'string' || tsv === '') return ''
  const cutoffMs = now.getTime() - lookbackHours * 3600 * 1000
  const kept = []
  for (const line of tsv.split('\n')) {
    if (line === '') continue
    if (line.startsWith(PAGE_RUNS_PREFIX)) {
      kept.push(line)
      continue
    }
    const created_at = line.split('\t')[2] ?? ''
    const createdMs = Date.parse(created_at)
    // A run with no parseable timestamp cannot be shown to be in or out
    // of the window; skipping it is the conservative non-fatal read.
    if (Number.isFinite(createdMs) && createdMs >= cutoffMs) kept.push(line)
  }
  return kept.length === 0 ? '' : kept.join('\n') + '\n'
}

/**
 * Drops run lines created BEFORE the policy-activation cutoff, so a
 * resolved burst's settled history cannot re-file (the 2026-12-10
 * re-filing: runs created 15:01-15:14Z, policy created 15:27Z, all
 * inside the 26-hour lookback window).
 *
 * A run at exactly the cutoff instant is kept (the policy is in force
 * from `created_at`). Malformed `created_at` values are dropped: a run
 * that cannot be shown to be post-policy cannot evidence a current
 * failure, and the caller's "at least one post-cutoff run files"
 * contract is only as strong as this filter.
 *
 * Marker lines (`# page_runs`, `# window_total`) pass through untouched
 * so this composes with filterRunsToWindow in either order.
 * @param {string} tsv - run lines (and optionally marker lines)
 * @param {number|null} cutoffMs - epoch ms; null means no cutoff and
 *   the input passes through unchanged (the caller always supplies one
 *   from the policy API, POLICY_CUTOFF, or DEFAULT_POLICY_CUTOFF_ISO)
 * @returns {string} the surviving lines, newline-terminated when
 *   non-empty; the empty string when no run is at or after the cutoff
 */
export function filterRunsAfterCutoff(tsv, cutoffMs) {
  if (typeof tsv !== 'string' || tsv === '') return ''
  if (!Number.isFinite(cutoffMs)) return tsv
  const kept = []
  for (const line of tsv.split('\n')) {
    if (line === '') continue
    if (line.startsWith(PAGE_RUNS_PREFIX) || line.startsWith(WINDOW_TOTAL_PREFIX)) {
      kept.push(line)
      continue
    }
    const createdMs = Date.parse(line.split('\t')[2] ?? '')
    if (Number.isFinite(createdMs) && createdMs >= cutoffMs) kept.push(line)
  }
  return kept.length === 0 ? '' : kept.join('\n') + '\n'
}

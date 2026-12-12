/**
 * startup-failure-patrol.mjs (lib half)
 *
 * Pure query-shaping, filtering and rendering helpers for the
 * Actions-API `startup_failure` patrol (issue #25210, the workflows-lane
 * half of the maintainer's 2026-12-08 decision): the only viable
 * detector for the correlated `pull_request_target` `startup_failure`
 * burst class documented in docs/runbooks/pr-target-startup-failure.md.
 *
 * Why a patrol at all: a `workflow_run`-triggered arm can never observe
 * a source run that concluded `startup_failure` — GitHub does not start
 * the downstream run for such a source (proven in
 * kubestellar/console-kb#3980, re-verified 2026-12-04) — so
 * .github/workflows/workflow-failure-issue.yml cannot be extended to
 * cover the burst class. The only working detection shape is a
 * scheduled workflow querying the Actions API over a lookback window;
 * that workflow (.github/workflows/startup-failure-patrol.yml) calls
 * this module through the thin CLI in scripts/startup-failure-patrol.mjs.
 *
 * The shape is the same patrol four sibling repositories already run
 * (kubestellar/console-kb#4048, kubestellar/homebrew-tap#817's landed
 * workflow, kubestellar/console-marketplace, kubestellar/kubestellar-mcp),
 * ported to this repository's lib-module-plus-thin-CLI convention
 * (scripts/lib/perf-regression-helpers.mjs + scripts/perf-regression-issue.mjs)
 * so the pure functions are unit-testable with node:test in-process
 * while the CLI holds the process plumbing.
 *
 * No exporter, metrics backend, or off-box data flow: the callers print
 * stdout only. The query helper builds a URL; the caller decides how
 * to fetch it (the CLI uses `gh api`, overridable for tests).
 */

/**
 * Runs the Actions API will return per page (the API's maximum).
 */
export const PER_PAGE = 100

/**
 * Sanity cap on pagination so a pathological result set cannot loop a
 * scheduled job forever (the 2026-12-04/05 burst put 1000+ runs in this
 * repository alone: 583 Hold Issue Guard failures on Dec 4 by itself).
 *
 * Raised 10 -> 30 (2026-12-09) after the first capped patrol run
 * (48261073240): the Dec-4..9 burst put 1082 in-window runs in this
 * repository against the old 10-page x 100-run cap, so the patrol
 * red on its own page-cap contract instead of reporting the window.
 * Raising MAX_PAGES alone is NOT sufficient - see
 * ENUMERATION_ITEM_LIMIT and windowSlices below: the Actions API
 * stops serving filtered `created=`-bounded runs queries past the
 * first 1000 matched items (page 11 of per_page=100 returns
 * `total_count: 0, workflow_runs: []` while the window holds 1082),
 * so a walk that only pages deeper would stop on that empty page and
 * silently report 1000 of 1082 - the exact truncation the #25472
 * class forbids. The slice walk is what actually covers the window;
 * this cap bounds each slice's walk.
 */
export const MAX_PAGES = 30

/**
 * The GitHub Actions runs-list enumeration ceiling: a runs query
 * filtered by `status=` + `created=` stops enumerating after this
 * many matched items no matter what page is requested (verified
 * live 2026-12-09 on the 1082-run window: page 10 of per_page=100
 * serves 100 runs with total_count 1059+; page 11 serves
 * `total_count: 0, workflow_runs: []`; the same boundary holds at
 * per_page=50 page 21 and per_page=1 page 1001). The server-side
 * `total_count` for the whole window query stays servable beyond
 * the ceiling (it is response metadata, not enumerated items), which
 * is the anchor the slice walk's sum verification compares against.
 * A window larger than this is walked as disjoint time slices (see
 * windowSlices), each of which gets its own enumeration budget -
 * the same shape scripts/build-accm-history.mjs's dateSlices uses
 * against the GitHub Search 1000-result cap.
 */
export const ENUMERATION_ITEM_LIMIT = 1000

/**
 * The number of time slices the window walk may split the lookback
 * window into (a cap so a pathological clock or a huge LOOKBACK_HOURS
 * cannot loop the scheduled job forever). Each slice walks up to
 * MAX_PAGES pages of PER_PAGE runs; with the slice count below, the
 * walk covers up to 30 x 100 x 24 = 72,000 in-window runs before the
 * cap-exhaustion contract fails the mode - three orders of magnitude
 * above the largest burst on record (1082).
 */
export const MAX_SLICES = 24

/**
 * Default lookback window in hours: slightly more than a day so a
 * daily patrol never misses a burst that straddles two patrol runs.
 */
export const DEFAULT_LOOKBACK_HOURS = 26

/**
 * Byte budget for the rendered patrol comment/issue body. GitHub
 * rejects issue bodies over 65,536 characters; the Dec-4..9 burst's
 * 1082 in-window runs project to a ~180 KB run table (166 bytes per
 * row measured on the console-kb sibling's landed 130-run comment),
 * so the patrol would post its all-clear-shaped record only to have
 * the create/comment call fail on the size limit. The renderer keeps
 * the run table within this budget and states the truncation in the
 * body itself (oldest-first rows are the ones dropped: the renderer
 * normalizes its input to globally newest-first first, because the
 * slice walk concatenates oldest slice first - see newestFirstRuns).
 */
export const BODY_BYTE_BUDGET = 60_000

/**
 * The burst class the patrol scopes to: only `pull_request_target`
 * runs. Ordinary scheduled or push startup failures are the alert
 * workflow's own (live) coverage question, not this patrol's.
 */
export const PATROL_EVENT = 'pull_request_target'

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
 * The closed vocabulary of the record's `stuck_action` leg (issue
 * #25766): what the stuck arm did about the window it measured.
 * Mirrors the burst arm's action semantics word for word where the
 * arms behave identically (`none` is a MEASURED clean window, never an
 * absent measurement - that is `unknown`), and adds the one outcome
 * the stuck arm alone can produce once the self-heal sweep lands
 * (`cancel_clean`: the sweep cleared every zombie it measured, so the
 * alarm branch never ran). Kept as a constant so the CLI's validation
 * and the tests' vocabulary assertions cannot drift apart.
 */
export const STUCK_ACTION_VOCABULARY = ['none', 'issue', 'comment', 'cancel_clean', 'unknown']

/**
 * Builds the Actions API endpoint whose `.total_count` is the
 * repository's count of runs still `queued` older than the threshold
 * (the `stuck-queued-count` mode, issue #25720, the port of
 * kubestellar-mcp's stuck-queued-count #1552 and docs' #7905 - the
 * run-that-never-starts class: 35 live instances in this repository,
 * oldest created 2026-03-05, every one with zero jobs ever created).
 *
 * Why `per_page=1` and a `created=*..<before>` range, not a fetched
 * page count: the count must be the API's own server-computed
 * `total_count` for the window, the same exact-total mechanism the
 * walk's whole-window probe uses (`total_count` is response metadata,
 * served beyond the enumeration ceiling - a fetched page is capped by
 * whatever limit fetched it). The window upper bound is stated once,
 * server-side, in the `created` parameter: every run created before
 * it and still `queued` counts, so legitimately-queued young runs are
 * excluded by the API itself, not by a client-side filter that could
 * disagree with the server's boundary.
 *
 * Why no workflow filter (unlike buildRunsUrl's event filter, which
 * rides the --jq projection): the stuck-run class spans every
 * workflow in the repository - this repository's 35 live instances
 * cover 24 distinct workflows - and pinning one workflow would read
 * as a clean window while a zombie sat on every other workflow.
 *
 * @param {string} repository - e.g. "kubestellar/console"
 * @param {string} beforeIso - the window's upper bound (now minus the
 *        stuck threshold), an ISO-8601 instant at second precision
 *        (lookbackCutoff's output)
 * @returns {string} the `gh api` path+query
 */
export function buildStuckQueuedUrl(repository, beforeIso) {
  return `repos/${repository}/actions/runs?status=queued&created=*..${beforeIso}&per_page=1`
}

/**
 * The stuck-queued verdict from a measured stuck-run count (the
 * `stuck-queued-count` mode's classification, issue #25720).
 *
 * `stuck` is the detected state - one or more runs still `queued`
 * older than the threshold, the alarm a caller exists to file - not a
 * mode failure, so a well-formed non-zero count is a valid output the
 * mode prints (`run_count=N`, `status=stuck`, exit 0); the alarm
 * branch (filing the issue, exiting 1 to red the caller) belongs to
 * the caller, the same polarity `patrolStatus` gives a burst. `clean`
 * is the healthy window. `query_error` is a failure of the mode's own
 * query and must never read as either: an empty or non-numeric count
 * is a broken query result, not a zero - the same polarity rule
 * `patrolStatus` applies to the burst window (a dead query must never
 * report a false all-clear, and never a false alarm either: both cost
 * an operator trust in the one detector the class has).
 *
 * @param {number|string} runCount - the measured count, or the literal
 *        string "unknown" when the query failed
 * @returns {'clean'|'stuck'|'query_error'} the status vocabulary
 */
export function stuckQueuedStatus(runCount) {
  if (runCount === 'unknown') return 'query_error'
  const n = Number(runCount)
  if (runCount === '' || runCount === undefined || runCount === null) return 'query_error'
  if (!Number.isFinite(n) || n < 0) return 'query_error'
  return n > 0 ? 'stuck' : 'clean'
}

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
 * Prefix of the pagination marker line RUNS_JQ emits first per page.
 */
export const PAGE_RUNS_PREFIX = '# page_runs '

/**
 * Prefix of the window-total marker line RUNS_JQ emits when the API
 * response carries `total_count` (the server-computed count of ALL
 * `startup_failure` runs matching the same window query, not just the
 * fetched page). The cap-exhaustion contract (homebrew-tap #905's
 * shape, the contract the accepted #25472 class names) compares this
 * against the fetched total so a capped walk can distinguish
 * "the window is bigger than the cap" (fatal, both numbers named) from
 * "the cap exactly covered the window" (full report, exit 0).
 */
export const WINDOW_TOTAL_PREFIX = '# window_total '

/**
 * The server-side `gh api --jq` projection for one runs page (the
 * sibling-repo #846/#4049 shape).
 *
 * Why project at all: the raw runs page for the 2026-12-04/05 burst
 * exceeded 1 MiB, past `execFileSync`'s default `maxBuffer`, which
 * kills `list-runs` with `spawnSync gh ENOBUFS` on page 1, before any
 * pagination logic runs, on exactly the burst day the patrol exists
 * for. Projecting to the four TSV fields the CLI actually consumes
 * (plus the pagination marker line) keeps the child's stdout in
 * kilobytes regardless of window size.
 *
 * Output contract, one value per line:
 *   - the window-total marker `# window_total <n>` on the first page
 *     (and only there; later pages repeat the same total, which the
 *     reader overwrites idempotently), where <n> is the API response's
 *     server-computed `total_count` for the SAME window query - every
 *     `startup_failure` run the API matches, not just the fetched
 *     pages. Emitted only when the response carries a numeric
 *     `total_count`; see pageWindowTotal;
 *   - the pagination marker `# page_runs <n>`, where <n> is the page's
 *     RAW run count (all `startup_failure` runs the API returned,
 *     BEFORE the event filter; see hasMorePages);
 *   - one `@tsv` line per `pull_request_target` run:
 *     `id\tname\tcreated_at\thead_branch` (the same four fields
 *     renderRunTsv emits; null names/branches render as empty fields).
 *
 * The burst-class event filter lives HERE, in the same --jq projection,
 * because the projected page no longer carries the `event` field
 * client-side; the lookback window stays client-side
 * (filterRunsToWindow) for the defense-in-depth reasons documented
 * there.
 */
export const RUNS_JQ = `(if .total_count then "# window_total " + (.total_count | tostring) else empty end),
  (.workflow_runs
  | (. | length | "# page_runs " + tostring),
    (map(select(.event == "${PATROL_EVENT}"))
    | map([(.id | tostring), .name, .created_at, .head_branch // ""] | @tsv)
    | .[]))`

/**
 * `maxBuffer` for the `gh api` child call, in bytes.
 *
 * 16 MiB: the projection keeps a real page in kilobytes, so this bound
 * only matters for the degenerate case (a window so large that even
 * the projected TSV passes the 1 MiB default, tens of thousands of
 * runs), and it must stay well under the runner's memory budget while
 * leaving headroom above the ~1 MB raw-page size that broke the 1 MiB
 * default.
 */
export const MAX_BUFFER_BYTES = 16 * 1024 * 1024

/**
 * Builds the Actions API runs URL for one page of `startup_failure`
 * runs created after `sinceIso`.
 *
 * The window is applied server-side via the API's `created=<since>..*`
 * parameter so a page is bounded by the API rather than by the
 * newest-first ordering a single page happens to have; the event filter
 * rides in the same call's --jq projection (see RUNS_JQ).
 * @param {string} repository - e.g. "kubestellar/console"
 * @param {string} sinceIso - ISO-8601 instant, e.g. "2026-12-07T09:00:00Z"
 * @param {number} [page] - 1-based page number
 * @returns {string} the `gh api` path (no leading slash)
 */
export function buildRunsUrl(repository, sinceIso, page = 1, untilIso = null) {
  const pagePart = page > 1 ? `&page=${page}` : ''
  const createdRange = untilIso === null ? `${sinceIso}..*` : `${sinceIso}..${untilIso}`
  return `repos/${repository}/actions/runs?status=startup_failure&created=${createdRange}&per_page=${PER_PAGE}${pagePart}`
}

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

/**
 * Renders one TSV line per run: `id\tworkflow-name\tcreated_at\thead_branch`.
 *
 * `head_branch` for a `pull_request_target` run is the source branch of
 * the PR that triggered it; empty is rendered as an empty field (the API
 * omits the key for deleted branches) and the tab-separated shape keeps
 * the patrol-body renderer and any consumer line-oriented.
 * @param {Array<object>} runs
 * @returns {string} lines joined by \n, with a trailing newline when
 * non-empty; the empty string for an empty window (a clean window).
 */
export function renderRunTsv(runs) {
  if (!Array.isArray(runs) || runs.length === 0) return ''
  return runs
    .map((run) =>
      [
        String(run.id),
        typeof run.name === 'string' ? run.name : '',
        typeof run.created_at === 'string' ? run.created_at : '',
        typeof run.head_branch === 'string' ? run.head_branch : '',
      ].join('\t'),
    )
    .join('\n') + '\n'
}

/**
 * Parses the TSV `renderRunTsv` produces (round-trip helper for the
 * body renderer; the CLI pipes list-runs output into patrol-body).
 * @param {string} tsv
 * @returns {Array<{id: string, name: string, created_at: string, head_branch: string}>}
 */
export function parseRunTsv(tsv) {
  if (typeof tsv !== 'string' || tsv === '') return []
  const runs = []
  for (const line of tsv.split('\n')) {
    if (line === '') continue
    const [id, name, created_at, head_branch] = line.split('\t')
    if (id === undefined) continue
    runs.push({
      id,
      name: name ?? '',
      created_at: created_at ?? '',
      head_branch: head_branch ?? '',
    })
  }
  return runs
}

/**
 * Escapes a value for interpolation into a markdown table cell
 * (the lib_md_escape.sh rule, Node-shaped; sibling-repo #836's
 * hardening, mirrored here).
 *
 * `head_branch` for a `pull_request_target` run is the attacker-chosen
 * source branch of any outside PR — Git ref-name rules still allow
 * backticks, pipes, brackets, `<`, `>` and `&` — and the workflow name
 * is repo-maintained but untrusted input all the same. Unescaped, a
 * branch name like `` ev`il|[b](https://evil.example/x) `` breaks out
 * of the inline-code span, splits the table row and plants a live link
 * in an auto-filed issue an on-call maintainer reads mid-incident.
 *
 * Escapes `& < > ` [ ]` as HTML entities (they render as literal
 * characters on GitHub, so the reader still sees the original branch
 * name) and `|` as `\|` so a cell cannot break the table layout.
 * @param {string} value
 * @returns {string}
 */
export function mdEscapeField(value) {
  if (typeof value !== 'string') return ''
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('`', '&#96;')
    .replaceAll('[', '&#91;')
    .replaceAll(']', '&#93;')
    .replaceAll('|', '\\|')
}

/** The runbook section the patrol body links an operator to. */
export const RUNBOOK_INCIDENT_URL =
  'https://github.com/kubestellar/console/blob/main/docs/runbooks/pr-target-startup-failure.md'

/**
 * Puts walk output into the ONE order every downstream consumer
 * assumes: globally newest-first.
 *
 * Why this is a function and not a comment: the two walk shapes emit
 * different orders. A page walk (and a single slice's pages) is
 * newest-first because the API serves `created=`-filtered pages in
 * that order. The SLICE walk, however, concatenates its slices
 * oldest-slice-first (the CLI walks windowSlices' output front to
 * back, since each slice's own page 1 is that slice's newest runs, so
 * the joined stream is newest-first ONLY within each slice). A
 * consumer that assumes global newest-first input - the body
 * renderer's byte budget, which drops rows from the END of its input
 * so the freshest evidence survives - would on the slice path drop
 * exactly the newest slice instead (measured on a 1200-run 3-slice
 * render before this normalization: all 400 newest-slice rows dropped
 * while the truncation notice told the reader older runs had been
 * omitted).
 *
 * The walk output can also carry a run twice, when a slice boundary
 * lands mid-page (the API's inclusive-on-both-ends `created=A..B`
 * ranges make a boundary run match two slices; a duplicated raw count
 * is what the fetch-side `fetched >= total` verification tolerates,
 * so the walk can legitimately report more raw rows than the window
 * holds). This dedupes by run id so the reported line count, the
 * body's `N run(s)` line and the workflow's `run_count` output state
 * the window, not the walk.
 *
 * Stable within a tie (runs sharing a created_at keep the input's
 * relative order), and idempotent: already-newest-first input (the
 * page walk's) passes through with only the dedupe applied.
 * @param {Array<{id: string, name: string, created_at: string, head_branch: string}>} runs
 * @returns {Array<{id: string, name: string, created_at: string, head_branch: string}>}
 */
export function newestFirstRuns(runs) {
  if (!Array.isArray(runs) || runs.length === 0) return []
  const seen = new Set()
  const unique = []
  for (const run of runs) {
    if (seen.has(run.id)) continue
    seen.add(run.id)
    unique.push(run)
  }
  // newest-first = descending created_at. A non-parseable created_at
  // sinks to the end (its Date.parse is NaN): the window filter drops
  // such rows upstream anyway, and this only has to keep them out of
  // the freshest-evidence head without throwing on them.
  const stamp = (run) => {
    const ms = Date.parse(run.created_at)
    return Number.isFinite(ms) ? ms : -Infinity
  }
  return unique
    .map((run, index) => ({ run, index }))
    .sort((a, b) => {
      const at = stamp(a.run)
      const bt = stamp(b.run)
      if (at !== bt) return bt - at
      return a.index - b.index
    })
    .map((entry) => entry.run)
}

/**
 * Renders the markdown body for the burst issue/comment from the TSV
 * list-runs produced (the sibling patrol-body mode, Node-shaped).
 *
 * Used for both the new-issue and the comment-on-existing paths, like
 * workflow-failure-issue.yml's comment/issue body pair.
 * @param {object} options
 * @param {string} options.repository - e.g. "kubestellar/console"
 * @param {string} options.tsv - the list-runs output
 * @param {number} [options.lookbackHours]
 * @param {string} [options.now] - timestamp line, overridable by tests
 * @param {string} [options.patrolRunUrl] - link to the patrol run,
 *   appended when set (the workflow passes $GITHUB_SERVER_URL/...)
 * @returns {string}
 */
/**
 * The header-plus-trailer byte overhead of renderPatrolBody's output
 * (everything but the run-table rows): the body's fixed sections must
 * fit inside BODY_BYTE_BUDGET before any row is added, so the row
 * budget the renderer caps at is the total budget minus this. Measured
 * on the rendered skeleton (empty TSV) rather than hardcoded, so the
 * budget tracks body edits without a second constant to drift.
 * @param {string} repository - e.g. "kubestellar/console"
 * @returns {number} bytes (UTF-8 approximated by code units; body
 *   text is ASCII apart from escaped fields, which only shrink rows)
 */
function trailerBytes(repository) {
  return renderPatrolBody({
    repository,
    tsv: '',
  }).length
}

export function renderPatrolBody({
  repository,
  tsv,
  lookbackHours = DEFAULT_LOOKBACK_HOURS,
  now = new Date().toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC'),
  patrolRunUrl = '',
} = {}) {
  // Normalize to globally newest-first, deduped by run id, BEFORE the
  // byte budget runs: the budget drops rows from the END of its input
  // (keeping the freshest evidence), an invariant that holds only when
  // the input is newest-first - which the slice walk's
  // oldest-slice-first concatenation violates (see newestFirstRuns).
  // The summary line below therefore also counts the deduped window,
  // not the walk's raw row count (slice boundaries can duplicate a
  // run the API serves in two slices).
  const runs = newestFirstRuns(parseRunTsv(tsv))
  const lines = [
    '## pull_request_target startup_failure burst',
    '',
    `The scheduled Actions-API patrol found \`pull_request_target\` workflow runs that concluded \`startup_failure\` in the last ${lookbackHours} hours.`,
    '',
    '| Detail | Value |',
    '|--------|-------|',
    `| **Repository** | \`${mdEscapeField(repository)}\` |`,
    `| **Detected** | ${now} |`,
  ]
  if (patrolRunUrl) {
    lines.push(`| **Patrol run** | ${patrolRunUrl} |`)
  }
  lines.push('')
  if (runs.length > 0) {
    lines.push('| Run | Workflow | Created | Branch |')
    lines.push('|-----|----------|---------|--------|')
    // The run table is capped at BODY_BYTE_BUDGET bytes: GitHub rejects
    // bodies over 65,536 characters and a real burst window (1082 runs
    // on 2026-12-09) projects to ~180 KB of table. Rows are rendered
    // newest-first (newestFirstRuns normalizes both walk shapes to
    // that order) and the cap drops the OLDEST rows, so the freshest
    // evidence - what a responder triages first - always survives, and
    // the truncation is stated in the body itself rather than hidden.
    const rowBudget = BODY_BYTE_BUDGET - trailerBytes(repository)
    let used = 0
    let truncatedRows = 0
    for (const run of runs) {
      // Workflow name and branch are escaped: both can carry markdown
      // metacharacters, and branch is attacker-chosen via a PR source
      // branch. run_id and created_at come from the API and are inert.
      const row =
        `| [${run.id}](https://github.com/${repository}/actions/runs/${run.id}) | ${mdEscapeField(run.name)} | ${run.created_at} | \`${mdEscapeField(run.head_branch)}\` |\n`
      if (used + row.length > rowBudget) {
        truncatedRows = runs.length - lines.filter((l) => l.startsWith('| [')).length
        break
      }
      lines.push(row.slice(0, -1))
      used += row.length
    }
    const branches = new Set(runs.map((run) => run.head_branch))
    lines.push('', `**${runs.length} run(s) across ${branches.size} branch(es).**`, '')
    if (truncatedRows > 0) {
      lines.push(
        '',
        `**${truncatedRows} older run(s) omitted from this table to stay under the GitHub body size limit; the count above is the full window.** The oldest runs - the ones that establish burst duration - are visible via the patrol's own query (runbook's manual-check section).`,
        '',
      )
    }
  }
  lines.push(
    `Follow the [pull_request_target startup failure runbook](${RUNBOOK_INCIDENT_URL}): verify the burst signature, corroborate against sibling repositories before assuming a repo-local cause, and do not change any \`.github/workflows/\` file in response to a sibling-correlated burst.`,
    '',
    '---',
    '*This issue was automatically created by the startup-failure patrol workflow.*',
  )
  return `${lines.join('\n')}\n`
}

/**
 * The patrol run's outcome vocabulary for the `patrol-summary` record.
 *
 *   - `pass` - the query succeeded and the window is clean (zero
 *     in-class runs): the patrol's healthy quiet state;
 *   - `burst` - the query succeeded and the window holds one or more
 *     in-class runs: the patrol detected its class. The record marks
 *     the incident, not a patrol failure;
 *   - `query_error` - the list step's query failed; `runCount` is
 *     `unknown`, never zero. A dead query must never read as a clean
 *     window.
 *
 * `PATROL_STATUS` (the env the workflow's summary step reads) must be
 * derived from the list step's *outcome*, not from its count: the count
 * output and the query state are different facts, and keying the
 * status on the count alone is exactly how a failed query reads as a
 * clean window.
 *
 * An empty or non-numeric count is a broken query result, not a zero —
 * only a well-formed 0 may read as `pass` (the clean window).
 * @param {number|string} runCount - the measured count, or the literal
 *        string "unknown" when the query failed
 * @returns {'pass'|'burst'|'query_error'} the status vocabulary
 */
export function patrolStatus(runCount) {
  if (runCount === 0 || runCount === '0') return 'pass'
  if (
    (typeof runCount === 'number' && Number.isFinite(runCount) && runCount > 0) ||
    (/^[1-9][0-9]*$/.test(String(runCount)))
  ) {
    return 'burst'
  }
  return 'query_error'
}

/**
 * The `patrol-summary` mode's structured outcome record: the bounded
 * field set the CLI emits as one `PATROL_SUMMARY: {json}` line plus a
 * $GITHUB_STEP_SUMMARY table when that variable is set. `run_count`
 * stays a string so the literal `unknown` (a failed query) can never be
 * parsed as a clean `0` by anything reading the record numerically.
 *
 * The record carries TWO windows, because one patrol run measures two:
 * the startup_failure burst window (`list-runs`, the `status` /
 * `run_count` legs) and the run-that-never-starts window
 * (`stuck-queued-count`, the "Check for stuck queued runs" step, issue
 * #25720's wiring half #25732). The stuck legs are additive: a record
 * from a caller that passes no stuck inputs (the pre-#25732 shape, and
 * any sibling port that has not wired them yet) keeps its exact
 * previous field set except `stuck_status`/`stuck_run_count`, which
 * default to the literal `unknown` — never `clean`/`0` — so an absent
 * measurement can never read as a measured clean window, the same
 * polarity rule `run_count`'s `unknown` carries.
 *
 * The record's action legs are two for the same reason: `action` names
 * what the BURST arm's steps did (only they write `PATROL_ACTION`),
 * and `stuck_action` names what the stuck arm's alarm branch did
 * (issue #25766, the class the mcp sibling's #1573 review caught on
 * its alert canary: a run whose stuck alarm filed or commented on a
 * tracker must not record "none" for what the run did). `stuck_action`
 * carries the same absent-measurement polarity: unset defaults to
 * `unknown`, never `none`, so a caller that binds no stuck action can
 * never read as a measured did-nothing.
 * @param {object} options
 * @param {'pass'|'burst'|'query_error'} options.status - from
 *        {@link patrolStatus}
 * @param {string} options.runCount - the list step's count output, or
 *        the literal "unknown" after a failed query
 * @param {number} [options.lookbackHours]
 * @param {string} [options.action] - what the workflow did about the
 *        burst window ("none", "issue", "comment", "clean_window",
 *        "skipped"); defaults to "unknown"
 * @param {'clean'|'stuck'|'query_error'} [options.stuckStatus] - from
 *        {@link stuckQueuedStatus}; defaults to "unknown" (no stuck
 *        measurement in this record)
 * @param {string} [options.stuckRunCount] - the stuck window's
 *        `run_count` output, or the literal "unknown"; defaults to
 *        "unknown"
 * @param {string} [options.stuckAction] - what the stuck arm did about
 *        the stuck window ("none" for a measured clean window, "issue"
 *        when its alarm branch filed the tracker, "comment" when it
 *        appended to one, "cancel_clean" when the self-heal sweep
 *        cleared the window - reserved vocabulary for the
 *        #25755 wiring); defaults to "unknown" (no stuck action bound
 *        in this record)
 * @returns {Record<string, string|number>} the bounded record
 */
export function buildPatrolSummaryRecord({
  status,
  runCount,
  lookbackHours = DEFAULT_LOOKBACK_HOURS,
  action = 'unknown',
  stuckStatus = 'unknown',
  stuckRunCount = 'unknown',
  stuckAction = 'unknown',
} = {}) {
  return {
    level: status === 'query_error' || stuckStatus === 'query_error' ? 'error' : 'info',
    status,
    run_count: String(runCount),
    stuck_status: String(stuckStatus),
    stuck_run_count: String(stuckRunCount),
    stuck_action: String(stuckAction),
    lookback_hours: lookbackHours,
    action,
  }
}

/**
 * The (label, record key) pairs the patrol's step-summary table
 * renders, in table order. Lives beside the record builder so the
 * in-process table the CLI appends cannot drift from the record.
 * The stuck legs follow the burst legs they shadow, so the table reads
 * burst window first, stuck window second — the same order the
 * workflow's steps measure them in. The stuck action row sits beside
 * the stuck measurements it names (issue #25766): a record field
 * without a row is invisible in the one surface a green run leaves
 * behind.
 */
export const PATROL_SUMMARY_ROWS = [
  ['status', 'Status'],
  ['run_count', 'Runs in window'],
  ['stuck_status', 'Stuck-queued status'],
  ['stuck_run_count', 'Runs stuck queued'],
  ['stuck_action', 'Stuck arm action'],
  ['lookback_hours', 'Lookback (h)'],
  ['action', 'Action'],
]

/**
 * Renders the resolution-comment body a clean window posts on the
 * still-open burst-tracking issue (the `clean-window-body` mode).
 *
 * The tracker's close condition — "the burst clears **and** a patrol
 * window reports a clean pass" — has no detector for its second half
 * while every post-list step of the patrol workflow is gated on
 * `run_count != '0'`: on a clean window the patrol would go green and
 * silent exactly when the tracker needs its all-clear. This renderer
 * is that all-clear. The workflow posts this comment and then closes
 * the tracker (the recurring-report generators' dedupe-and-close
 * convention): the close is only reached on a clean window, with this
 * comment as the recorded evidence, and a later burst re-files or
 * comments as usual.
 * @param {object} options
 * @param {string} options.repository - e.g. "kubestellar/console"
 * @param {number} [options.lookbackHours]
 * @param {string} [options.now] - timestamp line, overridable by tests
 * @param {string} [options.patrolRunUrl] - link to the patrol run,
 *   appended when set
 * @returns {string}
 */
export function renderCleanWindowBody({
  repository,
  lookbackHours = DEFAULT_LOOKBACK_HOURS,
  now = new Date().toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC'),
  patrolRunUrl = '',
} = {}) {
  const lines = [
    '## Clean window: pull_request_target startup_failure burst',
    '',
    `The scheduled Actions-API patrol found **zero** \`pull_request_target\` workflow runs that concluded \`startup_failure\` in the last ${lookbackHours} hours.`,
    '',
    '| Detail | Value |',
    '|--------|-------|',
    `| **Repository** | \`${mdEscapeField(repository)}\` |`,
    `| **Clean window reported** | ${now} |`,
  ]
  if (patrolRunUrl) {
    lines.push(`| **Patrol run** | ${patrolRunUrl} |`)
  }
  lines.push(
    '',
    `This is the close condition this issue was waiting on: the tracker stays open until the burst clears **and** a patrol window reports a clean pass, and this run's ${lookbackHours}-hour lookback found no in-class run. Both halves now hold, so this patrol run closes the issue with this comment as the recorded evidence.`,
    '',
    `If the burst recurs, the patrol files a fresh tracker (or comments on one that is still open) within its next ${lookbackHours}-hour window.`,
    '',
    `Follow the [pull_request_target startup failure runbook](${RUNBOOK_INCIDENT_URL}) for the full close discipline.`,
    '',
    '---',
    '*This comment was automatically created by the startup-failure patrol workflow.*',
  )
  return `${lines.join('\n')}\n`
}

/**
 * Decides whether pagination should continue after a page.
 *
 * The page's raw run count (all `startup_failure` runs the API
 * returned, BEFORE the event filter) is compared against PER_PAGE so a
 * mixed-event full page (startup_failure runs triggered by
 * schedule/push alongside the pull_request_target ones — the expected
 * case during a burst) still pages on; filtering first and comparing
 * against PER_PAGE would read any such full page as partial and stop
 * pagination early, silently re-truncating the window oldest-runs-first
 * (the sibling-repo #846 lesson).
 * @param {number} pageRawCount - total runs in the page
 * @returns {boolean} true when another page should be fetched
 */
export function hasMorePages(pageRawCount) {
  return pageRawCount >= PER_PAGE
}

/**
 * Extracts the raw run count from one page's projected output, from
 * RUNS_JQ's `# page_runs <n>` marker (the page is no longer a JSON
 * body the CLI parses, so the count travels as the marker line). The
 * marker may sit on any line: RUNS_JQ also emits the `# window_total`
 * marker ahead of it on pages whose response carries total_count, so a
 * first-line-only read would misparse every such page as markerless.
 * @param {string} pageTsv - the projected page (markers + run lines)
 * @returns {number} 0 when no marker line is present (a malformed page
 *   reads as partial, so pagination stops rather than loops)
 */
export function pageRunCount(pageTsv) {
  if (typeof pageTsv !== 'string') return 0
  for (const line of pageTsv.split('\n')) {
    if (line.startsWith(PAGE_RUNS_PREFIX)) {
      const n = Number(line.slice(PAGE_RUNS_PREFIX.length))
      return Number.isFinite(n) ? n : 0
    }
  }
  return 0
}

/**
 * Extracts the window total from one page's projected output, when the
 * page carries the `# window_total <n>` marker (the API's
 * server-computed total_count for the same window query). Unlike
 * pageRunCount, the marker is NOT required to be the first line: the
 * projection emits it before the page_runs marker, but the contract
 * only needs the line to be present somewhere in the page (the walk
 * overwrites the captured value per page, so a repeated total on later
 * pages is idempotent and a missing total on later pages - once
 * captured, never unset - does not lose the first page's value).
 *
 * A non-numeric marker reads as absent (returns null) rather than
 * crashing the comparison: a corrupt response or stub drift falls into
 * the unverified-capped branch of the CLI's cap check, never a
 * silent pass and never a thrown error mid-diagnostic.
 * @param {string} pageTsv - the projected page (markers + run lines)
 * @returns {number|null} the window total, or null when the page
 *   carries no numeric window-total marker
 */
export function pageWindowTotal(pageTsv) {
  if (typeof pageTsv !== 'string') return null
  for (const line of pageTsv.split('\n')) {
    if (line.startsWith(WINDOW_TOTAL_PREFIX)) {
      const n = Number(line.slice(WINDOW_TOTAL_PREFIX.length))
      return Number.isFinite(n) ? n : null
    }
  }
  return null
}

/**
 * Strips the pagination marker lines from projected page output,
 * leaving only the run TSV lines (markers are pagination bookkeeping
 * between fetchPage and the window filter, never part of the
 * list-runs contract or the patrol-body pipe). Strips BOTH markers -
 * page_runs and window_total - for the same reason: the window total
 * is cap-check bookkeeping the stdout contract cannot carry.
 *
 * Line-oriented like renderRunTsv: non-empty output keeps its trailing
 * newline, so the list-runs contract (one newline-terminated TSV line
 * per run) holds when every marker is stripped from a page whose only
 * runs are gone.
 * @param {string} pageTsv
 * @returns {string}
 */
export function stripPageMarkers(pageTsv) {
  if (typeof pageTsv !== 'string' || pageTsv === '') return ''
  const kept = pageTsv
    .split('\n')
    .filter(
      (line) =>
        line !== '' &&
        !line.startsWith(PAGE_RUNS_PREFIX) &&
        !line.startsWith(WINDOW_TOTAL_PREFIX),
    )
  return kept.length === 0 ? '' : kept.join('\n') + '\n'
}

/**
 * The `select-tracker` mode (issue #25598, the accepted
 * console-marketplace#1245 class, this repository's instance): the
 * search-then-reduce dedup selection every alerting workflow site
 * pasted inline — the same 8-line `gh issue list … --jq
 * '.[] | select(.title == env.SEARCH_TITLE) | .number'` block at
 * workflow-failure-issue.yml:82, main-broken.yml:176,
 * scheduled-workflow-liveness.yml:104 and
 * startup-failure-patrol.yml:120/:216 (the patrol's own header names
 * the copy: "the same shape workflow-failure-issue.yml's check step
 * uses") — extracted once so the copies cannot drift again. The class
 * already fired in three sibling repositories (homebrew-tap's
 * #577/#912 lineage, console-marketplace #1244: four copies that
 * drifted between the two commits of one PR, which is what prompted
 * the #1245 ruling this port applies).
 */

/**
 * The label every alerting site filters its dedup search on. Kept as a
 * named constant so the default the mode carries cannot drift from the
 * label the workflows themselves set (a caller may still override via
 * the LABEL env var — main-broken.yml filters on its incident label).
 */
export const DEFAULT_TRACKER_LABEL = 'workflow-failure'

/**
 * The `--jq` projection for the dedup-selection query: reduces the
 * exact-title matches to ONE number — the lowest, i.e. the oldest open
 * tracker — because a same-titled pair reaching a comment/close step
 * breaks that step's single-issue assumption (the sibling-repo
 * 2026-12-08 flap lesson, console-marketplace #1192/#1238). A
 * multi-match is an observable state, not a dedup error, so the jq
 * emits a `[number, warning]` pair whose warning names every match;
 * a single match emits `[number]`; no match emits `[]`.
 *
 * `env.SEARCH_TITLE` (not inline interpolation) is the same
 * shell-injection hardening workflow-failure-issue.yml's #13720 fix
 * established for this query in May: the title can interpolate
 * workflow names or other repo-controlled text.
 */
export const SELECT_JQ = `[.[] | select(.title == env.SEARCH_TITLE) | .number]
  | if length > 1 then [
      (sort | .[0]),
      ("::warning::title dedup matched " + (length | tostring)
        + " open issues (" + (sort | map(tostring) | join(", "))
        + "); acting on the oldest only - see "
        + env.DEDUP_RUNBOOK_URL + " on tracker flaps")
    ]
  elif length == 1 then [ .[0] ]
  else []
  end`

/**
 * Parses the SELECT_JQ result into the selected number and the
 * multi-match warning.
 *
 * The gh CLI applies the --jq filter before stdout reaches the mode,
 * so what arrives here is the jq's OUTPUT: a JSON array —
 * `[number]`, `[number, "warning text"]`, or `[]` — printed by gh as
 * compact JSON. Only numbers are accepted as the selected element
 * (SELECT_JQ maps `.number`, which the API always returns as a JSON
 * number); a string element is not a shape SELECT_JQ emits, so it
 * reads as unparseable. This parser is deliberately total: any other
 * shape (a bare number from a differently-shaped stub, an object, a
 * plain error string) reads as an unparseable result so the CLI can
 * fail the mode loudly — a corrupt dedup must never read as
 * no-open-issue, the same contract a failed query carries.
 * @param {string} output - gh's stdout after applying SELECT_JQ
 * @returns {{number: string|null, warning: string|null}}
 */
export function parseSelectResult(output) {
  let parsed
  try {
    parsed = JSON.parse(output)
  } catch {
    return { number: null, warning: null }
  }
  if (!Array.isArray(parsed)) {
    return { number: null, warning: null }
  }
  if (parsed.length === 0) {
    // `[]` is the SELECT_JQ no-match shape: a KNOWN result (no open
    // tracker), not an error - empty stdout, exit 0.
    return { number: '', warning: null }
  }
  if (parsed.length === 1 && typeof parsed[0] === 'number') {
    return { number: String(parsed[0]), warning: null }
  }
  if (
    parsed.length === 2 &&
    typeof parsed[0] === 'number' &&
    typeof parsed[1] === 'string'
  ) {
    return { number: String(parsed[0]), warning: parsed[1] }
  }
  return { number: null, warning: null }
}

/**
 * Builds the `gh issue list` argv for the dedup-selection query (the
 * exact shape the five workflow sites pasted inline, so the port is
 * behavior-preserving): the argv is returned unexecuted because the
 * CLI owns process spawning (and its GH override for tests).
 * @param {string} repository - e.g. "kubestellar/console"
 * @param {string} searchTitle - the exact title to dedup against
 * @param {string} [label] - the label filter; defaults to
 *        DEFAULT_TRACKER_LABEL
 * @returns {string[]} the gh argv, excluding argv[0]
 */
export function buildSelectArgv(repository, searchTitle, label = DEFAULT_TRACKER_LABEL) {
  return [
    'issue', 'list',
    '--repo', repository,
    '--state', 'open',
    '--label', label,
    '--search', `in:title "${searchTitle}"`,
    '--json', 'number,title',
    '--jq', SELECT_JQ,
  ]
}

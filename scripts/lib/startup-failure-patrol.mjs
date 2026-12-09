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
 * 30 pages x 100 runs = 3000: the cap's job is still to bound a
 * pathological walk, but it must sit above the largest real burst
 * window this repository has produced, or the patrol reds on exactly
 * the burst it exists to size. The 2026-12-09 08:27Z patrol run was
 * the first to exceed the old 10-page cap: 1092 in-window runs (Dec 8
 * alone fired 1074; every sibling repo stayed under 130, so console's
 * PR traffic drives the scale). 3000 covers that window with ~2.7x
 * headroom while remaining a finite bound; a window that someday
 * exceeds it still fails loudly per the cap-exhaustion contract below.
 */
export const MAX_PAGES = 30

/**
 * Default lookback window in hours: slightly more than a day so a
 * daily patrol never misses a burst that straddles two patrol runs.
 */
export const DEFAULT_LOOKBACK_HOURS = 26

/**
 * The burst class the patrol scopes to: only `pull_request_target`
 * runs. Ordinary scheduled or push startup failures are the alert
 * workflow's own (live) coverage question, not this patrol's.
 */
export const PATROL_EVENT = 'pull_request_target'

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
export function buildRunsUrl(repository, sinceIso, page = 1) {
  const pagePart = page > 1 ? `&page=${page}` : ''
  return `repos/${repository}/actions/runs?status=startup_failure&created=${sinceIso}..*&per_page=${PER_PAGE}${pagePart}`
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
export function renderPatrolBody({
  repository,
  tsv,
  lookbackHours = DEFAULT_LOOKBACK_HOURS,
  now = new Date().toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC'),
  patrolRunUrl = '',
} = {}) {
  const runs = parseRunTsv(tsv)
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
    for (const run of runs) {
      // Workflow name and branch are escaped: both can carry markdown
      // metacharacters, and branch is attacker-chosen via a PR source
      // branch. run_id and created_at come from the API and are inert.
      lines.push(
        `| [${run.id}](https://github.com/${repository}/actions/runs/${run.id}) | ${mdEscapeField(run.name)} | ${run.created_at} | \`${mdEscapeField(run.head_branch)}\` |`,
      )
    }
    const branches = new Set(runs.map((run) => run.head_branch))
    lines.push('', `**${runs.length} run(s) across ${branches.size} branch(es).**`, '')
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
 * @param {object} options
 * @param {'pass'|'burst'|'query_error'} options.status - from
 *        {@link patrolStatus}
 * @param {string} options.runCount - the list step's count output, or
 *        the literal "unknown" after a failed query
 * @param {number} [options.lookbackHours]
 * @param {string} [options.action] - what the workflow did about the
 *        window ("none", "issue", "comment", "clean_window",
 *        "skipped"); defaults to "unknown"
 * @returns {Record<string, string|number>} the bounded record
 */
export function buildPatrolSummaryRecord({
  status,
  runCount,
  lookbackHours = DEFAULT_LOOKBACK_HOURS,
  action = 'unknown',
} = {}) {
  return {
    level: status === 'query_error' ? 'error' : 'info',
    status,
    run_count: String(runCount),
    lookback_hours: lookbackHours,
    action,
  }
}

/**
 * The (label, record key) pairs the patrol's step-summary table
 * renders, in table order. Lives beside the record builder so the
 * in-process table the CLI appends cannot drift from the record.
 */
export const PATROL_SUMMARY_ROWS = [
  ['status', 'Status'],
  ['run_count', 'Runs in window'],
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
 * is that all-clear. It does NOT close the issue: ending an incident
 * stays a human act, so a maintainer closes the tracker with this
 * comment as the evidence.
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
    `This is the close condition this issue was waiting on: the tracker stays open until the burst clears **and** a patrol window reports a clean pass, and this run's ${lookbackHours}-hour lookback found no in-class run. Both halves now hold.`,
    '',
    `A maintainer can close this issue with this comment as the evidence (the patrol deliberately does not close it itself, so ending an incident stays a human act). If the burst recurs, the patrol files or comments on this issue again within its next ${lookbackHours}-hour window.`,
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

/**
 * startup-failure-patrol-pages.mjs (lib half, split from
 * startup-failure-patrol.mjs in #25769)
 *
 * The patrol's Actions-API page contract: the server-side --jq
 * projection and its pagination/window-total markers, the runs-URL
 * builder, and the marker readers the walk's cap-exhaustion check
 * compares. Pure functions, no process plumbing.
 */

import { PATROL_EVENT, PER_PAGE } from './startup-failure-patrol-constants.mjs'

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
 * The server-side `gh api --jq` projection for one page of the
 * `event-caller-failure-count` mode (issue #26039, the seven
 * event-triggered reusable-caller workflows class - widened by
 * #26123).
 *
 * The same marker-plus-select split RUNS_JQ established for the burst
 * class, one filter over: the watch table's workflow NAMES ride the
 * projection (`.name == "..."` membership), because the projected page
 * no longer carries `name` client-side and the runs endpoint exposes
 * no server-side name filter (`?workflow_id=` would need one call per
 * watched file). The page's RAW run count marker (`# page_runs <n>`,
 * BEFORE the name filter) is what pagination keys on: during a
 * watched-name incident the page is full of OTHER workflows'
 * startup_failure runs too (the June 2026 window interleaved Label
 * Helper with Greetings runs), so a name-filtered count compared
 * against PER_PAGE would read any full mixed page as partial and stop
 * pagination early — the exact early-stop truncation RUNS_JQ's
 * hasMorePages contract forbids for the burst class.
 *
 * Deliberately NO `# window_total` marker (unlike RUNS_JQ): the
 * response's server-computed total_count is the repository-wide
 * startup_failure total for the window, ALL workflow names, watched
 * or not — emitting it as a "window total" would invite reading the
 * wrong number as the mode's count. The mode's count is the sum of
 * the projected id lines; the burst walk's total-anchor/slice-walk
 * machinery is not this mode's contract (its capped walk is fatal,
 * never silently partial — the #25472 class one tier down).
 *
 * Output contract, one value per line:
 *   - the pagination marker `# page_runs <n>` (the page's raw run
 *     count, before the name filter);
 *   - one line per watched-name run: the run id (`(.id | tostring)`).
 *
 * The mode counts the id lines; pageRunCount/stripPageMarkers read
 * the markers exactly as they do for RUNS_JQ pages, so the walk shares
 * the burst family's marker contract (the constants must stay
 * line-oriented and idempotent across pages).
 */
export const EVENT_CALLER_JQ_PREFIX = `(.workflow_runs
  | (. | length | "# page_runs " + tostring),
    (map(select(`

/**
 * The suffix appended to EVENT_CALLER_JQ_PREFIX after the name
 * membership test the watch table renders (kept as its own constant
 * so the drift suite can pin the projection's tail shape while the
 * membership set stays derived from the table).
 */
export const EVENT_CALLER_JQ_SUFFIX = `))
    | .[] | (.id | tostring)))`

/**
 * Renders the full `event-caller-failure-count` projection for a watch
 * table's names: the marker header plus the name-membership select.
 * @param {string[]} names - the watch table's workflow names, as the
 *        Actions API serves them
 * @returns {string} the jq program for `gh api --jq`
 */
export function buildEventCallerJq(names) {
  const membership = names
    .map((name) => `.name == ${JSON.stringify(name)}`)
    .join(' or ')
  return `${EVENT_CALLER_JQ_PREFIX}${membership}${EVENT_CALLER_JQ_SUFFIX}`
}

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

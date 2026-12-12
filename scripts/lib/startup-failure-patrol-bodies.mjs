/**
 * startup-failure-patrol-bodies.mjs (lib half, split from
 * startup-failure-patrol.mjs in #25769)
 *
 * The patrol's run-record and tracker-text helpers: the TSV render and
 * parse round-trip, the newest-first normalization, the markdown
 * field escaping, and the dedup-selection query shapes (SELECT_JQ and
 * its parser/argv builders) every alerting site shares.
 */

import { DEFAULT_TRACKER_LABEL } from './startup-failure-patrol.mjs'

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

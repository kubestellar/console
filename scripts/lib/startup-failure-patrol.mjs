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
 *
 * Post-split seam note (#25769): the body-renderer family spans this
 * entry and startup-failure-patrol-bodies.mjs — renderPatrolBody and
 * its trailerBytes budget helper live here, while the TSV helpers they
 * consume (newestFirstRuns, parseRunTsv, mdEscapeField) live in the
 * bodies module. A future move of either half should move the family
 * together: trailerBytes measures the skeleton renderPatrolBody emits,
 * so the two are one unit.
 */

import {
  RUNBOOK_INCIDENT_URL,
  newestFirstRuns,
  parseRunTsv,
  mdEscapeField,
} from './startup-failure-patrol-bodies.mjs'
import { PER_PAGE } from './startup-failure-patrol-constants.mjs'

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
 * The default page-walk bound for the `stuck-queued-cancel` sweep
 * (the self-heal half of the run-that-never-starts class, issue
 * #25755, the owner-approved direction): how many pages of stuck run
 * ids one sweep may list and cancel, at PER_PAGE ids per page. A
 * count beyond the walk is cancelled by later patrol runs over the
 * same window, so a partial sweep converges instead of growing
 * without bound. Lives beside MAX_PAGES (the burst walk's page
 * bound) rather than the constants leaf: like MAX_PAGES it is a
 * page-walk bound the CLI entry reads at run time, not a value a
 * split module reads at module-evaluation time.
 */
export const DEFAULT_STUCK_CANCEL_MAX_PAGES = 10

/**
 * The closed vocabulary of the record's `stuck_action` leg (issue
 * #25766): what the stuck arm did about the window it measured.
 * `none` is a MEASURED clean window (the stuck step's clean-count
 * branch), `issue`/`comment` name the stuck tracker's two filings,
 * `cancel_clean` is the self-heal sweep's cleared-everything outcome
 * (issue #25755), and `unknown` is the absent binding, never `none`
 * - the same absent-measurement polarity every action/status leg
 * carries. Kept as a constant beside the burst action leg's so the
 * CLI's validation and the tests' vocabulary assertions cannot drift
 * apart.
 */
export const STUCK_ACTION_VOCABULARY = ['none', 'issue', 'comment', 'cancel_clean', 'unknown']

/**
 * The closed vocabulary of the record's `action` leg (the burst
 * arm's): what the burst-arm steps of the patrol workflow did about
 * the window PATROL_STATUS measured. `none` is a MEASURED clean
 * window (the close-on-clean-window step found no open tracker),
 * `issue`/`comment` name the burst tracker's two filings,
 * `clean_window` is the clean window's tracker-resolution comment,
 * and `unknown` is the absent binding, never `none` - the same
 * absent-measurement polarity every action/status leg carries. Kept
 * beside the stuck leg's constant so the CLI's validation and the
 * tests' vocabulary assertions cannot drift apart.
 */
export const PATROL_ACTION_VOCABULARY = ['none', 'issue', 'comment', 'clean_window', 'unknown']

/**
 * The closed vocabulary of the record's `event_caller_action` leg
 * (issue #26039, the workflow half): what the event-caller arm of
 * the patrol workflow did about the window it measured - the
 * `stuck_action` shape (#25766) applied to the third window. The
 * same five words the other arm legs carry, for the same reasons:
 * `none` is a MEASURED clean window (the event-caller step's
 * clean-count branch), `issue`/`comment` name the event-caller
 * tracker's two filings, `cancel_clean` is reserved vocabulary (an
 * arm that cleared the window itself, so the alarm branch never ran
 * - nothing is wired here yet), and `unknown` is the absent
 * binding, never `none` - the same absent-measurement polarity
 * every action/status leg carries. Kept beside the other arm
 * vocabularies so the CLI's validation and the tests' vocabulary
 * assertions cannot drift apart.
 */
export const EVENT_CALLER_ACTION_VOCABULARY = ['none', 'issue', 'comment', 'cancel_clean', 'unknown']

/**
 * The watch table for `event-caller-failure-count` (issue #26039, the
 * script half, widened to the seven-member class by issue #26123):
 * the seven event-triggered workflows that delegate their ENTIRE job
 * body to a `kubestellar/infra` reusable at a pinned SHA and so sit
 * outside every startup-failure detector this repository runs — the
 * alert's watch list (no `workflow_run` arm can observe a
 * `startup_failure` source anyway, console-kb#3980), list-runs
 * (`pull_request_target`-only, by design for the burst class), the
 * liveness table (`schedule:`-bearing files only) and the
 * stuck-queued window (concluded runs are not queued).
 *
 * The class boundary keys on the EVENT, not the whole trigger set
 * (issue #26123, the #1715 rule both sibling merges carry): a
 * workflow is excluded only when `pull_request_target` is its SOLE
 * event trigger, because the burst projection's server-side event
 * filter covers a dual-trigger workflow's `pull_request_target` runs
 * only — its `issues`-event runs are dropped by that same filter
 * exactly like a pure event caller's. `greetings.yml` and
 * `ai-fix.yml` fire on `issues` events and delegate to the same
 * pinned infra SHA the five original members carry, so they carry
 * class-trigger runs no other detector sees (four Greetings
 * `issues`-event `startup_failure` runs sat uncounted in the
 * 2026-06-30..2026-07-03 incident window); `copilot-automation.yml`
 * (`pull_request_target`-plus-`workflow_dispatch` only, no class
 * event) stays out exactly as before. `pr-verifier.yml` is
 * self-contained (no infra delegation) and also stays out.
 *
 * `file` is the `.github/workflows/` filename the drift suite pins
 * presence-and-shape for (a deleted workflow file leaves a stale
 * entry; an eighth event-triggered infra caller lands un-enumerated);
 * `name` is the workflow name as the Actions API serves it, the
 * membership set the mode's --jq projection inlines. Both fields are
 * required per entry: the projection keys on names because a run's
 * payload carries `name` (not its file), and the drift pin keys on
 * files because a name alone cannot prove the file still exists.
 *
 * The class has confirmed multi-day instances in this repository
 * (all ended by manual filing, not by any detector): label-helper
 * 2026-06-10 19:59Z .. 2026-06-11 22:28Z (~700 runs, the
 * workflow-level permissions block #17739, fix #17729), and
 * feedback + label-helper 2026-07-02 19:58Z .. 2026-07-05 01:06Z
 * (88 + 39 runs, the sec-check permissions reshape #20190); the four
 * Greetings `issues`-event runs of 2026-06-30..2026-07-01 rode the
 * same June-30..July-3 window uncounted until the #26123 re-audit.
 * The failure mode is structural — a pin bump, a callee contract
 * change, or another permissions reshape lands each file back in that
 * shape — which is why the table is enumerated here rather than
 * derived from the workflows directory at run time (a derived table
 * would silently drop a deleted-then-restored caller; an enumerated
 * one makes the drift suite's both-directions pin the enforcement).
 */
export const EVENT_CALLER_WATCH_TABLE = [
  { file: 'add-help-wanted.yml', name: 'Add Help Wanted Label' },
  { file: 'ai-fix.yml', name: 'AI Fix with Copilot' },
  { file: 'assignment-helper.yml', name: 'Assignment Helper' },
  { file: 'copilot-dco.yml', name: 'Copilot DCO' },
  { file: 'feedback.yml', name: 'Feedback Wanted' },
  { file: 'greetings.yml', name: 'Greetings' },
  { file: 'label-helper.yml', name: 'Label Helper' },
]

/**
 * The watch table's workflow names as a plain array (the membership
 * set the mode's --jq projection inlines via buildEventCallerJq).
 * Kept beside the table it derives from so the two cannot drift
 * apart.
 */
export const EVENT_CALLER_WATCH_NAMES = EVENT_CALLER_WATCH_TABLE.map((e) => e.name)

/**
 * The default window for `event-caller-failure-count`, in hours.
 *
 * 26h mirrors LOOKBACK_HOURS's slightly-more-than-a-day shape so a
 * daily patrol never misses a straddling window, and is deliberately
 * a SEPARATE constant from LOOKBACK_HOURS and the stuck threshold:
 * the burst class's evidence window, the never-started class's age
 * bound and this class's lookback bound different questions, and
 * coupling them would widen one by widening another. Overridable via
 * EVENT_CALLER_WINDOW_HOURS (validated by the same
 * malformed-value-fails-loudly contract the other windows carry).
 */
export const DEFAULT_EVENT_CALLER_WINDOW_HOURS = 26

/**
 * The page-walk bound for `event-caller-failure-count`: how many
 * pages of PER_PAGE runs the count walk may fetch before the cap
 * exhaustion is fatal. A 26h window holds at most ~1500
 * startup_failure runs on the worst day this repository has recorded
 * (the 2026-12-09 tail day served 1082 in-window runs), so 30 pages
 * x 100 runs covers any real window with the same headroom
 * MAX_PAGES gives the burst walk; beyond it the mode fails loudly
 * (never reports a truncated window as a clean one - the #25472
 * contract). A separate constant from MAX_PAGES so the burst walk's
 * bound and this walk's bound can move independently.
 */
export const EVENT_CALLER_MAX_PAGES = 30

/**
 * The default window for `quota-429-count`, in hours (issue #26374,
 * the script half of the implement-fix Copilot quota-429 patrol).
 *
 * 2h, not the 26h the other windows carry: this class's runs fail
 * within seconds of creation and the quota window refills on its own
 * (the 2026-12-19 burst recovered the same morning), so the evidence
 * is fresh by construction and a 26h window would re-alarm on every
 * patrol slot for a day after one burst - the exact opposite of the
 * one-deduplicated-tracker-per-burst contract. The patrol runs every
 * 30 minutes, so a 2h window sees any burst at least three times,
 * and the dedup leg (the stable tracker title) is what keeps those
 * repeat sightings on one issue. Overridable via QUOTA_WINDOW_HOURS
 * (validated by the same malformed-value-fails-loudly contract the
 * other windows carry).
 */
export const DEFAULT_QUOTA_WINDOW_HOURS = 2

/**
 * The page-walk bound for `quota-429-count`: how many pages of
 * PER_PAGE failed issues-event runs the walk may fetch before the cap
 * exhaustion is fatal. A 2h window holds at most a few hundred
 * failed implement-fix runs on the worst burst day recorded (the
 * 2026-12-23 ten-run burst; the repository's whole issues-event
 * failure history is ~2400 runs over months), so 10 pages x 100 runs
 * covers any real window; beyond it the mode fails loudly (never
 * reports a truncated window as a clean one - the #25472 contract).
 * A separate constant from MAX_PAGES so the burst walk's bound and
 * this walk's bound can move independently.
 */
export const QUOTA_MAX_PAGES = 10

/**
 * The literal agent-output signature the `quota-429-count` mode
 * greps each failed run's agent job log for (docs/runbooks/
 * implement-fix-quota-429.md, "Detecting it"): the runbook's class
 * discriminator. The Copilot driver surfaces this quota rejection
 * on stderr, so the harness's own API-error classifiers all read
 * false through it (isCAPIQuotaExceededError=false, tokenCount=0,
 * source=stderr, category=unclassified) while the AIC guardrail
 * reads under_budget - the three-layer blindness that left the
 * 2026-12-19/20/21/22/23 bursts with no tracker until a human or a
 * chance audit filed one.
 */
export const QUOTA_429_SIGNATURE = '429 quota exceeded'

/**
 * The agent job's name in `.github/workflows/implement-fix.lock.yml`
 * (issue #26374): the job whose log carries the signature. The lock
 * names every gh-aw job after its own job key (`activation`, `agent`,
 * `conclusion`, `detection`, `safe_outputs`), and the `agent` job is
 * where the Copilot driver's attempt output tails land. Kept as a
 * named constant so a future recompile that renames the job fails
 * the mode's jobs query loudly instead of grepping the wrong log.
 */
export const QUOTA_AGENT_JOB_NAME = 'agent'

/**
 * Builds the Actions API runs endpoint one page of the
 * `quota-429-count` mode queries (issue #26374's script half): the
 * implement-fix workflow's OWN runs (the workflow-file endpoint, not
 * the repository-wide one - this class is scoped to one workflow by
 * design), `event=issues` and `status=failure` server-side (the
 * runbook's own manual-check query, bounded the same way), the
 * window bounded server-side in `created=<since>..<until>`,
 * per_page=PER_PAGE.
 *
 * Why BOTH window bounds server-side (the burst walk's
 * fetchWholeWindowPage bound, verbatim): the runbook's manual query
 * is open-ended, and an open-ended page serves the workflow's NEWEST
 * matching runs - with 2447+ failed issues-event runs on record, a
 * by-hand historical query would page through months of runs before
 * reaching its own window. The upper bound is the walk's own NOW
 * floored to the second, so a historical by-hand run (NOW set)
 * counts exactly its window, and a patrol run counts nothing created
 * after its own clock.
 *
 * @param {string} repository - e.g. "kubestellar/console"
 * @param {string} sinceIso - the window's lower bound (now minus
 *        QUOTA_WINDOW_HOURS), an ISO-8601 instant at second
 *        precision (lookbackCutoff's output)
 * @param {number} [page] - 1-based page number
 * @param {string} [untilIso] - the window's upper bound (the walk's
 *        NOW floored to the second); defaults to open-ended `*`,
 *        which only a caller with no clock may use (tests that pin
 *        the lower bound alone)
 * @returns {string} the `gh api` path+query
 */
export function buildQuota429RunsUrl(repository, sinceIso, page = 1, untilIso = null) {
  const pagePart = page > 1 ? `&page=${page}` : ''
  const createdRange = untilIso === null ? `${sinceIso}..*` : `${sinceIso}..${untilIso}`
  return `repos/${repository}/actions/workflows/implement-fix.lock.yml/runs?event=issues&status=failure&created=${createdRange}&per_page=${PER_PAGE}${pagePart}`
}

/**
 * Builds the jobs-list endpoint whose projection finds the agent
 * job's id for one failed run (issue #26374's script half): the
 * `quota-429-count` mode greps the AGENT job's log, not the run's
 * aggregate, because the signature lives in the Copilot driver's
 * attempt output tails that only the agent job captures.
 * @param {string} repository - e.g. "kubestellar/console"
 * @param {string|number} runId - the failed run's id
 * @returns {string} the `gh api` path+query (consumed with the
 *   QUOTA_AGENT_JQ projection)
 */
export function buildQuotaAgentJobsUrl(repository, runId) {
  return `repos/${repository}/actions/runs/${runId}/jobs?per_page=100`
}

/**
 * The server-side `gh api --jq` projection for one failed run's jobs
 * page: the agent job's log-fetch id, or the empty string when the
 * page carries no agent job (a run whose agent job never started -
 * its failure is a different class, not this runbook's).
 */
export const QUOTA_AGENT_JQ = '.jobs[] | select(.name == "agent") | .id | tostring'

/**
 * The quota-429 verdict from a measured matched-run count (the
 * `quota-429-count` mode's classification, issue #26374).
 *
 * `detected` is the detected state - one or more failed runs whose
 * agent job log carries the `429 quota exceeded` signature in the
 * window, the alarm a caller exists to file - not a mode failure, so
 * a well-formed non-zero count is a valid output the mode prints
 * (`run_count=N`, `status=detected`, exit 0); the alarm branch
 * (filing the issue, exiting 1 to red the caller) belongs to the
 * caller, the same polarity `eventCallerStatus` gives a detected
 * window. `clean` is the healthy window. `query_error` is a failure
 * of the mode's own query and must never read as either: an empty or
 * non-numeric count is a broken query result, not a zero - a dead
 * query must never report a false all-clear, and never a false alarm
 * either (both cost an operator trust in the one detector the class
 * has).
 *
 * @param {number|string} runCount - the measured count, or the literal
 *        string "unknown" when the query failed
 * @returns {'clean'|'detected'|'query_error'} the status vocabulary
 */
export function quota429Status(runCount) {
  if (runCount === 'unknown') return 'query_error'
  const n = Number(runCount)
  if (runCount === '' || runCount === undefined || runCount === null) return 'query_error'
  if (!Number.isFinite(n) || n < 0) return 'query_error'
  return n > 0 ? 'detected' : 'clean'
}

/**
 * Builds the Actions API runs endpoint one page of the
 * `event-caller-failure-count` mode queries (issue #26039's script
 * half): repository-wide, `status=startup_failure`, the window
 * bounded server-side in `created=<since>..<until>`, per_page=PER_PAGE,
 * and the watch-table name filter riding the call's --jq projection
 * (buildEventCallerJq) — the same server-side/client-side split
 * RUNS_JQ established for the burst class, one filter over.
 *
 * Why not `?workflow_id=` per watched file: the runs endpoint exposes
 * no server-side name filter, and one call per file would need five
 * queries (plus one per future table entry) where one query plus a
 * projection serves; the projection also keeps the page small
 * server-side-truncated at the fields the mode consumes.
 *
 * Why BOTH window bounds server-side (the burst walk's
 * fetchWholeWindowPage bound, verbatim): an open-ended
 * `created=<since>..*` page serves the repository's NEWEST
 * matching runs, not the window's — with 2500+ startup_failure
 * runs on record, a June-window query would page through December's
 * Hold Issue Guard tail first and never reach the June runs at all
 * (measured live: the open-ended June query served Dec-9 runs on
 * page 1 and zero June runs within the walk). The upper bound is
 * the walk's own NOW floored to the second, so a historical by-hand
 * run (NOW set) counts exactly its window, and a patrol run counts
 * nothing created after its own clock.
 *
 * @param {string} repository - e.g. "kubestellar/console"
 * @param {string} sinceIso - the window's lower bound (now minus
 *        EVENT_CALLER_WINDOW_HOURS), an ISO-8601 instant at second
 *        precision (lookbackCutoff's output)
 * @param {number} [page] - 1-based page number
 * @param {string} [untilIso] - the window's upper bound (the walk's
 *        NOW floored to the second); defaults to open-ended `*`,
 *        which only a caller with no clock may use (tests that pin
 *        the lower bound alone)
 * @returns {string} the `gh api` path+query
 */
export function buildEventCallerFailureUrl(repository, sinceIso, page = 1, untilIso = null) {
  const pagePart = page > 1 ? `&page=${page}` : ''
  const createdRange = untilIso === null ? `${sinceIso}..*` : `${sinceIso}..${untilIso}`
  return `repos/${repository}/actions/runs?status=startup_failure&created=${createdRange}&per_page=${PER_PAGE}${pagePart}`
}

/**
 * The event-caller verdict from a measured watched-runs count (the
 * `event-caller-failure-count` mode's classification, issue #26039).
 *
 * `detected` is the detected state - one or more watched-name runs
 * concluded `startup_failure` in the window, the alarm a caller
 * exists to file - not a mode failure, so a well-formed non-zero
 * count is a valid output the mode prints (`run_count=N`,
 * `status=detected`, exit 0); the alarm branch (filing the issue,
 * exiting 1 to red the caller) belongs to the caller, the same
 * polarity `patrolStatus` gives a burst and `stuckQueuedStatus` gives
 * a stuck window. `clean` is the healthy window. `query_error` is a
 * failure of the mode's own query and must never read as either: an
 * empty or non-numeric count is a broken query result, not a zero —
 * a dead query must never report a false all-clear, and never a
 * false alarm either (both cost an operator trust in the one
 * detector the class has).
 *
 * @param {number|string} runCount - the measured count, or the literal
 *        string "unknown" when the query failed
 * @returns {'clean'|'detected'|'query_error'} the status vocabulary
 */
export function eventCallerStatus(runCount) {
  if (runCount === 'unknown') return 'query_error'
  const n = Number(runCount)
  if (runCount === '' || runCount === undefined || runCount === null) return 'query_error'
  if (!Number.isFinite(n) || n < 0) return 'query_error'
  return n > 0 ? 'detected' : 'clean'
}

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
 * The record carries THREE windows, because one patrol run measures
 * three: the startup_failure burst window (`list-runs`, the `status` /
 * `run_count` legs), the run-that-never-starts window
 * (`stuck-queued-count`, the "Check for stuck queued runs" step, issue
 * #25720's wiring half #25732) and the event-caller window
 * (`event-caller-failure-count`, the "Check for event-caller startup
 * failures" step, issue #26039's workflow half). The stuck legs are
 * additive: a record
 * from a caller that passes no stuck inputs (the pre-#25732 shape, and
 * any sibling port that has not wired them yet) keeps its exact
 * previous field set except `stuck_status`/`stuck_run_count`, which
 * default to the literal `unknown` — never `clean`/`0` — so an absent
 * measurement can never read as a measured clean window, the same
 * polarity rule `run_count`'s `unknown` carries. The stuck arm's own
 * action leg (`stuck_action`) carries the same polarity against
 * `none`: it defaults to `unknown`, never `none`, so a caller that
 * binds no stuck action cannot read as a measured did-nothing - the
 * exact ambiguity #25766 closes, the run that filed the stuck
 * tracker #25755 recording `action: "none"` because only the burst
 * arm's steps ever wrote `PATROL_ACTION`. The event-caller legs
 * (issue #26039) are additive the same way: they default to
 * `unknown`/`unknown`/`unknown`, never `clean`/`0`/`none`, so a
 * caller that binds none of them (a by-hand run, a pre-wiring
 * sibling port) reads as unmeasured on that arm, never measured
 * clean.
 * @param {object} options
 * @param {'pass'|'burst'|'query_error'} options.status - from
 *        {@link patrolStatus}
 * @param {string} options.runCount - the list step's count output, or
 *        the literal "unknown" after a failed query
 * @param {number} [options.lookbackHours]
 * @param {string} [options.action] - what the workflow did about the
 *        window ("none", "issue", "comment", "clean_window",
 *        "skipped"); defaults to "unknown"
 * @param {'clean'|'stuck'|'query_error'} [options.stuckStatus] - from
 *        {@link stuckQueuedStatus}; defaults to "unknown" (no stuck
 *        measurement in this record)
 * @param {string} [options.stuckRunCount] - the stuck window's
 *        `run_count` output, or the literal "unknown"; defaults to
 *        "unknown"
 * @param {string} [options.stuckAction] - what the stuck arm's own
 *        branch did about its window ("none", "issue", "comment",
 *        "cancel_clean" - the self-heal sweep's cleared-everything
 *        exit; reserved vocabulary until #25765's sweep lands);
 *        defaults to "unknown" - the same absent-measurement polarity
 *        the other stuck legs carry, never "none", so a caller that
 *        binds no stuck action cannot read as a measured did-nothing
 * @param {'clean'|'detected'|'query_error'|'unknown'} [options.eventCallerStatus] -
 *        from {@link eventCallerStatus} (the event-caller step's own
 *        window, issue #26039's workflow half); defaults to "unknown"
 *        (no event-caller measurement in this record), never "clean"
 * @param {string} [options.eventCallerRunCount] - the event-caller
 *        window's `run_count` output, or the literal "unknown";
 *        defaults to "unknown"
 * @param {string} [options.eventCallerAction] - what the
 *        event-caller arm's own branch did about its window (the
 *        {@link EVENT_CALLER_ACTION_VOCABULARY} words); defaults to
 *        "unknown" - the same absent-measurement polarity, never
 *        "none"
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
  eventCallerStatus = 'unknown',
  eventCallerRunCount = 'unknown',
  eventCallerAction = 'unknown',
} = {}) {
  return {
    level:
      status === 'query_error' || stuckStatus === 'query_error' || eventCallerStatus === 'query_error'
        ? 'error'
        : 'info',
    status,
    run_count: String(runCount),
    stuck_status: String(stuckStatus),
    stuck_run_count: String(stuckRunCount),
    lookback_hours: lookbackHours,
    action,
    stuck_action: String(stuckAction),
    event_caller_status: String(eventCallerStatus),
    event_caller_run_count: String(eventCallerRunCount),
    event_caller_action: String(eventCallerAction),
  }
}

/**
 * The (label, record key) pairs the patrol's step-summary table
 * renders, in table order. Lives beside the record builder so the
 * in-process table the CLI appends cannot drift from the record.
 * The stuck legs follow the burst legs they shadow, so the table reads
 * burst window first, stuck window second — the same order the
 * workflow's steps measure them in. `stuck_action` follows `action`
 * for the same reason: each arm's action reads beside the arm's own
 * measurements, not as a second burst column. The event-caller legs
 * (issue #26039) follow the stuck legs the same way: burst, stuck,
 * event-caller, in the workflow's own step order, each arm's action
 * beside that arm's own measurements.
 */
export const PATROL_SUMMARY_ROWS = [
  ['status', 'Status'],
  ['run_count', 'Runs in window'],
  ['stuck_status', 'Stuck-queued status'],
  ['stuck_run_count', 'Runs stuck queued'],
  ['lookback_hours', 'Lookback (h)'],
  ['action', 'Action'],
  ['stuck_action', 'Stuck arm action'],
  ['event_caller_status', 'Event-caller status'],
  ['event_caller_run_count', 'Event-caller startup failures'],
  ['event_caller_action', 'Event-caller arm action'],
]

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

export { PATROL_EVENT, PER_PAGE, DEFAULT_TRACKER_LABEL } from './startup-failure-patrol-constants.mjs'
export {
  DEFAULT_STUCK_THRESHOLD_HOURS,
  buildPoliciesUrl,
  buildPolicyUrl,
  parsePolicyList,
  policyAllowsEvent,
  resolvePolicyCutoffMs,
  DEFAULT_POLICY_CUTOFF_ISO,
  POLICY_CUTOFF_ENV,
  windowSlices,
  lookbackCutoff,
  filterRunsToWindow,
  filterRunsAfterCutoff,
} from './startup-failure-patrol-windows.mjs'
export {
  RUNBOOK_INCIDENT_URL,
  newestFirstRuns,
  renderRunTsv,
  parseRunTsv,
  mdEscapeField,
  SELECT_JQ,
  parseSelectResult,
  buildSelectArgv,
} from './startup-failure-patrol-bodies.mjs'
export {
  PAGE_RUNS_PREFIX,
  WINDOW_TOTAL_PREFIX,
  RUNS_JQ,
  MAX_BUFFER_BYTES,
  buildRunsUrl,
  hasMorePages,
  pageRunCount,
  pageWindowTotal,
  stripPageMarkers,
  EVENT_CALLER_JQ_PREFIX,
  EVENT_CALLER_JQ_SUFFIX,
  buildEventCallerJq,
} from './startup-failure-patrol-pages.mjs'

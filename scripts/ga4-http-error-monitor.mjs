#!/usr/bin/env node
/**
 * ga4-http-error-monitor.mjs
 *
 * The tested half of the ksc_http_error monitor (issue #26412). The console
 * emits two distinct production-error surfaces to GA4, and only one of them
 * had any detector: ksc_error (a JavaScript exception) is watched by
 * ga4-error-monitor.yml / ga4-error-regression.yml, while ksc_http_error
 * (an API request that returned an unexpected status, timed out, or failed
 * on the network - emitHttpError in web/src/lib/analytics-errors.ts, wired
 * at every failure arm of the ApiClient in web/src/lib/api/client.ts) was
 * watched by nothing once the external GA4 anomaly scanner went quiet. An
 * HTTP 500/429/timeout burst produces ksc_http_error rows and NO ksc_error
 * rows unless the failure also crashes React, so the surviving monitors
 * cannot see it by construction.
 *
 * This script holds the monitor's query-body builder, aggregation,
 * threshold, per-user density heuristic, dedup matching and issue
 * title/body renderers as PURE functions (no network, no credentials),
 * mirroring scripts/collect-adoption-metrics-ga4.mjs's tested-half shape.
 * The workflow half (.github/workflows/ga4-error-monitor.yml) runs the GA4
 * query itself and delegates everything downstream to this script's
 * aggregate mode, so the inline delta in the workflow stays the query
 * plus one delegation call and the logic is reviewable and runnable
 * without credentials (scripts/__tests__/ga4-http-error-monitor.test.mjs,
 * run in pre-merge-gate.yml's repo-script suites step).
 *
 * Dimension caveat (recorded in docs/runbooks/ga4-http-error-monitor.md):
 * error_page is provably a registered custom dimension (both surviving
 * monitors query customEvent:error_page); http_status is NOT provably
 * registered, so this monitor reads error_page only and carries the HTTP
 * status inside the issue body via the details rows the caller passes,
 * never as a query dimension.
 *
 * Usage:
 *   node scripts/ga4-http-error-monitor.mjs aggregate < input.json
 *
 * Reads one JSON document from stdin:
 *   - response: the GA4 runReport data object for ksc_http_error
 *   - existingTitles: titles of the open plus recently-closed
 *     ga4-http-error issues the workflow lists (dedup base)
 *   - options: threshold, lookbackHours, maxIssues, now (ISO), runUrl,
 *     details (optional per-page top error_detail strings, as a plain
 *     object keyed by error_page — the input travels through
 *     JSON.stringify/JSON.parse, so a Map would arrive as {})
 * and prints one JSON object:
 *   - spikes: entries already aggregated, threshold-filtered,
 *     density-heuristic-checked, dedup-filtered and maxIssues-capped, each
 *     carrying the rendered issue title and body
 *   - created / skippedDuplicates / skippedByCap counts for the run log
 *     (dedup hits and flood-guard cap-skips are counted separately so an
 *     incident postmortem can tell a repeat spike from a suppressed one)
 * Exit 0 on a clean or spike-free window; exit 2 on malformed input, so a
 * broken delegation reds the run instead of reporting a false all-clear.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** The client-side HTTP-failure event this monitor watches. */
export const HTTP_ERROR_EVENT = 'ksc_http_error'
/** Only the hosted console is monitored, the same hostname filter the
 *  ksc_error monitors use: dev/preview traffic must not page anyone. */
export const PRODUCTION_HOSTNAME = 'console.kubestellar.io'
/** Absolute ksc_http_error count in the lookback window that trips a
 *  spike (the issue's spec: 20, against 5/50 for ksc_error - HTTP
 *  failures are expected in smaller volume and throttled per page). */
export const DEFAULT_HTTP_ERROR_THRESHOLD = 20
/** Lookback window in hours, matching the hourly ksc_error monitor. */
export const DEFAULT_LOOKBACK_HOURS = 2
/** Per-run issue cap, reusing the ksc_error monitor's flood guard. */
export const DEFAULT_MAX_ISSUES = 3
/** The property-timezone skew the validHours set tolerates (UTC +/-
 *  14h is the widest GA4 property timezone offset). */
export const MAX_TIMEZONE_SKEW_HOURS = 14
/** > this many ksc_http_error events per user signals a broken polling
 *  loop or retry cascade rather than isolated client failures - the same
 *  heuristic the hourly ksc_error monitor established (it was missed in
 *  May 2026 when 95 errors/user went undetected for 3 weeks). */
export const HIGH_DENSITY_ERRORS_PER_USER = 20
/** A density reading below this many users is sample noise, not a
 *  cascade; the ksc_error monitor uses the same floor. */
export const HIGH_DENSITY_MIN_USERS = 3
/** GA4 row cap, matching the ksc_error queries' limit. */
export const REPORT_ROW_LIMIT = 1000
/** Issue title prefix and label, mirrored from the ksc_error monitor's
 *  [GA4-Error]/ga4-error pair so the two surfaces stay separable in
 *  triage views. */
export const ISSUE_PREFIX = '[GA4-HttpError]'
export const ISSUE_LABEL = 'ga4-http-error'
/** GA4 renders an unset dimension value as this string; the page
 *  aggregates as the root path instead. */
export const NOT_SET = '(not set)'

// ---------------------------------------------------------------------------
// Pure query construction - testable without any network or credentials.
// ---------------------------------------------------------------------------

/** The set of valid dateHour strings (YYYYMMDDHH, UTC) for a lookback
 *  window widened by the widest property-timezone skew, exactly the set
 *  the hourly ksc_error monitor builds before filtering rows
 *  client-side. GA4's finest granularity is dateHour in the property's
 *  own timezone, so a UTC-derived window needs the +/-14h margin. */
export function validHoursSet(lookbackHours, now = new Date()) {
  const hours = new Set()
  const span = lookbackHours + MAX_TIMEZONE_SKEW_HOURS
  for (let h = 0; h < span; h++) {
    const d = new Date(now.getTime() - h * 3600 * 1000)
    const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`
    hours.add(`${ymd}${String(d.getUTCHours()).padStart(2, '0')}`)
  }
  return hours
}

/** The ksc_http_error report body: one row per dateHour x error_page,
 *  eventCount and totalUsers metrics, the production-hostname filter,
 *  newest-first. Mirrors the issue's exact replacement text; the
 *  daily/hourly split is the same dateRanges choice the ksc_error query
 *  makes (3daysAgo covers the 24h daily window, 2daysAgo the hourly one
 *  with the timezone margin). */
export function httpErrorReportBody({ isDailyRun = false } = {}) {
  return {
    dateRanges: [{ startDate: isDailyRun ? '3daysAgo' : '2daysAgo', endDate: 'today' }],
    dimensions: [
      { name: 'dateHour' },
      { name: 'customEvent:error_page' },
    ],
    metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }],
    dimensionFilter: {
      andGroup: {
        expressions: [
          {
            filter: {
              fieldName: 'eventName',
              stringFilter: { value: HTTP_ERROR_EVENT },
            },
          },
          {
            // Exclude localhost / dev traffic - only monitor production.
            filter: {
              fieldName: 'hostname',
              stringFilter: { value: PRODUCTION_HOSTNAME },
            },
          },
        ],
      },
    },
    orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
    limit: REPORT_ROW_LIMIT,
  }
}

// ---------------------------------------------------------------------------
// Aggregation, threshold, density heuristic - the delegation the workflow
// half calls instead of holding a second inline copy of the ksc_error
// aggregation.
// ---------------------------------------------------------------------------

/** Normalize one error_page dimension value into an aggregation key
 * component: unset renders as the root path, matching the ksc_error
 * monitor's page handling. */
export function normalizePage(page) {
  if (!page || page === NOT_SET) return '/'
  return page
}

/** Aggregate a GA4 runReport response into one entry per error_page,
 * dropping rows outside the lookback window (the validHours filter).
 * Returns a Map keyed by error_page with page, count and users fields,
 * where count is summed across hours and users is the max per-row
 * totalUsers (GA4 totalUsers is not additive across rows of one page). */
export function aggregateHttpErrors(response, validHours) {
  const aggregated = new Map()
  const rows = response?.rows ?? []
  for (const row of rows) {
    const dateHour = row.dimensionValues?.[0]?.value ?? ''
    if (!validHours.has(dateHour)) continue // outside lookback window
    const page = normalizePage(row.dimensionValues?.[1]?.value)
    const count = Number(row.metricValues?.[0]?.value ?? 0)
    const users = Number(row.metricValues?.[1]?.value ?? 0)
    const entry = aggregated.get(page) ?? { page, count: 0, users: 0 }
    entry.count += Number.isFinite(count) ? count : 0
    entry.users = Math.max(entry.users, Number.isFinite(users) ? users : 0)
    aggregated.set(page, entry)
  }
  return aggregated
}

/** True when an aggregated entry trips the absolute threshold or the
 * per-user density heuristic. Both arms match the hourly ksc_error
 * monitor: count at or above threshold, or users at or above
 * HIGH_DENSITY_MIN_USERS with count/users at or above
 * HIGH_DENSITY_ERRORS_PER_USER. */
export function isSpike(entry, threshold = DEFAULT_HTTP_ERROR_THRESHOLD) {
  if (!entry || !Number.isFinite(entry.count)) return false
  if (entry.count >= threshold) return true
  const users = Number.isFinite(entry.users) ? entry.users : 0
  if (users >= HIGH_DENSITY_MIN_USERS && users > 0) {
    return entry.count / users >= HIGH_DENSITY_ERRORS_PER_USER
  }
  return false
}

/** Per-user density rendered for logs and issue bodies: whole errors per
 * user, 0 when there are no users (never a division by zero). */
export function densityOf(entry) {
  const users = Number.isFinite(entry?.users) ? entry.users : 0
  if (users <= 0) return 0
  return Math.round(entry.count / users)
}

// ---------------------------------------------------------------------------
// Dedup and issue rendering - the same contract the ksc_error monitor's
// inline normalizeTitle/create block holds, extracted so it is testable.
// ---------------------------------------------------------------------------

/** Strip the prefixes, every number and the trailing density suffix from
 * an issue title, lowercase and trim: two spikes of 21 and 47 errors on
 * the same page are the same tracker, so the second run comments nothing
 * and files nothing. The suffix must be stripped too, not just its
 * number folded: a page filed at high density (`[33/user]`) and the same
 * page re-observed below the density line (no suffix) are the same
 * tracker within the dedup window, and a literal-suffix match would file
 * a second one (the density arm is an OR, so a spike can cross the line
 * in either direction between runs). The ksc_error prefixes are stripped
 * as well so the two monitors never match each other's trackers as
 * duplicates of the other surface. */
export function normalizeTitle(title) {
  return String(title)
    .replace(/\[GA4-(?:Error|Daily|HttpError)\]\s*/g, '')
    .replace(/\s*\[\d+\/user\]\s*$/, '')
    .replace(/\d+/g, 'N')
    .toLowerCase()
    .trim()
}

/** Sanitize a GA4 dimension value rendered into an issue title or body:
 * GA4 dimensions are client-controlled strings, and the issue body is
 * consumed by humans and by auto-triage tooling, so control characters
 * are dropped, whitespace collapsed and length capped - the same guard
 * the ksc_error monitor's inline sanitize applies. Built with RegExp
 * from String.fromCharCode so the source carries no literal control
 * bytes. */
const CONTROL_CHARS_RE = new RegExp(
  '[' + String.fromCharCode(0) + '-' + String.fromCharCode(31) +
  String.fromCharCode(127) + '-' + String.fromCharCode(159) + ']',
  'g',
)

export function sanitize(value, maxLength = 200) {
  if (!value || typeof value !== 'string') return 'unknown'
  return value
    .replace(CONTROL_CHARS_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
}

/** The spike title: prefix, count, page, window and (when the density
 * heuristic tripped) the per-user suffix. The count and hours are
 * numbers, so normalizeTitle folds repeat filings into one tracker. */
export function renderSpikeTitle(entry, options) {
  const opts = options ?? {}
  const lookbackHours = opts.lookbackHours ?? DEFAULT_LOOKBACK_HOURS
  const density = densityOf(entry)
  const densitySuffix = density >= HIGH_DENSITY_ERRORS_PER_USER ? ` [${density}/user]` : ''
  return `${ISSUE_PREFIX} ${entry.count} HTTP errors on ${sanitize(entry.page)} (last ${lookbackHours}h)${densitySuffix}`
}

/** True when a rendered title matches any existing tracker title after
 * normalization. */
export function isDuplicate(title, existingTitles) {
  const normalized = normalizeTitle(title)
  for (const existing of existingTitles ?? []) {
    if (normalizeTitle(existing) === normalized) return true
  }
  return false
}

/** Top error_detail strings per page, rendered as issue-body bullets.
 * details is the optional per-page map the caller builds from a second
 * GA4 query. It arrives from the workflow's delegation input, which
 * travels through JSON.stringify/JSON.parse (execFileSync stdin), so it
 * must be a plain object keyed by error_page — a Map would serialize to
 * `{}` and silently lose every entry (the Map path is still accepted
 * for direct library callers). A missing or empty map renders the
 * not-captured line, the same fallback the ksc_error body uses. */
export function renderDetailLines(details, page) {
  const entries = lookupDetails(details, page)
  const top = entries
    .slice()
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
  if (top.length === 0) {
    return [DETAIL_NOT_CAPTURED_LINE]
  }
  return top.map(detailBullet)
}

/** Look up one page's detail rows in either details shape: the plain
 * object the CLI input carries (details[page]) or the Map a direct
 * library caller may pass (details.get(page)). Returns an array either
 * way; an absent page or non-array value renders as empty. */
function lookupDetails(details, page) {
  if (!details) return []
  if (typeof details.get === 'function') return details.get(page) || []
  if (Object.prototype.hasOwnProperty.call(details, page)) {
    const value = details[page]
    return Array.isArray(value) ? value : []
  }
  return []
}

/** The fallback bullet rendered when no error_detail rows exist for a
 * page: the body must say the detail is missing rather than render an
 * empty section, the same contract the ksc_error body holds. */
export const DETAIL_NOT_CAPTURED_LINE =
  '- (error_detail not captured - check GA4 dashboard)'

/** One bullet per top error_detail row: the sanitized detail in a code
 * span with its event count. */
export function detailBullet(d) {
  return '- ' + codeTick() + sanitize(d.detail, 200) + codeTick() + ' (x' + d.count + ')'
}

function codeTick() {
  return String.fromCharCode(96)
}

/** The issue body for one spike. Same shape as the ksc_error body
 * (summary line, high-density warning, top messages, what-it-means,
 * how-to-fix, investigation steps) with the HTTP-surface triage guide:
 * the failure is an API request the client recorded, not a React
 * crash. */
export function renderSpikeBody(entry, options) {
  const opts = options ?? {}
  const lookbackHours = opts.lookbackHours ?? DEFAULT_LOOKBACK_HOURS
  const threshold = opts.threshold ?? DEFAULT_HTTP_ERROR_THRESHOLD
  const runUrl = opts.runUrl ?? ""
  const details = opts.details
  const timestamp = opts.timestamp ?? ""
  const density = densityOf(entry)
  const sanitizedPage = sanitize(entry.page)
  const lines = [
    '## GA4 HTTP Error Spike: ' + sanitizedPage,
    "",
    '**Detected:** ' + timestamp + ' | **Count:** ' + entry.count + ' HTTP errors | **Users:** ' + entry.users +
      ' | **Density:** ' + density + ' errors/user | **Threshold:** ' + threshold + ' | **Window:** ' + lookbackHours + 'h',
    '**Page:** ' + bq() + sanitizedPage + bq() + ' | **Event:** ' + bq() + HTTP_ERROR_EVENT + bq(),
  ]
  if (density >= HIGH_DENSITY_ERRORS_PER_USER) {
    lines.push("")
    lines.push('> Warning: **high error density** (' + density + ' errors/user) - this typically indicates a broken polling loop or retry cascade, not isolated errors.')
  }
  lines.push("")
  if (runUrl) lines.push('**Run:** [View workflow run](' + runUrl + ')')
  lines.push("")
  lines.push('### Top Error Messages')
  lines.push(...renderDetailLines(details, entry.page))
  lines.push("")
  lines.push('### What This Event Means')
  lines.push('ksc_http_error fires from emitHttpError when an API request returned an unexpected HTTP status, timed out, or failed on the network (web/src/lib/api/client.ts). It is NOT a JavaScript exception: the page kept rendering while one or more backend endpoints were failing.')
  lines.push("")
  lines.push('### How to Fix')
  lines.push('- Check the failing endpoint server-side: console_http_requests_total on /metrics for a self-hosted deployment, or the Netlify function logs for the hosted console')
  lines.push('- Correlate with error_detail above (the response body snippet or network error the client recorded) or, when it shows the not-captured line, with the GA4 dashboard')
  lines.push('- A single page with many users at low density points at one endpoint; high density per user points at a client retry/polling loop')
  lines.push("")
  lines.push('### Investigation Steps')
  lines.push('1. Check the GA4 dashboard for this event by error_page')
  lines.push('2. Search the codebase for the API calls made on ' + bq() + sanitizedPage + bq())
  lines.push('3. Review recent PRs that touched the affected page or the backend route it calls')
  if (runUrl) {
    lines.push("")
    lines.push('---')
    lines.push('*This issue was automatically created by the [GA4 Error Monitor workflow](' + runUrl + ').*')
  }
  return lines.join(String.fromCharCode(10))
}

function bq() {
  return String.fromCharCode(96)
}

// ---------------------------------------------------------------------------
// The pipeline the workflow half delegates to: aggregate, threshold,
// density-check, dedup, cap, render. Pure, offline, deterministic.
// ---------------------------------------------------------------------------

/** Run the full monitor decision over one GA4 response. Returns
 * { spikes, created, skippedDuplicates, skippedByCap } where spikes is
 * sorted by count descending, dedup-filtered and maxIssues-capped, each
 * entry carrying the rendered title and body the workflow files
 * verbatim. skippedDuplicates counts dedup hits (an existing tracker
 * already covers the page); skippedByCap counts candidates suppressed by
 * the maxIssues flood guard — kept separate so the run log never
 * conflates a repeat spike with a suppressed one during an incident.
 * `details` is the optional per-page top error_detail map (plain object
 * or Map). `existingTitles` are the open plus recently-closed tracker
 * titles.
 */
export function evaluateHttpErrors(response, options) {
  const opts = options ?? {}
  const threshold = opts.threshold ?? DEFAULT_HTTP_ERROR_THRESHOLD
  const lookbackHours = opts.lookbackHours ?? DEFAULT_LOOKBACK_HOURS
  const maxIssues = opts.maxIssues ?? DEFAULT_MAX_ISSUES
  const now = opts.now ? new Date(opts.now) : new Date()
  const validHours = validHoursSet(lookbackHours, now)
  const aggregated = aggregateHttpErrors(response, validHours)

  const candidates = [...aggregated.values()]
    .filter((entry) => isSpike(entry, threshold))
    .sort((a, b) => b.count - a.count)

  const spikes = []
  let skippedDuplicates = 0
  let skippedByCap = 0
  // Dedup is checked before the cap so every candidate lands in exactly
  // one bucket — duplicate, cap-suppressed or filed — and the run log's
  // two counts never overlap (a candidate suppressed past the cap that
  // also matches an existing tracker counts as a duplicate, because the
  // tracker already covers it and nothing was lost to the flood guard).
  for (const entry of candidates) {
    const title = renderSpikeTitle(entry, opts)
    if (isDuplicate(title, opts.existingTitles)) {
      skippedDuplicates += 1
      continue
    }
    if (spikes.length >= maxIssues) {
      skippedByCap += 1
      continue
    }
    spikes.push({
      key: entry.page,
      page: entry.page,
      count: entry.count,
      users: entry.users,
      density: densityOf(entry),
      isHighDensity: densityOf(entry) >= HIGH_DENSITY_ERRORS_PER_USER,
      title,
      body: renderSpikeBody(entry, opts),
    })
  }
  return { spikes, created: spikes.length, skippedDuplicates, skippedByCap }
}

// ---------------------------------------------------------------------------
// CLI: the delegation entry point the workflow half calls. Reads one JSON
// document from stdin, prints the decision JSON on stdout. Exit 0 on a
// clean or spike-free window, exit 2 on malformed input so a broken
// delegation reds the run instead of reporting a false all-clear.
// ---------------------------------------------------------------------------

export async function main(argv = process.argv.slice(2)) {
  const mode = argv[0]
  if (mode === undefined || mode === "--help" || mode === "-h") {
    process.stdout.write('Usage: node scripts/ga4-http-error-monitor.mjs aggregate < input.json\n')
    process.stdout.write(
      'Reads { response, existingTitles, options } and prints { spikes, created, skippedDuplicates, skippedByCap }.\n')
    return mode === undefined ? 2 : 0
  }
  if (mode !== 'aggregate') {
    process.stderr.write('ga4-http-error-monitor: unknown mode: ' + mode + '\n')
    return 2
  }

  let input
  try {
    input = JSON.parse(readFileSync(0, 'utf8'))
  } catch (err) {
    process.stderr.write('ga4-http-error-monitor: malformed input JSON: ' + err.message + '\n')
    return 2
  }
  if (!input || typeof input !== 'object' || !input.response) {
    process.stderr.write('ga4-http-error-monitor: input must carry a response object\n')
    return 2
  }

  const result = evaluateHttpErrors(input.response, {
    ...input.options,
    existingTitles: input.existingTitles ?? [],
  })
  process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  return 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      process.stderr.write('ga4-http-error-monitor failed: ' + err.message + '\n')
      process.exit(1)
    },
  )
}

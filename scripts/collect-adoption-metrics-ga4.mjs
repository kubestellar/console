#!/usr/bin/env node
/**
 * collect-adoption-metrics-ga4.mjs
 *
 * Populates the GA4-collectable subset of docs/ADOPTION-METRICS.md
 * (issue #25288): the CNCF incubation gate froze at 70 `_TBD_` fields after
 * the public-API collector (#25276) landed its 15. The largest remaining
 * group is the one this script owns: every field the doc's own tables
 * define a GA4 query basis for (event names and parameters, the UX funnel
 * stages, page views, sessions, geography and traffic sources). The three
 * Dashboard Engagement rows whose emitters landed alongside this
 * collection ("Dashboard loads" and "Average cards per dashboard" from
 * ksc_dashboard_loaded, "AI chat sessions initiated" from
 * ksc_chat_session_started) are collected from those events and no other,
 * as are the Adopter Nudge Engagement rows (self-hosted-only by design, so
 * queried without the hostname filter — see the block in
 * collectGa4Snapshot). The repo
 * already holds credentials for exactly these queries — ga4-error-monitor.yml
 * reads the same property hourly — but nothing had ever run them, which is
 * why the fields were still `_TBD_`.
 *
 * Design rules (inherited from collect-adoption-metrics.mjs, #25217):
 *   1. Only GA4-defined fields are touched. Every other `_TBD_` stays
 *      `_TBD_` — the owner-only split (Slack, mailing list, GHCR pulls,
 *      Helm OCI, self-hosted telemetry) must remain auditable.
 *   2. Only fields this run actually measured are written; a query that
 *      returns nothing leaves the placeholder rather than recording a
 *      fabricated zero — the UX-funnel stages are the one exception
 *      (#26298): every stage event has a reachable emitter, so a query
 *      that succeeds with no rows (GA4 omits rows when a dimension
 *      filter matches nothing) is a measured zero and writes 0, the same
 *      line sumMetric draws for the event-count rows. A query that
 *      ERRORS skips its field group with a warning instead of failing
 *      the run (a doc refresh must not be held hostage by one flaky
 *      report), but --check still fails on any unwritten GA4 field so
 *      the gap is visible.
 *   3. The `**Last updated:**` line gains the GA4 snapshot date.
 *
 * GA4 Data API notes that shaped the queries:
 *   - Hostname filter: only console.kubestellar.io traffic counts. The
 *     emitters also fire on localhost and deploy previews; adoption
 *     evidence must not (the error monitor filters the same way).
 *   - Property timezone: date ranges are expressed in the property's own
 *     timezone, matching the "Last 30 days" wording of the doc's tables.
 *   - Custom event parameters appear as dimensions named
 *     `customEvent:<param>` (the same convention ga4-error-monitor.yml
 *     uses for error_category).
 *   - Funnel stages count DISTINCT users over the window (the doc's
 *     "per user over a rolling window, not per event volume").
 *
 * Usage:
 *   node scripts/collect-adoption-metrics-ga4.mjs [--check] [--dry-run]
 *
 *   --check    verify the doc is current (no writes); exits 1 if GA4
 *              fields are still unwritten or would change.
 *   --dry-run  print the report of what would change; no writes.
 *
 * Environment (all required; the script exits 2 with a clear message when
 * either is missing, so a workflow can skip gracefully):
 *   GA4_SERVICE_ACCOUNT_KEY  Google service-account JSON with
 *                            analytics.readonly on the property
 *   GA4_PROPERTY_ID          GA4 property ID for console.kubestellar.io
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(SCRIPT_DIR, '..')
const DOC_PATH = join(REPO_ROOT, 'docs', 'ADOPTION-METRICS.md')

const PRODUCTION_HOSTNAME = 'console.kubestellar.io'
const PLACEHOLDER = '_TBD_'
/** Rolling window the doc's tables specify for every GA4 row. */
const WINDOW_DAYS = 30
/** Top-N for the "top pages / top missions / top fixers" rows. */
const TOP_N = 5
/** Retry budget for transient GA4 API failures (429/5xx), exponential. */
const MAX_RETRIES = 3
/** HTTP codes worth retrying once; anything else is a real error. */
const TRANSIENT_CODES = [429, 500, 502, 503]
/** Row cap per report; GA4's own default is 10k, these windows are far
 *  below it, and the cap keeps a runaway dimension from stalling the run. */
const REPORT_ROW_LIMIT = 1000

// ---------------------------------------------------------------------------
// Pure query construction — testable without any network or credentials.
// Every function below builds or reshapes GA4 Data API v1beta request or
// response objects; the unit tests exercise exactly these.
// ---------------------------------------------------------------------------

/** ISO date (YYYY-MM-DD) `days` before `now`, in UTC. GA4 accepts these as
 *  property-local dates; the 1-day skew at most timezone boundaries is
 *  within the tolerance a 30-day adoption window carries. */
export function isoDaysAgo(days, now = new Date()) {
  const d = new Date(now.getTime() - days * 24 * 60 * 60 * 1000)
  return d.toISOString().slice(0, 10)
}

/** The production-hostname + window filter shared by every query: only
 *  hosted-console traffic is adoption evidence, and only the doc's rolling
 *  window is in scope. */
export function productionWindowFilter() {
  return {
    andGroup: {
      expressions: [
        {
          filter: {
            fieldName: 'hostname',
            stringFilter: { value: PRODUCTION_HOSTNAME },
          },
        },
      ],
    },
  }
}

/** An eventName equality filter, optionally combined with the production
 *  hostname filter. Built as a helper because every event-based field
 *  (funnel stages, ksc_* totals) needs the same shape. */
export function eventFilter(eventName, { productionOnly = true } = {}) {
  const expressions = [
    { filter: { fieldName: 'eventName', stringFilter: { value: eventName } } },
  ]
  if (productionOnly) {
    expressions.push({
      filter: { fieldName: 'hostname', stringFilter: { value: PRODUCTION_HOSTNAME } },
    })
  }
  return { andGroup: { expressions } }
}

/** A single-metric, single-dimension report body: the shape behind the
 *  page-view, session, funnel-stage and ksc_* event-count fields. */
export function simpleReportBody({ dimension, metric, dimensionFilter, limit = REPORT_ROW_LIMIT }) {
  const body = {
    dateRanges: [{ startDate: isoDaysAgo(WINDOW_DAYS), endDate: 'today' }],
    dimensions: [{ name: dimension }],
    metrics: [{ name: metric }],
    limit,
  }
  if (dimensionFilter) body.dimensionFilter = dimensionFilter
  return body
}

/** A report body counting distinct users for one event name (funnel
 *  stages) or for all events on the hostname (unique visitors).
 *  `options.productionOnly: false` drops the hostname filter for the
 *  funnel stage whose event is structurally impossible on the hosted
 *  console — stage 2 (`ksc_agent_connected`, issue #26315): the hosted
 *  deployment suppresses local agent connections, so the event can only
 *  arrive from self-hosted traffic, and a hostname filter would measure
 *  a permanent fabricated zero. Same deliberate omission the Adopter
 *  Nudge Engagement queries make for their self-hosted-only events. */
export function usersReportBody(eventName, { productionOnly = true } = {}) {
  const body = {
    dateRanges: [{ startDate: isoDaysAgo(WINDOW_DAYS), endDate: 'today' }],
    dimensions: [{ name: 'eventName' }],
    metrics: [{ name: 'totalUsers' }],
    dimensionFilter: eventFilter(eventName, { productionOnly }),
    limit: REPORT_ROW_LIMIT,
  }
  return body
}

/** Sum one metric across every row of a runReport response. GA4 returns
 *  metric values as strings; rows absent when the window had no traffic. */
export function sumMetric(response, metricIndex = 0) {
  const rows = response?.rows ?? []
  let total = 0
  for (const row of rows) {
    const value = Number(row.metricValues?.[metricIndex]?.value ?? 0)
    total += Number.isFinite(value) ? value : 0
  }
  return total
}

/** The first row's first metric, or null when the response has no rows
 *  (average session duration and other single-value metrics). */
export function firstMetric(response, metricIndex = 0) {
  const row = response?.rows?.[0]
  if (!row) return null
  const raw = row.metricValues?.[metricIndex]?.value
  const value = Number(raw)
  return raw !== undefined && Number.isFinite(value) ? value : null
}

/** Map a runReport response's dimension/metric pairs into
 *  [{ key, count }] sorted by count descending, capped at `limit`. Used by
 *  the top-pages, top-missions and top-fixers rows. */
export function rankByCount(response, { limit = TOP_N } = {}) {
  const rows = response?.rows ?? []
  const entries = rows.map((row) => ({
    key: row.dimensionValues?.[0]?.value ?? '(not set)',
    count: Number(row.metricValues?.[0]?.value ?? 0),
  }))
  return entries
    .filter((e) => Number.isFinite(e.count))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
}

/** Markdown-escape a free-text field rendered into a table cell of
 *  docs/ADOPTION-METRICS.md. The ranked-list keys come from GA4 dimension
 *  values — pagePath and customEvent:<param> (mission_type, fixer title) —
 *  which are client-controlled strings the emitters send, and the workflow
 *  commits the rendered doc to main as github-actions[bot]. Same entity
 *  table and ordering as scripts/lib_md_escape.sh (#25337's landed rule,
 *  applied here per #25553): backslash doubled first, `& < > ` [ ]` as HTML
 *  entities (rendering as the literal characters on GitHub), `|` last so a
 *  value can never split the row or plant live link syntax. */
export function mdEscapeField(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/`/g, '&#96;')
    .replace(/\[/g, '&#91;')
    .replace(/]/g, '&#93;')
    .replace(/\|/g, '\\|')
}

/** Render a ranked list as "a (12), b (3)" for a table cell; empty list
 *  renders null so the field keeps its placeholder instead of a fake
 *  empty string. Keys are escaped (#25553): they are GA4 dimension values
 *  a hostile event or registry entry controls, rendered into a committed
 *  doc. */
export function renderRankedList(entries) {
  if (!entries || entries.length === 0) return null
  return entries.map((e) => `${mdEscapeField(e.key)} (${e.count})`).join(', ')
}

/** Event-count-weighted mean of a numeric custom parameter over the rows
 *  of an eventParamBody report (each row is one param value with its event
 *  count). Used for "Average cards per dashboard": the mean of card_count
 *  across ksc_dashboard_loaded events, weighted by how often each value
 *  occurred. Null when no events carry a finite value — an average over
 *  zero events would fabricate a number. */
export function weightedParamAverage(rows) {
  if (!rows || rows.length === 0) return null
  let weighted = 0
  let total = 0
  for (const row of rows) {
    const value = Number(row.key)
    if (!Number.isFinite(value) || value < 0) continue
    const count = Number(row.count)
    if (!Number.isFinite(count) || count <= 0) continue
    weighted += value * count
    total += count
  }
  return total > 0 ? Math.round((weighted / total) * 10) / 10 : null
}

/** Percentage with one decimal, or null for a non-positive denominator —
 *  returning 0% for an empty funnel would fabricate a conversion rate. */
export function pct(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return null
  }
  return Math.round((numerator / denominator) * 1000) / 10
}

/** Session duration in seconds rendered as "1m 42s" / "2h 05m" style,
 *  matching how a human reads the doc. Null stays null. */
export function renderDuration(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return null
  const total = Math.round(seconds)
  const SECS_PER_MIN = 60
  const SECS_PER_HOUR = 3600
  if (total < SECS_PER_MIN) return `${total}s`
  if (total < SECS_PER_HOUR) {
    const m = Math.floor(total / SECS_PER_MIN)
    const s = total % SECS_PER_MIN
    return `${m}m ${String(s).padStart(2, '0')}s`
  }
  const h = Math.floor(total / SECS_PER_HOUR)
  const m = Math.floor((total % SECS_PER_HOUR) / SECS_PER_MIN)
  return `${h}h ${String(m).padStart(2, '0')}m`
}

// ---------------------------------------------------------------------------
// Document writer — same contract as the public-API collector: only a row
// still holding the placeholder is rewritten, so a hand-entered value is
// never clobbered, and only measured fields land.
// ---------------------------------------------------------------------------

/** Replace the value cell of a `| Label | ... |` row matched by its first
 *  cell. Returns { text, changed } — identical to the collector's helper,
 *  restated here so this script stays standalone-runnable in a workflow
 *  that checks out only scripts/ and docs/. */
export function replaceTableRowValue(docText, rowLabel, newValue, { valueColumn = 2 } = {}) {
  const lines = docText.split('\n')
  let changed = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line.startsWith(`| ${rowLabel} `) && !line.startsWith(`| ${rowLabel} |`)) continue
    const cols = line.split('|')
    if (cols.length <= valueColumn) continue
    if (cols[valueColumn].trim() !== PLACEHOLDER) continue
    cols[valueColumn] = ` ${newValue} `
    lines[i] = cols.join('|')
    changed = true
  }
  return { text: lines.join('\n'), changed }
}

/** Append the GA4 arm to the `**Last updated:**` line. */
export function setLastUpdated(docText, isoDate) {
  const line = `**Last updated:** ${isoDate} (automatable subset via \`scripts/collect-adoption-metrics.mjs\`; GA4 fields via \`scripts/collect-adoption-metrics-ga4.mjs\`)`
  const pattern = /^(\*\*Last updated:\*\*) .*$/m
  return docText.replace(pattern, line)
}

/** Apply a GA4 snapshot to the doc. `snapshot` is the object
 *  collectGa4Snapshot() returns (or a synthetic one in tests); every field
 *  is written only when non-null, via the same row-label contract as the
 *  public-API collector. Returns { text, changes } with the row labels. */
export function applyGa4Snapshot(docText, snapshot) {
  const changes = []
  let text = docText

  const write = (label, value, valueColumn, render = (v) => String(v)) => {
    if (value === null || value === undefined) return
    const rendered = render(value)
    if (rendered === null || rendered === undefined) return
    const result = replaceTableRowValue(text, label, rendered, { valueColumn })
    if (result.changed) {
      changes.push(label)
      text = result.text
    }
  }

  // Section 1: Web Analytics (GA4). Value in column 3 (Metric|Period|Value).
  write('Page views', snapshot.webAnalytics?.pageViews, 3, (v) => Number(v).toLocaleString('en-US'))
  write('Unique visitors', snapshot.webAnalytics?.uniqueVisitors, 3, (v) => Number(v).toLocaleString('en-US'))
  write('Average session duration', snapshot.webAnalytics?.avgSessionDurationSec, 3, renderDuration)
  write('Top pages by views', snapshot.webAnalytics?.topPages, 3, renderRankedList)

  // Geography and traffic sources are TWO-column tables
  // (Region|Visitors (%), Source|Sessions (%)) — value in column 2, unlike
  // every other GA4 table, which carries a Period column first.
  for (const [label, value] of Object.entries(snapshot.geography ?? {})) {
    write(label, value, 2, (v) => `${v}%`)
  }
  for (const [label, value] of Object.entries(snapshot.trafficSources ?? {})) {
    write(label, value, 2, (v) => `${v}%`)
  }

  // Section 3, Dashboard Engagement: value in column 3. All four rows are
  // collected now: card interactions from the two interaction events, and
  // the other three from ksc_dashboard_loaded / ksc_chat_session_started
  // (see the note in collectGa4Snapshot for the emitter history).
  write('Card interactions (expand, drill-down)', snapshot.engagement?.cardInteractions, 3, (v) => Number(v).toLocaleString('en-US'))
  write('Dashboard loads', snapshot.engagement?.dashboardLoads, 3, (v) => Number(v).toLocaleString('en-US'))
  write('Average cards per dashboard', snapshot.engagement?.avgCardsPerDashboard, 3, (v) => String(v))
  write('AI chat sessions initiated', snapshot.engagement?.chatSessions, 3, (v) => Number(v).toLocaleString('en-US'))

  // UX Funnel stages: value in column 3 (stage|basis|Value).
  write('1. Landing: users reaching the console', snapshot.funnel?.landing, 3, (v) => Number(v).toLocaleString('en-US'))
  write('2. Agent connect: users with ≥ 1 `ksc_agent_connected`', snapshot.funnel?.agentConnect, 3, (v) => Number(v).toLocaleString('en-US'))
  write('3. First mission started', snapshot.funnel?.missionStarted, 3, (v) => Number(v).toLocaleString('en-US'))
  write('4. First mission completed', snapshot.funnel?.missionCompleted, 3, (v) => Number(v).toLocaleString('en-US'))

  // Mission Completions table: Metric|Period|Value|GA4 event -> column 3.
  write('Total missions started', snapshot.missions?.started, 3, (v) => Number(v).toLocaleString('en-US'))
  write('Total missions completed', snapshot.missions?.completed, 3, (v) => Number(v).toLocaleString('en-US'))
  write('Completion rate (%)', snapshot.missions?.completionRatePct, 3, (v) => `${v}%`)
  write('Most popular missions (top 5)', snapshot.missions?.topMissions, 3, renderRankedList)
  // The diagnosis rows write before the bare 'Mission errors' total:
  // replaceTableRowValue's label match is a row-prefix match
  // (`| Mission errors `), so the plain total's write would also
  // consume the longer row's placeholder first and the ranked write
  // would then find no `_TBD_` left (issue #26722, caught red by this
  // suite's fixture).
  write('Mission errors by error code (top 5)', snapshot.missions?.errorsByCode, 3, renderRankedList)
  write('Mission starts by provider (top 5)', snapshot.missions?.startsByProvider, 3, renderRankedList)
  write('Mission errors', snapshot.missions?.errors, 3, (v) => Number(v).toLocaleString('en-US'))

  // GitOps Guided Missions (issue #26059): same four-column shape.
  write('GitOps missions launched', snapshot.gitops?.launched, 3, (v) => Number(v).toLocaleString('en-US'))
  write('By failure family', snapshot.gitops?.byFailureFamily, 3, renderRankedList)
  write('By controller kind', snapshot.gitops?.byControllerKind, 3, renderRankedList)

  // Knowledge Base Engagement: same four-column shape.
  write('Fixers viewed', snapshot.kb?.viewed, 3, (v) => Number(v).toLocaleString('en-US'))
  write('Fixers imported', snapshot.kb?.imported, 3, (v) => Number(v).toLocaleString('en-US'))
  write('Fixer import errors', snapshot.kb?.importErrors, 3, (v) => Number(v).toLocaleString('en-US'))
  write('Fixer links copied', snapshot.kb?.linksCopied, 3, (v) => Number(v).toLocaleString('en-US'))
  write('Top imported fixers (top 5)', snapshot.kb?.topFixers, 3, renderRankedList)
  write('Fixer searches run', snapshot.kb?.searches, 3, (v) => Number(v).toLocaleString('en-US'))

  // Marketplace Engagement: same four-column shape. 'Marketplace items
  // viewed' and 'Marketplace reviews submitted' are intentionally not
  // written; see the note in collectGa4Snapshot: neither event has a
  // reachable emitter (the item-viewed emitter was never wired; the
  // review emitters live only in the never-rendered marketplace v2
  // panels), so a written value (including 0) would be a fabricated
  // measurement.
  write('Marketplace installs', snapshot.marketplace?.installs, 3, (v) => Number(v).toLocaleString('en-US'))
  write('Marketplace install failures', snapshot.marketplace?.installFailures, 3, (v) => Number(v).toLocaleString('en-US'))

  // Adopter Nudge Engagement: same four-column shape (Metric|Period|Value|
  // GA4 event), value in column 3. The conversion-rate row is derived
  // (pct() returns null when shown is null/zero, so the row keeps its
  // placeholder rather than reading as a measured 0%).
  write('Adopter nudge shown', snapshot.adopterNudge?.shown, 3, (v) => Number(v).toLocaleString('en-US'))
  write('Adopter nudge actioned (add org)', snapshot.adopterNudge?.actionedAddOrg, 3, (v) => Number(v).toLocaleString('en-US'))
  write('Nudge conversion rate (%)', snapshot.adopterNudge?.conversionRatePct, 3, (v) => `${v}%`)

  text = setLastUpdated(text, snapshot.snapshotDate)
  return { text, changes }
}

// ---------------------------------------------------------------------------
// GA4 collection — every network-touching function lives here, injected as
// a `runReport` callable by tests so the pure layers stay testable offline.
// ---------------------------------------------------------------------------

/** Wrap a runReport call with exponential backoff for transient failures.
 *  The sleep is injectable so tests can collapse it to zero. */
async function retryWithBackoff(fn, logger, sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms))) {
  let lastError
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await fn()
    } catch (err) {
      lastError = err
      const statusCode = err.code ?? err.status
      if (!TRANSIENT_CODES.includes(statusCode) || attempt === MAX_RETRIES) throw err
      const delayMs = 2 ** attempt * 1000
      logger?.warn?.(`GA4 transient error (${statusCode}); retry ${attempt}/${MAX_RETRIES} in ${delayMs}ms`)
      await sleepMs(delayMs)
    }
  }
  throw lastError
}

/** Run one report and sum a metric across its rows; skips (returns null)
 *  on error so one failing group never blocks the other fields. */
async function collectSum(runReport, body, logger, label, sleepMs) {
  try {
    const response = await retryWithBackoff(() => runReport(body), logger, sleepMs)
    return sumMetric(response)
  } catch (err) {
    logger?.warn?.(`GA4 query failed for "${label}": ${err.message} — field keeps its placeholder`)
    return null
  }
}

/** Run one report and read its first metric (single-value fields). */
async function collectFirst(runReport, body, logger, label, sleepMs) {
  try {
    const response = await retryWithBackoff(() => runReport(body), logger, sleepMs)
    return firstMetric(response)
  } catch (err) {
    logger?.warn?.(`GA4 query failed for "${label}": ${err.message} — field keeps its placeholder`)
    return null
  }
}

/** Run one report and read its first metric, mapping an empty response
 *  (query succeeded, no rows) to 0 (#26298). For the UX-funnel stages —
 *  events with reachable emitters — GA4 omitting rows means the dimension
 *  filter matched no traffic, which is a measured zero, the same
 *  distinction sumMetric already draws for the event-count rows ("Total
 *  missions completed: 0" landed that way). A FAILED query still returns
 *  null via the catch path (the `_TBD_` plus warning path), so this never
 *  turns an error into a fabricated zero. Not for
 *  uniqueVisitors/avgSessionDuration: those rows read an empty response
 *  as "not measured" and keep their placeholders, which is why
 *  collectFirst's null-on-no-rows contract stays untouched for them. */
async function collectFirstOrZero(runReport, body, logger, label, sleepMs) {
  try {
    const response = await retryWithBackoff(() => runReport(body), logger, sleepMs)
    const rows = response?.rows ?? []
    if (rows.length === 0) return 0
    return firstMetric(response)
  } catch (err) {
    logger?.warn?.(`GA4 query failed for "${label}": ${err.message} — field keeps its placeholder`)
    return null
  }
}

/** Run one report and rank its rows by the first metric. */
async function collectRanked(runReport, body, logger, label, sleepMs) {
  try {
    const response = await retryWithBackoff(() => runReport(body), logger, sleepMs)
    return rankByCount(response)
  } catch (err) {
    logger?.warn?.(`GA4 query failed for "${label}": ${err.message} — field keeps its placeholder`)
    return null
  }
}

/** Run one parameter report and average its numeric param value weighted
 *  by event count (see weightedParamAverage). */
async function collectParamAverage(runReport, body, logger, label, sleepMs) {
  try {
    const response = await retryWithBackoff(() => runReport(body), logger, sleepMs)
    return weightedParamAverage(rankByCount(response, { limit: REPORT_ROW_LIMIT }))
  } catch (err) {
    logger?.warn?.(`GA4 query failed for "${label}": ${err.message} — field keeps its placeholder`)
    return null
  }
}

/**
 * Collect the full GA4 snapshot. `runReport(body)` must return the GA4
 * Data API v1beta runReport response object (the real one comes from
 * googleapis; tests pass a stub). Returns the snapshot consumed by
 * applyGa4Snapshot; every null field means "not measured this run" and
 * keeps its `_TBD_`.
 */
export async function collectGa4Snapshot(runReport, logger = console, sleepMs) {
  const snapshot = { snapshotDate: new Date().toISOString().slice(0, 10) }

  // -- Section 1: web analytics -------------------------------------------
  // Page views on the production hostname only.
  snapshot.webAnalytics = {
    pageViews: await collectSum(
      runReport,
      simpleReportBody({ dimension: 'pagePath', metric: 'screenPageViews', dimensionFilter: productionWindowFilter() }),
      logger,
      'Page views',
      sleepMs,
    ),
    uniqueVisitors: await collectFirst(
      runReport,
      { ...simpleReportBody({ dimension: 'hostname', metric: 'totalUsers', dimensionFilter: productionWindowFilter() }) },
      logger,
      'Unique visitors',
      sleepMs,
    ),
    avgSessionDurationSec: await collectFirst(
      runReport,
      simpleReportBody({ dimension: 'hostname', metric: 'averageSessionDuration', dimensionFilter: productionWindowFilter() }),
      logger,
      'Average session duration',
      sleepMs,
    ),
    topPages: await collectRanked(
      runReport,
      simpleReportBody({ dimension: 'pagePath', metric: 'screenPageViews', dimensionFilter: productionWindowFilter() }),
      logger,
      'Top pages',
      sleepMs,
    ),
  }

  // Geography: totalUsers share per region. GA4 has no literal
  // "Asia-Pacific" region; countries roll up into the four doc rows via
  // the ISO-3166 country dimension.
  const countryResp = await (async () => {
    try {
      return await retryWithBackoff(
        () =>
          runReport(
            simpleReportBody({ dimension: 'country', metric: 'totalUsers', dimensionFilter: productionWindowFilter() }),
          ),
        logger,
        sleepMs,
      )
    } catch (err) {
      logger?.warn?.(`GA4 query failed for "Geographic distribution": ${err.message}`)
      return null
    }
  })()
  snapshot.geography = countryResp ? rollupGeography(rankByCount(countryResp, { limit: 500 })) : null

  // Traffic sources: session share per channel group.
  const sourceResp = await (async () => {
    try {
      return await retryWithBackoff(
        () =>
          runReport(
            simpleReportBody({ dimension: 'sessionDefaultChannelGroup', metric: 'sessions', dimensionFilter: productionWindowFilter() }),
          ),
        logger,
        sleepMs,
      )
    } catch (err) {
      logger?.warn?.(`GA4 query failed for "Traffic sources": ${err.message}`)
      return null
    }
  })()
  snapshot.trafficSources = sourceResp ? rollupTrafficSources(rankByCount(sourceResp, { limit: 100 })) : null

  // -- Section 3: engagement, funnel, events --------------------------------
  // Dashboard loads / Average cards per dashboard come from
  // ksc_dashboard_loaded (one event per dashboard render, carrying
  // card_count); AI chat sessions from ksc_chat_session_started (one event
  // per conversation, fired on its first user message). Both emitters
  // landed in the same change as this collection; before them these rows
  // had no measurable basis (ksc_dashboard_viewed counts route-leave
  // flushes, ksc_widget_loaded belongs to the standalone /widget
  // MiniDashboard, and the chat UIs emitted nothing).
  snapshot.engagement = {
    cardInteractions: await collectSum(
      runReport,
      simpleReportBody({
        dimension: 'eventName',
        metric: 'eventCount',
        dimensionFilter: {
          andGroup: {
            expressions: [
              { filter: { fieldName: 'hostname', stringFilter: { value: PRODUCTION_HOSTNAME } } },
              {
                filter: {
                  fieldName: 'eventName',
                  inListFilter: { values: ['ksc_card_expanded', 'ksc_drill_down_opened'] },
                },
              },
            ],
          },
        },
      }),
      logger,
      'Card interactions',
      sleepMs,
    ),
    dashboardLoads: await collectSum(
      runReport,
      eventCountBody('ksc_dashboard_loaded'),
      logger,
      'Dashboard loads',
      sleepMs,
    ),
    avgCardsPerDashboard: await collectParamAverage(
      runReport,
      eventParamBody('ksc_dashboard_loaded', 'card_count'),
      logger,
      'Average cards per dashboard',
      sleepMs,
    ),
    chatSessions: await collectSum(
      runReport,
      eventCountBody('ksc_chat_session_started'),
      logger,
      'AI chat sessions',
      sleepMs,
    ),
  }

  // UX funnel: distinct users per stage event. Every stage event has a
  // reachable emitter (useLocalAgent.manager.ts for ksc_agent_connected,
  // useMissions.state.ts for ksc_mission_started/completed, the consent-
  // gated page_view for stage 1), so an empty response is a measured zero,
  // not an unmeasured field (#26298) — collectFirstOrZero, not collectFirst.
  // Stage 2 alone drops the hostname filter (issue #26315): the hosted
  // console suppresses local agent connections entirely, so the event can
  // only arrive from self-hosted traffic and stages 1/3/4's hosted filter
  // would hide it behind a permanent zero. Stages 1/3/4 keep the filter —
  // it is what keeps deploy-preview and localhost traffic out of adoption
  // evidence. The doc's population caveat names the split per stage.
  const landingUsers = await collectFirstOrZero(runReport, usersReportBody('page_view'), logger, 'Funnel stage 1 (landing)', sleepMs)
  const agentConnectUsers = await collectFirstOrZero(runReport, usersReportBody('ksc_agent_connected', { productionOnly: false }), logger, 'Funnel stage 2 (agent connect)', sleepMs)
  const missionStartedUsers = await collectFirstOrZero(runReport, usersReportBody('ksc_mission_started'), logger, 'Funnel stage 3 (mission started)', sleepMs)
  const missionCompletedUsers = await collectFirstOrZero(runReport, usersReportBody('ksc_mission_completed'), logger, 'Funnel stage 4 (mission completed)', sleepMs)
  snapshot.funnel = {
    landing: landingUsers,
    agentConnect: agentConnectUsers,
    missionStarted: missionStartedUsers,
    missionCompleted: missionCompletedUsers,
  }

  // Mission completions.
  const missionsStarted = await collectSum(runReport, eventCountBody('ksc_mission_started'), logger, 'Missions started', sleepMs)
  const missionsCompleted = await collectSum(runReport, eventCountBody('ksc_mission_completed'), logger, 'Missions completed', sleepMs)
  snapshot.missions = {
    started: missionsStarted,
    completed: missionsCompleted,
    completionRatePct: pct(missionsCompleted, missionsStarted),
    topMissions: await collectRanked(
      runReport,
      eventParamBody('ksc_mission_started', 'mission_type'),
      logger,
      'Top missions',
      sleepMs,
    ),
    errors: await collectSum(runReport, eventCountBody('ksc_mission_error'), logger, 'Mission errors', sleepMs),
    // The diagnosis arms (issue #26722): the drop-off behind "0 of 4
    // completed" is undiagnosed while the error total carries no code
    // breakdown, and whether the hosted starts ran against a provider
    // that can complete there is unrecorded. Both are the
    // byFailureFamily/byControllerKind shape (ranked customEvent
    // parameter). If GA4 rejects the dimension as unregistered (the
    // card_count/title class in the doc's registration caveat), the
    // row keeps its `_TBD_` placeholder and the run logs the warning;
    // the run does not fail.
    errorsByCode: await collectRanked(
      runReport,
      eventParamBody('ksc_mission_error', 'error_code'),
      logger,
      'Mission errors by error code',
      sleepMs,
    ),
    startsByProvider: await collectRanked(
      runReport,
      eventParamBody('ksc_mission_started', 'agent_provider'),
      logger,
      'Mission starts by provider',
      sleepMs,
    ),
  }

  // GitOps guided missions (issue #26059, Phase 4 adoption reporting).
  // ksc_gitops_mission_launched is emitted by the Flux Status and ArgoCD
  // cards' guided-mission launchers (web/src/lib/analytics-events/missions.ts,
  // emitGitOpsMissionLaunched) with controller_kind and failure_family.
  snapshot.gitops = {
    launched: await collectSum(runReport, eventCountBody('ksc_gitops_mission_launched'), logger, 'GitOps missions launched', sleepMs),
    byFailureFamily: await collectRanked(
      runReport,
      eventParamBody('ksc_gitops_mission_launched', 'failure_family'),
      logger,
      'GitOps missions by failure family',
      sleepMs,
    ),
    byControllerKind: await collectRanked(
      runReport,
      eventParamBody('ksc_gitops_mission_launched', 'controller_kind'),
      logger,
      'GitOps missions by controller kind',
      sleepMs,
    ),
  }

  // Knowledge base engagement.
  snapshot.kb = {
    viewed: await collectSum(runReport, eventCountBody('ksc_fixer_viewed'), logger, 'Fixers viewed', sleepMs),
    imported: await collectSum(runReport, eventCountBody('ksc_fixer_imported'), logger, 'Fixers imported', sleepMs),
    importErrors: await collectSum(runReport, eventCountBody('ksc_fixer_import_error'), logger, 'Fixer import errors', sleepMs),
    linksCopied: await collectSum(runReport, eventCountBody('ksc_fixer_link_copied'), logger, 'Fixer links copied', sleepMs),
    topFixers: await collectRanked(
      runReport,
      eventParamBody('ksc_fixer_imported', 'title'),
      logger,
      'Top imported fixers',
      sleepMs,
    ),
    searches: await collectSum(runReport, eventCountBody('ksc_fixer_search'), logger, 'Fixer searches', sleepMs),
  }

  // Marketplace engagement. `ksc_marketplace_item_viewed` and
  // `ksc_marketplace_review_submitted` are deliberately NOT queried:
  // neither event can occur in the property. The item-viewed emitter
  // (emitMarketplaceItemViewed) has never been wired to a component (the
  // marketplace grid has no item-detail view), and the review-submitted
  // emitter's only call sites (emitMarketplaceReviewSubmitted in
  // CommunityReview.tsx, plus the review-helpful and hook emitters beside
  // it) live in components no route renders — the marketplace v2 panels
  // shipped in #19988 and were never mounted, so every query on the event
  // returns empty. sumMetric() reads an empty response as 0, and a
  // collector-written 0 on that row would read as "nobody submits
  // reviews" when the truth is "nothing emits the event" — the exact
  // fabricated-zero shape the item-viewed row was annotated to avoid. The
  // emitter-reachability drift test in the collector's suite
  // (ga4-emitter-reachability.mjs walk from the app entry) holds this
  // contract: the query comes back only with a reachable emitter to
  // feed it.
  snapshot.marketplace = {
    installs: await collectSum(runReport, eventCountBody('ksc_marketplace_install'), logger, 'Marketplace installs', sleepMs),
    installFailures: await collectSum(runReport, eventCountBody('ksc_marketplace_install_failed'), logger, 'Marketplace install failures', sleepMs),
  }

  // Adopter Nudge Engagement. Unlike every other group, these queries
  // DROP the production-hostname filter: the nudge is suppressed on
  // console.kubestellar.io and every Netlify host (isNetlifyDeployment
  // gates its render), so its events can only ever carry self-hosted
  // hostnames — the doc's own section note says the property sees them
  // "only from self-hosted traffic". Filtering by hostname here would
  // measure a permanent, well-formatted zero and write it as a measured
  // "nobody saw the nudge", when the truth is "the nudge never fires on
  // that host". The emitter has been live since the nudge landed (web/src
  // /components/dashboard/AdopterNudge.tsx: emitAdopterNudgeShown on
  // render, emitAdopterNudgeActioned('add_org') on the CTA), so unlike
  // the marketplace item-viewed event there is a real event to count.
  const nudgeShown = await collectSum(
    runReport,
    eventCountBody('ksc_adopter_nudge_shown', { productionOnly: false }),
    logger,
    'Adopter nudge shown',
    sleepMs,
  )
  const nudgeActionedAddOrg = await collectSum(
    runReport,
    adopterNudgeActionBody(),
    logger,
    'Adopter nudge actioned (add_org)',
    sleepMs,
  )
  snapshot.adopterNudge = {
    shown: nudgeShown,
    actionedAddOrg: nudgeActionedAddOrg,
    conversionRatePct: pct(nudgeActionedAddOrg, nudgeShown),
  }

  return snapshot
}

/** eventCount report body for one event name on the production host.
 *  `options.productionOnly: false` drops the hostname filter for events
 *  that are self-hosted-only by design (the adopter nudge) — see the
 *  Adopter Nudge Engagement block in collectGa4Snapshot. */
export function eventCountBody(eventName, { productionOnly = true } = {}) {
  return {
    dateRanges: [{ startDate: isoDaysAgo(WINDOW_DAYS), endDate: 'today' }],
    dimensions: [{ name: 'eventName' }],
    metrics: [{ name: 'eventCount' }],
    dimensionFilter: eventFilter(eventName, { productionOnly }),
    limit: REPORT_ROW_LIMIT,
  }
}

/** eventCount report body for the adopter-nudge CTA action: the
 *  ksc_adopter_nudge_actioned event restricted to `action == 'add_org'`.
 *  The doc row's query basis names the parameter value, so the query must
 *  select it server-side rather than counting every actioned event: the
 *  emitter's handleAddOrg is the only action today, but a future action
 *  (e.g. a dismiss with a different action value) must land in its own
 *  row, not inflate this one. No hostname filter, for the same
 *  self-hosted-only reason as the shown row. */
export function adopterNudgeActionBody() {
  return {
    dateRanges: [{ startDate: isoDaysAgo(WINDOW_DAYS), endDate: 'today' }],
    dimensions: [{ name: 'eventName' }],
    metrics: [{ name: 'eventCount' }],
    dimensionFilter: {
      andGroup: {
        expressions: [
          { filter: { fieldName: 'eventName', stringFilter: { value: 'ksc_adopter_nudge_actioned' } } },
          { filter: { fieldName: 'customEvent:action', stringFilter: { value: 'add_org' } } },
        ],
      },
    },
    limit: REPORT_ROW_LIMIT,
  }
}

/** Ranked-parameter report body: one event's rows broken out by a custom
 *  event parameter (mission_type, title), for the top-N rows. */
export function eventParamBody(eventName, paramName) {
  return {
    dateRanges: [{ startDate: isoDaysAgo(WINDOW_DAYS), endDate: 'today' }],
    dimensions: [{ name: `customEvent:${paramName}` }],
    metrics: [{ name: 'eventCount' }],
    dimensionFilter: eventFilter(eventName),
    limit: REPORT_ROW_LIMIT,
  }
}

/** Roll GA4 country-level user counts into the doc's four regions and
 *  express each as a share of total (percent, one decimal). */
export function rollupGeography(rankedCountries) {
  if (!rankedCountries || rankedCountries.length === 0) return null
  // ISO-3166 alpha-2 codes grouped into the doc's four rows. The lists are
  // the UN geoscheme membership GA4's country dimension reports.
  const REGIONS = [
    ['North America', ['US', 'CA', 'MX', 'BM', 'GL']],
    ['Europe', [
      'GB', 'DE', 'FR', 'NL', 'ES', 'IT', 'PL', 'SE', 'NO', 'DK', 'FI', 'IE',
      'AT', 'CH', 'BE', 'PT', 'CZ', 'RO', 'HU', 'GR', 'IL', 'TR', 'UA', 'RU',
      'BG', 'HR', 'SK', 'SI', 'RS', 'LT', 'LV', 'EE', 'IS', 'LU', 'MT', 'CY',
    ]],
    ['Asia-Pacific', [
      'IN', 'CN', 'JP', 'KR', 'AU', 'NZ', 'SG', 'HK', 'TW', 'TH', 'VN', 'MY',
      'ID', 'PH', 'PK', 'BD', 'LK', 'NP', 'KH', 'MN', 'KZ', 'UZ',
    ]],
  ]
  const totals = { 'North America': 0, Europe: 0, 'Asia-Pacific': 0, Other: 0 }
  let grand = 0
  for (const { key, count } of rankedCountries) {
    const region = REGIONS.find(([, codes]) => codes.includes(key))
    const bucket = region ? region[0] : 'Other'
    totals[bucket] += count
    grand += count
  }
  if (grand <= 0) return null
  return {
    'North America': pct(totals['North America'], grand),
    Europe: pct(totals.Europe, grand),
    'Asia-Pacific': pct(totals['Asia-Pacific'], grand),
    Other: pct(totals.Other, grand),
  }
}

/** Roll GA4 default-channel-group session counts into the doc's four
 *  traffic-source rows. */
export function rollupTrafficSources(rankedChannels) {
  if (!rankedChannels || rankedChannels.length === 0) return null
  const GROUPS = [
    ['Direct', ['Direct']],
    ['Organic search', ['Organic Search']],
    ['Referral (GitHub, CNCF)', ['Referral', 'Organic Social', 'Email']],
    ['Social', ['Paid Social', 'Paid Search', 'Affiliates', 'Audio', 'Video', 'SMS', 'Mobile Push Notifications', 'Cross-network', '(other)']],
  ]
  const totals = { Direct: 0, 'Organic search': 0, 'Referral (GitHub, CNCF)': 0, Social: 0 }
  let grand = 0
  for (const { key, count } of rankedChannels) {
    const group = GROUPS.find(([, channels]) => channels.includes(key))
    const bucket = group ? group[0] : 'Social'
    totals[bucket] += count
    grand += count
  }
  if (grand <= 0) return null
  return {
    Direct: pct(totals.Direct, grand),
    'Organic search': pct(totals['Organic search'], grand),
    'Referral (GitHub, CNCF)': pct(totals['Referral (GitHub, CNCF)'], grand),
    Social: pct(totals.Social, grand),
  }
}

// ---------------------------------------------------------------------------
// CLI orchestration
// ---------------------------------------------------------------------------

function showHelpAndExit() {
  process.stdout.write(
    [
      'Usage: node scripts/collect-adoption-metrics-ga4.mjs [--check] [--dry-run]',
      '',
      'Collects the GA4-defined adoption-metrics fields (web analytics,',
      'engagement, UX funnel, mission/fixer/marketplace ksc_* events) and',
      'writes them into docs/ADOPTION-METRICS.md in place. --check verifies',
      'without writing; --dry-run prints the pending changes.',
      '',
      'Environment: GA4_SERVICE_ACCOUNT_KEY and GA4_PROPERTY_ID (both required).',
      '',
    ].join('\n'),
  )
  process.exit(0)
}

/**
 * Load the googleapis client from the shared GA4 dependency install.
 *
 * `.github/ga4-scripts/` is where every GA4 workflow installs googleapis
 * (this script's adoption-metrics-ga4.yml, plus ga4-error-monitor.yml and
 * ga4-mobile-monitor.yml). The sibling monitors run inside
 * actions/github-script, whose CommonJS `require` honours NODE_PATH — so
 * `NODE_PATH: .github/ga4-scripts/node_modules` was enough for them. This
 * script is ESM (`await import`), and the ESM resolver ignores NODE_PATH
 * entirely, which is why the first scheduled run failed with
 * "Cannot find package 'googleapis'" (#25837). Resolving through a
 * `createRequire` anchored at the ga4-scripts package.json finds the
 * install directly (no NODE_PATH needed); the plain fallback keeps the
 * NODE_PATH environment working for anyone running the script by hand
 * with only that set.
 */
function loadGoogleapis() {
  const ga4DepsDir = join(REPO_ROOT, '.github', 'ga4-scripts')
  if (existsSync(join(ga4DepsDir, 'package.json'))) {
    try {
      return createRequire(join(ga4DepsDir, 'package.json'))('googleapis')
    } catch {
      // Install missing or incomplete — fall through to the NODE_PATH path.
    }
  }
  return createRequire(import.meta.url)('googleapis')
}

/** Build the googleapis runReport callable from the service-account key. */
async function buildRunReport() {
  const keyJson = process.env.GA4_SERVICE_ACCOUNT_KEY
  const propertyId = process.env.GA4_PROPERTY_ID
  if (!keyJson || !propertyId) {
    return null
  }
  const { google } = loadGoogleapis()
  const credentials = JSON.parse(keyJson)
  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/analytics.readonly'],
  })
  const analyticsData = google.analyticsdata({ version: 'v1beta', auth })
  return (requestBody) =>
    analyticsData.properties.runReport({
      property: `properties/${propertyId}`,
      requestBody,
    }).then((res) => res.data)
}

export async function main(argv = process.argv.slice(2)) {
  const check = argv.includes('--check')
  const dryRun = argv.includes('--dry-run')
  if (argv.includes('--help') || argv.includes('-h')) showHelpAndExit()

  const runReport = await buildRunReport()
  if (!runReport) {
    process.stderr.write(
      'GA4_SERVICE_ACCOUNT_KEY and GA4_PROPERTY_ID must both be set to collect the GA4 fields\n',
    )
    return 2
  }

  const snapshot = await collectGa4Snapshot(runReport)
  const docText = readFileSync(DOC_PATH, 'utf8')
  const { text: newText, changes } = applyGa4Snapshot(docText, snapshot)

  if (check) {
    if (changes.length > 0) {
      process.stderr.write(
        `docs/ADOPTION-METRICS.md GA4 fields are stale: ${changes.length} field(s) unwritten (${changes.join(', ')})\n`,
      )
      return 1
    }
    process.stdout.write('docs/ADOPTION-METRICS.md GA4 fields are current\n')
    return 0
  }

  if (!dryRun) {
    writeFileSync(DOC_PATH, newText)
  }
  process.stdout.write(
    `GA4 snapshot ${snapshot.snapshotDate}: ${changes.length} field(s) ${dryRun ? 'would be ' : ''}updated\n` +
      changes.map((c) => `  - ${c}`).join('\n') +
      (changes.length > 0 ? '\n' : ''),
  )
  return 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      process.stderr.write(`collect-adoption-metrics-ga4 failed: ${err.message}\n`)
      process.exit(1)
    },
  )
}

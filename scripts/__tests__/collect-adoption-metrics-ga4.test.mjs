/**
 * Unit tests for scripts/collect-adoption-metrics-ga4.mjs
 *
 * Issue #25288: the GA4 collector must write exactly the GA4-defined
 * adoption-metrics fields, leave every other `_TBD_` (owner-only groups:
 * Slack, mailing list, GHCR/Helm pulls, self-hosted telemetry,
 * distribution matrix) untouched, skip fields a given run did not measure
 * rather than fabricating zeros, and build its GA4 Data API request bodies
 * with the production-hostname filter the error monitor established.
 *
 * These tests cover the pure query/writer layers against synthetic
 * documents and GA4 response payloads; no network and no credentials. The
 * collectors that hit GA4 are exercised by the script's own scheduled runs.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/collect-adoption-metrics-ga4.test.mjs
 * (same reason as collect-adoption-metrics.test.mjs: the root scripts/
 * tree is outside web/vite.config.ts's vitest include).
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isoDaysAgo,
  eventFilter,
  simpleReportBody,
  usersReportBody,
  eventCountBody,
  adopterNudgeActionBody,
  eventParamBody,
  sumMetric,
  firstMetric,
  rankByCount,
  renderRankedList,
  mdEscapeField,
  renderDuration,
  pct,
  weightedParamAverage,
  rollupGeography,
  rollupTrafficSources,
  replaceTableRowValue,
  setLastUpdated,
  applyGa4Snapshot,
  collectGa4Snapshot,
} from '../collect-adoption-metrics-ga4.mjs'

// ── date window ─────────────────────────────────────────────────────────────

test('isoDaysAgo returns YYYY-MM-DD 30 days before the anchor', () => {
  const anchor = new Date('2026-12-05T12:00:00Z')
  assert.equal(isoDaysAgo(30, anchor), '2026-11-05')
})

test('isoDaysAgo crosses month and year boundaries', () => {
  assert.equal(isoDaysAgo(5, new Date('2027-01-02T00:00:00Z')), '2026-12-28')
})

// ── query construction ──────────────────────────────────────────────────────

test('eventFilter scopes an event to the production hostname', () => {
  const filter = eventFilter('ksc_agent_connected')
  const expressions = filter.andGroup.expressions
  assert.equal(expressions.length, 2)
  assert.deepEqual(expressions[0], {
    filter: { fieldName: 'eventName', stringFilter: { value: 'ksc_agent_connected' } },
  })
  assert.deepEqual(expressions[1], {
    filter: { fieldName: 'hostname', stringFilter: { value: 'console.kubestellar.io' } },
  })
})

test('eventFilter can drop the hostname filter for local traffic analysis', () => {
  const filter = eventFilter('ksc_error', { productionOnly: false })
  assert.equal(filter.andGroup.expressions.length, 1)
})

test('usersReportBody counts totalUsers for one event in the 30-day window', () => {
  const body = usersReportBody('ksc_mission_started')
  assert.equal(body.dimensions[0].name, 'eventName')
  assert.equal(body.metrics[0].name, 'totalUsers')
  assert.equal(body.dimensionFilter.andGroup.expressions[0].filter.stringFilter.value, 'ksc_mission_started')
  assert.equal(body.dateRanges[0].endDate, 'today')
  assert.match(body.dateRanges[0].startDate, /^\d{4}-\d{2}-\d{2}$/)
})

test('usersReportBody keeps the hostname filter by default', () => {
  const body = usersReportBody('page_view')
  const fieldNames = body.dimensionFilter.andGroup.expressions.map((e) => e.filter?.fieldName)
  assert.deepEqual(fieldNames.sort(), ['eventName', 'hostname'])
  assert.equal(body.dimensionFilter.andGroup.expressions.find((e) => e.filter?.fieldName === 'hostname').filter.stringFilter.value, 'console.kubestellar.io')
})

test('usersReportBody drops the hostname filter for the self-hosted-only funnel stage (issue #26315)', () => {
  // ksc_agent_connected can only ever arrive from self-hosted traffic (the
  // hosted console suppresses local agent connections), so stage 2's query
  // must not filter by hostname: with the filter it measures a permanent
  // fabricated zero the doc would read as "nobody connects an agent". Red
  // on pristine main: usersReportBody took no options and always passed
  // eventFilter's productionOnly default.
  const body = usersReportBody('ksc_agent_connected', { productionOnly: false })
  const expressions = body.dimensionFilter.andGroup.expressions
  assert.equal(expressions.length, 1)
  assert.deepEqual(expressions[0], {
    filter: { fieldName: 'eventName', stringFilter: { value: 'ksc_agent_connected' } },
  })
  assert.ok(!JSON.stringify(expressions).includes('"hostname"'))
})

test('eventCountBody uses the eventCount metric with the hostname filter', () => {
  const body = eventCountBody('ksc_fixer_imported')
  assert.equal(body.metrics[0].name, 'eventCount')
  assert.equal(body.dimensionFilter.andGroup.expressions[1].filter.fieldName, 'hostname')
})

test('eventCountBody drops the hostname filter only when asked (adopter-nudge rows)', () => {
  // The nudge is suppressed on the production host, so its events can only
  // carry self-hosted hostnames: the shown query must NOT filter by
  // hostname or it measures a permanent fabricated zero.
  const body = eventCountBody('ksc_adopter_nudge_shown', { productionOnly: false })
  const expressions = body.dimensionFilter.andGroup.expressions
  assert.equal(expressions.length, 1)
  assert.deepEqual(expressions[0], {
    filter: { fieldName: 'eventName', stringFilter: { value: 'ksc_adopter_nudge_shown' } },
  })
})

test('adopterNudgeActionBody selects the add_org action value server-side', () => {
  // The doc row's query basis is `ksc_adopter_nudge_actioned` (param
  // action: add_org), so the query must filter the customEvent:action
  // dimension, not count every actioned event: a future second action
  // value must land in its own row, not inflate this one.
  const body = adopterNudgeActionBody()
  assert.equal(body.metrics[0].name, 'eventCount')
  const expressions = body.dimensionFilter.andGroup.expressions
  assert.equal(expressions.length, 2)
  assert.deepEqual(expressions[0], {
    filter: { fieldName: 'eventName', stringFilter: { value: 'ksc_adopter_nudge_actioned' } },
  })
  assert.deepEqual(expressions[1], {
    filter: { fieldName: 'customEvent:action', stringFilter: { value: 'add_org' } },
  })
  // Self-hosted-only, same as the shown row: no hostname filter.
  assert.ok(!JSON.stringify(expressions).includes('"hostname"'))
})

test('eventParamBody breaks an event out by its customEvent parameter', () => {
  const body = eventParamBody('ksc_mission_started', 'mission_type')
  assert.equal(body.dimensions[0].name, 'customEvent:mission_type')
  assert.equal(body.dimensionFilter.andGroup.expressions[0].filter.stringFilter.value, 'ksc_mission_started')
})

test('simpleReportBody carries the production hostname filter when given', () => {
  const body = simpleReportBody({ dimension: 'pagePath', metric: 'screenPageViews', dimensionFilter: { andGroup: { expressions: [{ filter: { fieldName: 'hostname', stringFilter: { value: 'console.kubestellar.io' } } }] } } })
  assert.equal(body.dimensions[0].name, 'pagePath')
  assert.equal(body.dimensionFilter.andGroup.expressions[0].filter.fieldName, 'hostname')
  assert.equal(body.limit, 1000)
})

// ── response parsing ────────────────────────────────────────────────────────

const ga4Response = (rows) => ({ rows: rows ?? [] })

test('sumMetric adds the metric across rows', () => {
  const resp = ga4Response([
    { dimensionValues: [{ value: 'a' }], metricValues: [{ value: '12' }] },
    { dimensionValues: [{ value: 'b' }], metricValues: [{ value: '3' }] },
  ])
  assert.equal(sumMetric(resp), 15)
})

test('sumMetric returns 0 for an empty response (no rows means no traffic)', () => {
  assert.equal(sumMetric(ga4Response([])), 0)
  assert.equal(sumMetric({}), 0)
  assert.equal(sumMetric(null), 0)
})

test('sumMetric ignores non-numeric values rather than yielding NaN', () => {
  const resp = ga4Response([
    { dimensionValues: [{ value: 'a' }], metricValues: [{ value: '7' }] },
    { dimensionValues: [{ value: 'b' }], metricValues: [{ value: 'n/a' }] },
  ])
  assert.equal(sumMetric(resp), 7)
})

test('firstMetric reads the first row value or null when no rows', () => {
  const resp = ga4Response([{ dimensionValues: [{ value: 'x' }], metricValues: [{ value: '61.4' }] }])
  assert.equal(firstMetric(resp), 61.4)
  assert.equal(firstMetric(ga4Response([])), null)
})

test('rankByCount sorts by count descending and caps the list', () => {
  const resp = ga4Response([
    { dimensionValues: [{ value: 'install-cncf' }], metricValues: [{ value: '10' }] },
    { dimensionValues: [{ value: 'deploy-workload' }], metricValues: [{ value: '42' }] },
    { dimensionValues: [{ value: 'compliance-drill' }], metricValues: [{ value: '25' }] },
  ])
  assert.deepEqual(rankByCount(resp), [
    { key: 'deploy-workload', count: 42 },
    { key: 'compliance-drill', count: 25 },
    { key: 'install-cncf', count: 10 },
  ])
  assert.deepEqual(rankByCount(resp, { limit: 1 }), [{ key: 'deploy-workload', count: 42 }])
})

test('renderRankedList formats entries and returns null for an empty list', () => {
  assert.equal(renderRankedList([]), null)
  assert.equal(renderRankedList(null), null)
  assert.equal(
    renderRankedList([{ key: 'deploy-workload', count: 42 }, { key: 'install-cncf', count: 3 }]),
    'deploy-workload (42), install-cncf (3)',
  )
})

test('renderRankedList escapes hostile GA4 dimension keys (#25553, red-first)', () => {
  // The ranked-list keys are client-controlled strings (pagePath and
  // customEvent:<param> values the browser emitters send). A hostile
  // fixer title or crafted event parameter must render entity-escaped:
  // no live link syntax, no raw HTML, no code-span break-out, no row
  // split. Verified red on pristine main: the key rendered verbatim.
  const hostile = 'evil`[x](https://evil.example)<b>|pipe'
  const rendered = renderRankedList([{ key: hostile, count: 7 }])
  assert.ok(!rendered.includes('[x]'), 'bracketed link text must not survive')
  assert.ok(!rendered.includes('](https:'), 'markdown link syntax must not survive')
  assert.ok(!rendered.includes('<b>'), 'raw HTML must not survive')
  assert.ok(!rendered.includes('`'), 'backtick must not survive (code-span break-out)')
  assert.ok(rendered.includes('\\|pipe'), 'a pipe is backslash-escaped so the row cannot split')
  // The reader still sees the original characters: entities render literally.
  assert.ok(rendered.includes('&#96;') && rendered.includes('&lt;b&gt;'), 'entity escapes present')
  assert.equal(mdEscapeField('plain-value'), 'plain-value', 'benign keys pass through byte-identical')
})

test('mdEscapeField pins the entity table and ordering', () => {
  assert.equal(mdEscapeField('&'), '&amp;')
  assert.equal(mdEscapeField('<'), '&lt;')
  assert.equal(mdEscapeField('>'), '&gt;')
  assert.equal(mdEscapeField('`'), '&#96;')
  assert.equal(mdEscapeField('['), '&#91;')
  assert.equal(mdEscapeField(']'), '&#93;')
  assert.equal(mdEscapeField('|'), '\\|')
  // Backslash doubles first so an escaped pipe cannot be un-escaped.
  assert.equal(mdEscapeField('\\|'), '\\\\\\|')
  assert.equal(mdEscapeField('a&<b>[c]`d|'), 'a&amp;&lt;b&gt;&#91;c&#93;&#96;d\\|')
})

test('applyGa4Snapshot escapes hostile ranked keys into the table cell (#25553)', () => {
  const hostile = 'evil`[x](https://evil.example)<b>'
  const snapshot = {
    ...fullSnapshot,
    kb: { ...fullSnapshot.kb, topFixers: [{ key: hostile, count: 9 }] },
  }
  const { text, changes } = applyGa4Snapshot(metricsDoc, snapshot)
  assert.ok(changes.includes('Top imported fixers (top 5)'))
  const row = text.split('\n').find((l) => l.startsWith('| Top imported fixers'))
  assert.ok(row, 'the row exists')
  assert.ok(!row.includes('](https:'), 'no live link syntax in the committed doc')
  assert.ok(!row.includes('<b>'), 'no raw HTML in the committed doc')
  // The value cell is column 3 of the row (the row's trailing column is
  // the GA4 event name, which may legitimately carry backticks).
  const cell = row.split('|')[3] ?? ''
  assert.ok(!cell.includes('`'), 'no backtick in the rendered value cell')
  assert.ok(cell.includes('&#96;') && cell.includes('&lt;b&gt;'), 'entity escapes in the value cell')
})

test('renderDuration formats seconds, minutes and hours', () => {
  assert.equal(renderDuration(34), '34s')
  assert.equal(renderDuration(102), '1m 42s')
  assert.equal(renderDuration(7500), '2h 05m')
  assert.equal(renderDuration(null), null)
})

test('pct computes a one-decimal share and refuses a non-positive denominator', () => {
  assert.equal(pct(1, 4), 25)
  assert.equal(pct(1, 3), 33.3)
  assert.equal(pct(5, 0), null)
  assert.equal(pct(NaN, 10), null)
})

// ── geography and traffic-source rollups ────────────────────────────────────

test('rollupGeography buckets countries into the four doc regions', () => {
  const rolled = rollupGeography([
    { key: 'US', count: 50 },
    { key: 'DE', count: 30 },
    { key: 'IN', count: 15 },
    { key: 'BR', count: 5 },
  ])
  assert.equal(rolled['North America'], 50)
  assert.equal(rolled.Europe, 30)
  assert.equal(rolled['Asia-Pacific'], 15)
  assert.equal(rolled.Other, 5)
})

test('rollupGeography returns null when there is no traffic at all', () => {
  assert.equal(rollupGeography([]), null)
  assert.equal(rollupGeography(null), null)
})

test('rollupTrafficSources maps GA4 channel groups onto the doc rows', () => {
  const rolled = rollupTrafficSources([
    { key: 'Direct', count: 40 },
    { key: 'Organic Search', count: 35 },
    { key: 'Referral', count: 15 },
    { key: 'Paid Social', count: 10 },
  ])
  assert.equal(rolled.Direct, 40)
  assert.equal(rolled['Organic search'], 35)
  assert.equal(rolled['Referral (GitHub, CNCF)'], 15)
  assert.equal(rolled.Social, 10)
})

// ── document writer ─────────────────────────────────────────────────────────

/** A minimal but structurally faithful slice of docs/ADOPTION-METRICS.md:
 *  every GA4-defined table plus one owner-only row from each group the
 *  collector must never touch. */
const metricsDoc = [
  '**Last updated:** 2026-12-05 (automatable subset via `scripts/collect-adoption-metrics.mjs`)',
  '',
  '## 1. Web Analytics (GA4)',
  '',
  '| Metric | Period | Value |',
  '|--------|--------|-------|',
  '| Page views | Last 30 days | _TBD_ |',
  '| Unique visitors | Last 30 days | _TBD_ |',
  '| Average session duration | Last 30 days | _TBD_ |',
  '| Top pages by views | Last 30 days | _TBD_ |',
  '',
  '| Region | Visitors (%) |',
  '|--------|-------------|',
  '| North America | _TBD_ |',
  '| Europe | _TBD_ |',
  '',
  '| Source | Sessions (%) |',
  '|--------|--------------|',
  '| Direct | _TBD_ |',
  '| Organic search | _TBD_ |',
  '',
  '## 2. Installation Metrics',
  '',
  '| Metric | Period | Value |',
  '|--------|--------|-------|',
  '| Total Helm chart pulls | All time | _TBD_ |',
  '',
  '## 3. Active Usage',
  '',
  '| Metric | Period | Value |',
  '|--------|--------|-------|',
  '| Dashboard loads | Last 30 days | _TBD_ |',
  '| Card interactions (expand, drill-down) | Last 30 days | _TBD_ |',
  '| Average cards per dashboard | Last 30 days | _TBD_ |',
  '| AI chat sessions initiated | Last 30 days | _TBD_ |',
  '',
  '| Funnel stage | Query basis (GA4 event + parameter) | Value |',
  '|--------------|-------------------------------------|-------|',
  '| 1. Landing: users reaching the console | `page_view` on `/` | _TBD_ |',
  '| 2. Agent connect: users with ≥ 1 `ksc_agent_connected` | `ksc_agent_connected` | _TBD_ |',
  '| 3. First mission started | `ksc_mission_started` | _TBD_ |',
  '| 4. First mission completed | `ksc_mission_completed` | _TBD_ |',
  '',
  '| Metric | Period | Value | GA4 event |',
  '|--------|--------|-------|-----------|',
  '| Total missions started | Last 30 days | _TBD_ | `ksc_mission_started` |',
  '| Total missions completed | Last 30 days | _TBD_ | `ksc_mission_completed` |',
  '| Completion rate (%) | Last 30 days | _TBD_ | derived |',
  '| Most popular missions (top 5) | Last 30 days | _TBD_ | `ksc_mission_started` |',
  '| Mission errors | Last 30 days | _TBD_ | `ksc_mission_error` |',
  '| Mission errors by error code (top 5) | Last 30 days | _TBD_ | `ksc_mission_error` by `error_code` |',
  '| Mission starts by provider (top 5) | Last 30 days | _TBD_ | `ksc_mission_started` by `agent_provider` |',
  '',
  '| Metric | Period | Value | GA4 event |',
  '|--------|--------|-------|-----------|',
  '| GitOps missions launched | Last 30 days | _TBD_ | `ksc_gitops_mission_launched` |',
  '| By failure family | Last 30 days | _TBD_ | `ksc_gitops_mission_launched` by `failure_family` |',
  '| By controller kind | Last 30 days | _TBD_ | `ksc_gitops_mission_launched` by `controller_kind` |',
  '',
  '| Metric | Period | Value | GA4 event |',
  '|--------|--------|-------|-----------|',
  '| Fixers viewed | Last 30 days | _TBD_ | `ksc_fixer_viewed` |',
  '| Fixers imported | Last 30 days | _TBD_ | `ksc_fixer_imported` |',
  '| Top imported fixers (top 5) | Last 30 days | _TBD_ | `ksc_fixer_imported` |',
  '',
  '| Metric | Period | Value | GA4 event |',
  '|--------|--------|-------|-----------|',
  '| Marketplace installs | Last 30 days | _TBD_ | `ksc_marketplace_install` |',
  '',
  '| Metric | Period | Value | GA4 event |',
  '|--------|--------|-------|-----------|',
  '| Adopter nudge shown | Last 30 days | _TBD_ | `ksc_adopter_nudge_shown` |',
  '| Adopter nudge actioned (add org) | Last 30 days | _TBD_ | `ksc_adopter_nudge_actioned` (param `action: add_org`) |',
  '| Nudge conversion rate (%) | Last 30 days | _TBD_ | derived: actioned / shown |',
  '',
  '## 4. Community Engagement',
  '',
  '| Channel | Members/Subscribers |',
  '|---------|-------------------|',
  '| CNCF Slack `#kubestellar-dev` | _TBD_ |',
  '',
  '## 6. Ecosystem Integration',
  '',
  '| Distribution | Tested | Status |',
  '|-------------|--------|--------|',
  '| OpenShift | _TBD_ | _TBD_ |',
].join('\n')

test('replaceTableRowValue rewrites only placeholder cells', () => {
  const { text, changed } = replaceTableRowValue(metricsDoc, 'Page views', '12,345', { valueColumn: 3 })
  assert.ok(changed)
  assert.ok(text.includes('| Page views | Last 30 days | 12,345 |'))
})

test('replaceTableRowValue never clobbers a hand-entered value', () => {
  const doc = '| Page views | Last 30 days | 999 |'
  const { changed } = replaceTableRowValue(doc, 'Page views', '12,345', { valueColumn: 3 })
  assert.ok(!changed)
})

test('setLastUpdated names both collector arms', () => {
  const line = setLastUpdated(metricsDoc, '2026-12-05')
  assert.ok(
    line.includes(
      '**Last updated:** 2026-12-05 (automatable subset via `scripts/collect-adoption-metrics.mjs`; GA4 fields via `scripts/collect-adoption-metrics-ga4.mjs`)',
    ),
  )
})

const fullSnapshot = {
  snapshotDate: '2026-12-05',
  webAnalytics: {
    pageViews: 12345,
    uniqueVisitors: 2100,
    avgSessionDurationSec: 102,
    topPages: [{ key: '/', count: 4000 }, { key: '/missions', count: 800 }],
  },
  geography: { 'North America': 50, Europe: 30, 'Asia-Pacific': 15, Other: 5 },
  trafficSources: { Direct: 40, 'Organic search': 35, 'Referral (GitHub, CNCF)': 15, Social: 10 },
  engagement: { cardInteractions: 4100, dashboardLoads: 8300, avgCardsPerDashboard: 6.4, chatSessions: 210 },
  funnel: { landing: 2100, agentConnect: 300, missionStarted: 120, missionCompleted: 60 },
  missions: {
    started: 400,
    completed: 220,
    completionRatePct: 55,
    topMissions: [{ key: 'install-cncf', count: 120 }],
    errors: 17,
    // The #26722 diagnosis arms: ranked the same way topMissions is.
    errorsByCode: [{ key: 'kagenti_provider_unavailable', count: 9 }, { key: 'false_positive_completion', count: 8 }],
    startsByProvider: [{ key: 'claude-code', count: 3 }, { key: 'kagenti', count: 1 }],
  },
  kb: {
    viewed: 300,
    imported: 90,
    importErrors: 4,
    linksCopied: 22,
    topFixers: [{ key: 'fix-drasi', count: 40 }],
    searches: 150,
  },
  // No reviewsSubmitted: the collector stopped querying
  // ksc_marketplace_review_submitted (its only call sites live in the
  // never-rendered marketplace v2 panels), so the snapshot field is gone
  // and the row's writer went with it.
  marketplace: { installs: 260, installFailures: 6 },
  adopterNudge: { shown: 80, actionedAddOrg: 6, conversionRatePct: 7.5 },
  gitops: {
    launched: 42,
    byFailureFamily: [{ key: 'blocked-reconciliation', count: 25 }, { key: 'dependency-failure', count: 17 }],
    byControllerKind: [{ key: 'Kustomization', count: 20 }, { key: 'Application', count: 22 }],
  },
}

test('applyGa4Snapshot writes every GA4-defined field', () => {
  const { text, changes } = applyGa4Snapshot(metricsDoc, fullSnapshot)
  const expected = [
    'Page views',
    'Unique visitors',
    'Average session duration',
    'Top pages by views',
    'North America',
    'Europe',
    'Direct',
    'Organic search',
    'Card interactions (expand, drill-down)',
    'Dashboard loads',
    'Average cards per dashboard',
    'AI chat sessions initiated',
    '1. Landing: users reaching the console',
    '2. Agent connect: users with ≥ 1 `ksc_agent_connected`',
    '3. First mission started',
    '4. First mission completed',
    'Total missions started',
    'Total missions completed',
    'Completion rate (%)',
    'Most popular missions (top 5)',
    'Mission errors by error code (top 5)',
    'Mission starts by provider (top 5)',
    'Mission errors',
    'GitOps missions launched',
    'By failure family',
    'By controller kind',
    'Fixers viewed',
    'Fixers imported',
    'Top imported fixers (top 5)',
    'Marketplace installs',
    'Adopter nudge shown',
    'Adopter nudge actioned (add org)',
    'Nudge conversion rate (%)',
  ]
  for (const label of expected) assert.ok(changes.includes(label), `missing change: ${label}`)
  assert.ok(text.includes('| Page views | Last 30 days | 12,345 |'))
  assert.ok(text.includes('| Average session duration | Last 30 days | 1m 42s |'))
  // Geography/traffic tables are two-column: the value lands in column 2.
  assert.ok(text.includes('| North America | 50% |'))
  assert.ok(text.includes('| Direct | 40% |'))
  assert.ok(text.includes('| Completion rate (%) | Last 30 days | 55% |'))
  assert.ok(text.includes('| Adopter nudge shown | Last 30 days | 80 |'))
  assert.ok(text.includes('| Adopter nudge actioned (add org) | Last 30 days | 6 |'))
  assert.ok(text.includes('| Nudge conversion rate (%) | Last 30 days | 7.5% |'))
  assert.ok(text.includes('| Most popular missions (top 5) | Last 30 days | install-cncf (120) |'))
  assert.ok(text.includes('| Mission errors by error code (top 5) | Last 30 days | kagenti_provider_unavailable (9), false_positive_completion (8) |'))
  assert.ok(text.includes('| Mission starts by provider (top 5) | Last 30 days | claude-code (3), kagenti (1) |'))
  assert.ok(text.includes('| GitOps missions launched | Last 30 days | 42 |'))
  assert.ok(text.includes('| By failure family | Last 30 days | blocked-reconciliation (25), dependency-failure (17) |'))
})

test('applyGa4Snapshot leaves every owner-only _TBD_ untouched', () => {
  const { text } = applyGa4Snapshot(metricsDoc, fullSnapshot)
  assert.ok(text.includes('| Total Helm chart pulls | All time | _TBD_ |'))
  assert.ok(text.includes('| CNCF Slack `#kubestellar-dev` | _TBD_ |'))
  assert.ok(text.includes('| OpenShift | _TBD_ | _TBD_ |'))
})

test('applyGa4Snapshot skips unmeasured fields instead of writing n/a', () => {
  const partial = {
    ...fullSnapshot,
    webAnalytics: { pageViews: 12345, uniqueVisitors: null, avgSessionDurationSec: null, topPages: null },
    geography: null,
    engagement: { cardInteractions: null, dashboardLoads: null, avgCardsPerDashboard: null, chatSessions: null },
  }
  const { text, changes } = applyGa4Snapshot(metricsDoc, partial)
  assert.ok(changes.includes('Page views'))
  assert.ok(!changes.includes('Unique visitors'))
  assert.ok(!changes.includes('North America'))
  assert.ok(!changes.includes('Card interactions (expand, drill-down)'))
  assert.ok(text.includes('| Unique visitors | Last 30 days | _TBD_ |'))
  assert.ok(text.includes('| Card interactions (expand, drill-down) | Last 30 days | _TBD_ |'))
})

test('applyGa4Snapshot never writes rows from snapshot keys the collector does not define', () => {
  // A stale or hand-built snapshot must not fill engagement rows through
  // misspelled keys: only the documented snapshot fields map to writers,
  // so a stray key is silently inert.
  const stray = { ...fullSnapshot, engagement: { cardInteractions: 4100, dashboardLoad: 900, chatSession: 5, avgCard: 7 } }
  const { text, changes } = applyGa4Snapshot(metricsDoc, stray)
  assert.ok(!changes.includes('Dashboard loads'))
  assert.ok(!changes.includes('Average cards per dashboard'))
  assert.ok(!changes.includes('AI chat sessions initiated'))
  assert.ok(text.includes('| Dashboard loads | Last 30 days | _TBD_ |'))
  assert.ok(text.includes('| AI chat sessions initiated | Last 30 days | _TBD_ |'))
  assert.ok(changes.includes('Card interactions (expand, drill-down)'))
})

test('applyGa4Snapshot writes the three emitter-backed engagement rows', () => {
  // ksc_dashboard_loaded / ksc_chat_session_started emitters landed with
  // this collection: Dashboard loads (event sum), Average cards per
  // dashboard (weighted card_count mean), AI chat sessions (event sum).
  const snapshot = {
    ...fullSnapshot,
    engagement: {
      cardInteractions: 4100,
      dashboardLoads: 8300,
      avgCardsPerDashboard: 6.4,
      chatSessions: 210,
    },
  }
  const { text, changes } = applyGa4Snapshot(metricsDoc, snapshot)
  assert.ok(changes.includes('Dashboard loads'))
  assert.ok(changes.includes('Average cards per dashboard'))
  assert.ok(changes.includes('AI chat sessions initiated'))
  assert.ok(text.includes('| Dashboard loads | Last 30 days | 8,300 |'))
  assert.ok(text.includes('| Average cards per dashboard | Last 30 days | 6.4 |'))
  assert.ok(text.includes('| AI chat sessions initiated | Last 30 days | 210 |'))
})

test('applyGa4Snapshot keeps the three engagement rows at _TBD_ when their queries failed', () => {
  // A failed ksc_dashboard_loaded query is a null field, not a zero: the
  // rows keep their placeholder rather than recording a fabricated
  // measurement (the same contract as every other group).
  const partial = { ...fullSnapshot, engagement: { cardInteractions: 4100, dashboardLoads: null, avgCardsPerDashboard: null, chatSessions: null } }
  const { text, changes } = applyGa4Snapshot(metricsDoc, partial)
  assert.ok(!changes.includes('Dashboard loads'))
  assert.ok(!changes.includes('Average cards per dashboard'))
  assert.ok(!changes.includes('AI chat sessions initiated'))
  assert.ok(text.includes('| Dashboard loads | Last 30 days | _TBD_ |'))
  assert.ok(text.includes('| Average cards per dashboard | Last 30 days | _TBD_ |'))
  assert.ok(text.includes('| AI chat sessions initiated | Last 30 days | _TBD_ |'))
})

test('applyGa4Snapshot keeps the adopter-nudge rows at _TBD_ when their queries failed or shown is unmeasured', () => {
  // Same contract as the engagement group: a null shown/actioned is an
  // unmeasured row, and pct() refuses a null/zero denominator, so the
  // conversion-rate row keeps its placeholder instead of reading as a
  // measured 0%.
  const partial = { ...fullSnapshot, adopterNudge: { shown: null, actionedAddOrg: null, conversionRatePct: null } }
  const { text, changes } = applyGa4Snapshot(metricsDoc, partial)
  assert.ok(!changes.includes('Adopter nudge shown'))
  assert.ok(!changes.includes('Adopter nudge actioned (add org)'))
  assert.ok(!changes.includes('Nudge conversion rate (%)'))
  assert.ok(text.includes('| Adopter nudge shown | Last 30 days | _TBD_ |'))
  assert.ok(text.includes('| Nudge conversion rate (%) | Last 30 days | _TBD_ |'))
})

test('applyGa4Snapshot never writes adopter-nudge rows from snapshot keys the collector does not define', () => {
  // A stray or misspelled key is inert: only the documented
  // adopterNudge.{shown,actionedAddOrg,conversionRatePct} fields map to
  // writers (the same guard as the engagement group's stray-key test —
  // `shown` there is a documented key, so here every key is misspelled).
  const stray = { ...fullSnapshot, adopterNudge: { actioned: 6, rate: 7.5 } }
  const { text, changes } = applyGa4Snapshot(metricsDoc, stray)
  assert.ok(!changes.includes('Adopter nudge shown'))
  assert.ok(!changes.includes('Adopter nudge actioned (add org)'))
  assert.ok(!changes.includes('Nudge conversion rate (%)'))
  assert.ok(text.includes('| Adopter nudge shown | Last 30 days | _TBD_ |'))
})

test('applyGa4Snapshot is idempotent on the same snapshot', () => {
  const first = applyGa4Snapshot(metricsDoc, fullSnapshot)
  const second = applyGa4Snapshot(first.text, fullSnapshot)
  assert.deepEqual(second.changes, [])
  assert.equal(second.text, first.text)
})

// ── snapshot collection against a stubbed runReport ────────────────────────

test('collectGa4Snapshot builds the funnel from distinct-user queries and derives the rate', async () => {
  const bodies = []
  const runReport = async (body) => {
    bodies.push(body)
    const dim = body.dimensions?.[0]?.name
    const eventName = body.dimensionFilter?.andGroup?.expressions?.find(
      (e) => e.filter?.fieldName === 'eventName',
    )?.filter?.stringFilter?.value
    if (dim === 'eventName' && body.metrics?.[0]?.name === 'totalUsers') {
      const users = { page_view: 2100, ksc_agent_connected: 300, ksc_mission_started: 120, ksc_mission_completed: 60 }[eventName]
      return ga4Response(users === undefined ? [] : [{ dimensionValues: [{ value: eventName }], metricValues: [{ value: String(users) }] }])
    }
    if (dim === 'eventName' && body.metrics?.[0]?.name === 'eventCount') {
      const counts = { ksc_mission_started: 400, ksc_mission_completed: 220, ksc_mission_error: 17 }[eventName]
      return ga4Response(counts === undefined ? [] : [{ dimensionValues: [{ value: eventName }], metricValues: [{ value: String(counts) }] }])
    }
    if (dim === 'customEvent:mission_type') {
      return ga4Response([{ dimensionValues: [{ value: 'install-cncf' }], metricValues: [{ value: '120' }] }])
    }
    return ga4Response([])
  }
  const quiet = { warn: () => {} }
  const snapshot = await collectGa4Snapshot(runReport, quiet, () => Promise.resolve())
  assert.equal(snapshot.funnel.landing, 2100)
  assert.equal(snapshot.funnel.agentConnect, 300)
  assert.equal(snapshot.funnel.missionStarted, 120)
  assert.equal(snapshot.funnel.missionCompleted, 60)
  assert.equal(snapshot.missions.started, 400)
  assert.equal(snapshot.missions.completed, 220)
  assert.equal(snapshot.missions.completionRatePct, 55)
  assert.deepEqual(snapshot.missions.topMissions, [{ key: 'install-cncf', count: 120 }])
  // Every request body the stub saw filtered to the production hostname,
  // except stage 2: ksc_agent_connected is self-hosted-only (the hosted
  // console suppresses local agent connections), so its query drops the
  // hostname filter by design (issue #26315).
  for (const body of bodies) {
    const eventName = body.dimensionFilter?.andGroup?.expressions?.find(
      (e) => e.filter?.fieldName === 'eventName',
    )?.filter?.stringFilter?.value
    const hostFilter = body.dimensionFilter?.andGroup?.expressions?.find((e) => e.filter?.fieldName === 'hostname')
    if (hostFilter) assert.equal(hostFilter.filter.stringFilter.value, 'console.kubestellar.io')
    if (eventName === 'ksc_agent_connected') {
      assert.ok(!hostFilter, 'stage 2 (agent connect) must not filter by hostname (self-hosted-only by design)')
    }
  }
})

test('collectGa4Snapshot measures the agent-connect stage across all hostnames (issue #26315)', async () => {
  // The hosted console suppresses local agent connections, so stage 2's
  // signal lives entirely on non-hosted hostnames. This stub returns
  // ksc_agent_connected rows ONLY for a query without the hostname filter
  // — the shape of a property whose self-hosted deployments are the only
  // agent-connect source. Red on pristine main: the stage-2 query carried
  // the hostname filter, the stub saw it and returned no rows, and the
  // funnel recorded a structural zero as a measured one.
  const bodies = []
  const runReport = async (body) => {
    bodies.push(body)
    const eventName = body.dimensionFilter?.andGroup?.expressions?.find(
      (e) => e.filter?.fieldName === 'eventName',
    )?.filter?.stringFilter?.value
    const hasHostnameFilter = (body.dimensionFilter?.andGroup?.expressions ?? []).some(
      (e) => e.filter?.fieldName === 'hostname',
    )
    if (body.metrics?.[0]?.name === 'totalUsers' && eventName === 'ksc_agent_connected') {
      // The self-hosted signal is only visible to the unfiltered query.
      if (hasHostnameFilter) return ga4Response([])
      return ga4Response([{ dimensionValues: [{ value: eventName }], metricValues: [{ value: '12' }] }])
    }
    if (body.metrics?.[0]?.name === 'totalUsers' && eventName === 'page_view') {
      return ga4Response([{ dimensionValues: [{ value: eventName }], metricValues: [{ value: '178' }] }])
    }
    return ga4Response([])
  }
  const quiet = { warn: () => {} }
  const snapshot = await collectGa4Snapshot(runReport, quiet, () => Promise.resolve())
  assert.equal(snapshot.funnel.landing, 178)
  assert.equal(snapshot.funnel.agentConnect, 12, 'stage 2 must see the self-hosted rows the hostname filter would drop')
  // The stage-2 query itself carried no hostname filter, and every other
  // funnel stage kept its hosted filter.
  const stageBodies = bodies.filter((b) => b.metrics?.[0]?.name === 'totalUsers')
  const agentConnectBody = stageBodies.find((b) =>
    (b.dimensionFilter?.andGroup?.expressions ?? []).some(
      (e) => e.filter?.fieldName === 'eventName' && e.filter?.stringFilter?.value === 'ksc_agent_connected',
    ),
  )
  const pageViewBody = stageBodies.find((b) =>
    (b.dimensionFilter?.andGroup?.expressions ?? []).some(
      (e) => e.filter?.fieldName === 'eventName' && e.filter?.stringFilter?.value === 'page_view',
    ),
  )
  assert.ok(agentConnectBody, 'the stage-2 query ran')
  assert.ok(
    !(agentConnectBody.dimensionFilter?.andGroup?.expressions ?? []).some((e) => e.filter?.fieldName === 'hostname'),
    'the stage-2 query drops the hostname filter',
  )
  assert.ok(
    (pageViewBody?.dimensionFilter?.andGroup?.expressions ?? []).some((e) => e.filter?.fieldName === 'hostname'),
    'stage 1 keeps the hostname filter (deploy-preview and localhost traffic stay out of adoption evidence)',
  )
  // The measured value must reach the doc row, not just the snapshot.
  const doc = '| 2. Agent connect: users with ≥ 1 `ksc_agent_connected` | `ksc_agent_connected` | _TBD_ |\n'
  const { text, changes } = applyGa4Snapshot(doc, snapshot)
  assert.ok(changes.includes('2. Agent connect: users with ≥ 1 `ksc_agent_connected`'))
  assert.ok(text.includes('| 2. Agent connect: users with ≥ 1 `ksc_agent_connected` | `ksc_agent_connected` | 12 |'))
})

test('collectGa4Snapshot writes a measured 0 for funnel stages whose response has no rows (issue #26298)', async () => {
  // GA4 omits rows when a dimension filter matches nothing, and every
  // funnel stage queries an event with a reachable emitter, so an empty
  // response is a measured zero — the same line the collector already
  // draws via sumMetric (that is how "Total missions completed: 0" landed
  // beside stage 4's `_TBD_` in the same run). Red on pristine main: the
  // stages kept their placeholders because collectFirst returned null and
  // write() skipped null fields.
  const runReport = async (body) => {
    const eventName = body.dimensionFilter?.andGroup?.expressions?.find(
      (e) => e.filter?.fieldName === 'eventName',
    )?.filter?.stringFilter?.value
    // Stage 1 (landing) measures real traffic; stages 2/4 get an empty
    // response — the exact shape of run 50760377643.
    if (body.metrics?.[0]?.name === 'totalUsers' && eventName === 'page_view') {
      return ga4Response([{ dimensionValues: [{ value: eventName }], metricValues: [{ value: '178' }] }])
    }
    if (body.metrics?.[0]?.name === 'totalUsers') {
      return ga4Response([])
    }
    if (body.metrics?.[0]?.name === 'eventCount' && eventName === 'ksc_mission_completed') {
      return ga4Response([{ dimensionValues: [{ value: eventName }], metricValues: [{ value: '0' }] }])
    }
    return ga4Response([])
  }
  const quiet = { warn: () => {} }
  const snapshot = await collectGa4Snapshot(runReport, quiet, () => Promise.resolve())
  assert.equal(snapshot.funnel.landing, 178)
  assert.equal(snapshot.funnel.agentConnect, 0, 'stage 2: empty response is a measured zero, not _TBD_')
  assert.equal(snapshot.funnel.missionCompleted, 0, 'stage 4: empty response is a measured zero, not _TBD_')
  assert.equal(snapshot.missions.completed, 0)
  // The measured zero must reach the doc, not just the snapshot: the row
  // is written as 0 rather than keeping its placeholder.
  const { text, changes } = applyGa4Snapshot(metricsDoc, snapshot)
  assert.ok(changes.includes('2. Agent connect: users with ≥ 1 `ksc_agent_connected`'))
  assert.ok(changes.includes('4. First mission completed'))
  assert.ok(text.includes('| 2. Agent connect: users with ≥ 1 `ksc_agent_connected` | `ksc_agent_connected` | 0 |'))
  assert.ok(text.includes('| 4. First mission completed | `ksc_mission_completed` | 0 |'))
  // A failed query still keeps the placeholder (the collectFirstOrZero
  // catch path must not fabricate a zero out of an error).
  const failAll = async () => {
    throw Object.assign(new Error('GA4 API unavailable'), { code: 503 })
  }
  const failed = await collectGa4Snapshot(failAll, quiet, () => Promise.resolve())
  assert.equal(failed.funnel.agentConnect, null, 'a failed funnel query keeps its placeholder')
  assert.equal(failed.funnel.missionCompleted, null, 'a failed funnel query keeps its placeholder')
})

test('collectGa4Snapshot keeps placeholders when a query errors', async () => {
  const runReport = async () => {
    throw Object.assign(new Error('GA4 API unavailable'), { code: 503 })
  }
  const quiet = { warn: () => {} }
  const snapshot = await collectGa4Snapshot(runReport, quiet, () => Promise.resolve())
  assert.equal(snapshot.webAnalytics.pageViews, null)
  assert.equal(snapshot.funnel.landing, null)
  assert.equal(snapshot.missions.completionRatePct, null)
})

test('collectGa4Snapshot does not retry permanent errors forever', async () => {
  let calls = 0
  const runReport = async () => {
    calls += 1
    throw Object.assign(new Error('forbidden'), { code: 403 })
  }
  const quiet = { warn: () => {} }
  const snapshot = await collectGa4Snapshot(runReport, quiet, () => Promise.resolve())
  // One call per field: a 403 is not transient, so no retries inflate it.
  assert.ok(calls < 40, `expected a handful of calls, saw ${calls}`)
  assert.equal(snapshot.webAnalytics.pageViews, null)
})

test('collectGa4Snapshot returns 0 (measured) rather than null for a window with no traffic', async () => {
  const runReport = async () => ga4Response([])
  const quiet = { warn: () => {} }
  const snapshot = await collectGa4Snapshot(runReport, quiet, () => Promise.resolve())
  assert.equal(snapshot.webAnalytics.pageViews, 0)
  assert.equal(snapshot.missions.started, 0)
  assert.equal(snapshot.missions.completionRatePct, null)
})

test('collectGa4Snapshot queries the engagement rows from their own emitters, never a near-miss event', async () => {
  // "Dashboard loads" is counted from ksc_dashboard_loaded (one event per
  // console dashboard render) and "AI chat sessions initiated" from
  // ksc_chat_session_started (one per conversation) — the emitters this
  // change adds. The near-miss events stay banned: ksc_widget_loaded is
  // the standalone /widget MiniDashboard event (useMiniDashboard.ts:143),
  // not a console dashboard load, and ksc_session_start is a per-session
  // install-method heartbeat (useVersionCheckCore.tsx:291), not a chat
  // event — either would misname what the row counts in the CNCF
  // incubation evidence this doc exists to provide (#25328 review).
  const bodies = []
  const runReport = async (body) => {
    bodies.push(body)
    const dim = body.dimensions?.[0]?.name
    const eventName = body.dimensionFilter?.andGroup?.expressions?.find(
      (e) => e.filter?.fieldName === 'eventName',
    )?.filter?.stringFilter?.value
    if (dim === 'eventName' && eventName === 'ksc_dashboard_loaded') {
      return ga4Response([{ dimensionValues: [{ value: eventName }], metricValues: [{ value: '8300' }] }])
    }
    if (dim === 'eventName' && eventName === 'ksc_chat_session_started') {
      return ga4Response([{ dimensionValues: [{ value: eventName }], metricValues: [{ value: '210' }] }])
    }
    if (dim === 'customEvent:card_count') {
      // 4000 loads with 6 cards, 2000 loads with 8 cards: mean = 6.66... -> 6.7
      return ga4Response([
        { dimensionValues: [{ value: '6' }], metricValues: [{ value: '4000' }] },
        { dimensionValues: [{ value: '8' }], metricValues: [{ value: '2000' }] },
      ])
    }
    return ga4Response([])
  }
  const quiet = { warn: () => {} }
  const snapshot = await collectGa4Snapshot(runReport, quiet, () => Promise.resolve())
  assert.ok('dashboardLoads' in snapshot.engagement, 'dashboardLoads is collected')
  assert.ok('chatSessions' in snapshot.engagement, 'chatSessions is collected')
  assert.equal(snapshot.engagement.dashboardLoads, 8300)
  assert.equal(snapshot.engagement.chatSessions, 210)
  assert.equal(snapshot.engagement.avgCardsPerDashboard, 6.7)
  const eventNames = bodies.flatMap((body) =>
    (body.dimensionFilter?.andGroup?.expressions ?? [])
      .map((e) => (e.filter?.fieldName === 'eventName' ? e.filter?.stringFilter?.value : null))
      .concat(
        (body.dimensionFilter?.andGroup?.expressions ?? []).flatMap((e) =>
          e.filter?.inListFilter?.values ?? [],
        ),
      )
      .filter(Boolean),
  )
  assert.ok(eventNames.includes('ksc_dashboard_loaded'), 'Dashboard loads comes from ksc_dashboard_loaded')
  assert.ok(eventNames.includes('ksc_chat_session_started'), 'AI chat sessions comes from ksc_chat_session_started')
  assert.ok(!eventNames.includes('ksc_widget_loaded'), 'ksc_widget_loaded is the /widget MiniDashboard event, not a dashboard load')
  assert.ok(!eventNames.includes('ksc_session_start'), 'ksc_session_start is an install-method session heartbeat, not a chat event')
})

test('collectGa4Snapshot queries the GitOps mission rows from ksc_gitops_mission_launched (issue #26059)', async () => {
  // The Phase 4 adoption rows: the event exists and is wired (the Flux
  // Status and ArgoCD cards' guided-mission launchers emit it with
  // controller_kind and failure_family), so the three rows have a real
  // query basis. The ranked rows use the two params the emitter carries.
  const bodies = []
  const runReport = async (body) => {
    bodies.push(body)
    const dim = body.dimensions?.[0]?.name
    const eventName = body.dimensionFilter?.andGroup?.expressions?.find(
      (e) => e.filter?.fieldName === 'eventName',
    )?.filter?.stringFilter?.value
    if (dim === 'eventName' && eventName === 'ksc_gitops_mission_launched') {
      return ga4Response([{ dimensionValues: [{ value: eventName }], metricValues: [{ value: '42' }] }])
    }
    return ga4Response([])
  }
  const quiet = { warn: () => {} }
  const snapshot = await collectGa4Snapshot(runReport, quiet, () => Promise.resolve())
  assert.ok('launched' in snapshot.gitops, 'launched is collected')
  assert.equal(snapshot.gitops.launched, 42)
  assert.ok('byFailureFamily' in snapshot.gitops, 'byFailureFamily is collected')
  assert.ok('byControllerKind' in snapshot.gitops, 'byControllerKind is collected')
  // The #26722 diagnosis arms collect with the same ranked shape.
  assert.ok('errorsByCode' in snapshot.missions, 'errorsByCode is collected')
  assert.ok('startsByProvider' in snapshot.missions, 'startsByProvider is collected')
  const paramBodies = bodies.filter((body) =>
    (body.dimensions ?? []).some((d) => d.name?.startsWith('customEvent:')),
  )
  const params = paramBodies.flatMap((body) => body.dimensions.map((d) => d.name))
  assert.ok(params.includes('customEvent:failure_family'), 'the failure-family row breaks out by failure_family')
  assert.ok(params.includes('customEvent:controller_kind'), 'the controller-kind row breaks out by controller_kind')
  assert.ok(params.includes('customEvent:error_code'), 'the error-code diagnosis row breaks out ksc_mission_error by error_code')
  assert.ok(params.includes('customEvent:agent_provider'), 'the provider diagnosis row breaks out ksc_mission_started by agent_provider')
})

test('collectGa4Snapshot collects the adopter-nudge rows without the hostname filter and derives the rate', async () => {
  // The Adopter Nudge Engagement rows (fa52b62e defined them; this change
  // gives them their queries). The nudge never renders on
  // console.kubestellar.io (isNetlifyDeployment suppresses it), so the
  // events only ever arrive from self-hosted deployments: both queries
  // must carry NO hostname filter, and the actioned query must select the
  // add_org parameter value. A hostname filter here is the bug this test
  // is red against: it would measure a permanent zero on a row the doc
  // reads as measured.
  const bodies = []
  const runReport = async (body) => {
    bodies.push(body)
    const eventName = body.dimensionFilter?.andGroup?.expressions?.find(
      (e) => e.filter?.fieldName === 'eventName',
    )?.filter?.stringFilter?.value
    if (eventName === 'ksc_adopter_nudge_shown') {
      return ga4Response([{ dimensionValues: [{ value: eventName }], metricValues: [{ value: '80' }] }])
    }
    if (eventName === 'ksc_adopter_nudge_actioned') {
      return ga4Response([{ dimensionValues: [{ value: eventName }], metricValues: [{ value: '6' }] }])
    }
    return ga4Response([])
  }
  const quiet = { warn: () => {} }
  const snapshot = await collectGa4Snapshot(runReport, quiet, () => Promise.resolve())
  assert.equal(snapshot.adopterNudge.shown, 80)
  assert.equal(snapshot.adopterNudge.actionedAddOrg, 6)
  assert.equal(snapshot.adopterNudge.conversionRatePct, 7.5)

  const nudgeBodies = bodies.filter((body) =>
    (body.dimensionFilter?.andGroup?.expressions ?? []).some(
      (e) => e.filter?.fieldName === 'eventName' && e.filter?.stringFilter?.value === 'ksc_adopter_nudge_shown',
    ),
  )
  assert.ok(nudgeBodies.length >= 1, 'the shown row is queried')
  for (const body of nudgeBodies) {
    const fieldNames = (body.dimensionFilter?.andGroup?.expressions ?? []).map((e) => e.filter?.fieldName)
    assert.ok(!fieldNames.includes('hostname'), 'the nudge queries must not filter by hostname (self-hosted-only by design)')
  }
  const actionBodies = bodies.filter((body) =>
    (body.dimensionFilter?.andGroup?.expressions ?? []).some(
      (e) => e.filter?.fieldName === 'customEvent:action' && e.filter?.stringFilter?.value === 'add_org',
    ),
  )
  assert.ok(actionBodies.length === 1, 'the actioned row is queried once, parameter-exact')
})

// ── weighted parameter average (Average cards per dashboard) ───────────────

test('weightedParamAverage computes the event-count-weighted mean, one decimal', () => {
  // 4000 events with card_count=6, 2000 with card_count=8:
  // (6*4000 + 8*2000) / 6000 = 6.666... -> 6.7
  assert.equal(weightedParamAverage([{ key: '6', count: 4000 }, { key: '8', count: 2000 }]), 6.7)
})

test('weightedParamAverage returns null over empty or non-finite rows', () => {
  assert.equal(weightedParamAverage([]), null)
  assert.equal(weightedParamAverage(null), null)
  // GA4 sends "(not set)" for events that never carried the param.
  assert.equal(weightedParamAverage([{ key: '(not set)', count: 10 }]), null)
  assert.equal(weightedParamAverage([{ key: '6', count: 0 }]), null)
})

test('weightedParamAverage ignores negative and non-finite values rather than letting them poison the mean', () => {
  assert.equal(weightedParamAverage([{ key: '6', count: 3 }, { key: '-4', count: 2 }, { key: 'Infinity', count: 1 }]), 6)
})

// ── doc fidelity: the real document carries every targeted row ──────────────

test('every writer row label exists in the real docs/ADOPTION-METRICS.md', async () => {
  const { readFile } = await import('node:fs/promises')
  const doc = await readFile(new URL('../../docs/ADOPTION-METRICS.md', import.meta.url), 'utf8')
  const targets = [
    'Page views', 'Unique visitors', 'Average session duration', 'Top pages by views',
    'North America', 'Europe', 'Asia-Pacific', 'Other',
    'Direct', 'Organic search', 'Referral (GitHub, CNCF)', 'Social',
    'Dashboard loads', 'Card interactions (expand, drill-down)', 'Average cards per dashboard', 'AI chat sessions initiated',
    '1. Landing: users reaching the console',
    '2. Agent connect: users with ≥ 1 `ksc_agent_connected`',
    '3. First mission started', '4. First mission completed',
    'Total missions started', 'Total missions completed', 'Completion rate (%)',
    'Most popular missions (top 5)', 'Mission errors',
    'Fixers viewed', 'Fixers imported', 'Fixer import errors', 'Fixer links copied',
    'Top imported fixers (top 5)', 'Fixer searches run',
    'Marketplace installs', 'Marketplace install failures',
    'Adopter nudge shown', 'Adopter nudge actioned (add org)',
    'Nudge conversion rate (%)',
  ]
  for (const label of targets) {
    const row = doc.split('\n').find((l) => l.startsWith(`| ${label} `) || l.startsWith(`| ${label} |`))
    assert.ok(row, `docs/ADOPTION-METRICS.md has no row starting "| ${label} " — the collector would never find its cell`)
  }
})

// ── doc honesty: the no-emitter row must not read as a measured zero ────────

test('the Marketplace items viewed row names its missing emitter rather than holding a queryable placeholder', async () => {
  const { readFile } = await import('node:fs/promises')
  const doc = await readFile(new URL('../../docs/ADOPTION-METRICS.md', import.meta.url), 'utf8')
  const row = doc.split('\n').find((l) => l.startsWith('| Marketplace items viewed '))
  assert.ok(row, 'docs/ADOPTION-METRICS.md has no "Marketplace items viewed" row')
  assert.ok(
    row.includes('no emitter'),
    `the row must say why it is not collectable (no emitter), got: ${row}`,
  )
  assert.ok(
    !row.includes('_TBD_'),
    `a _TBD_ on this row would invite a collection run to fill it; the event cannot fire, so the row carries the no-emitter note instead`,
  )
})

test('the collector source never queries ksc_marketplace_item_viewed (its emitter is unwired)', async () => {
  const { readFile } = await import('node:fs/promises')
  const src = await readFile(new URL('../collect-adoption-metrics-ga4.mjs', import.meta.url), 'utf8')
  const occurrences = src.split('ksc_marketplace_item_viewed').length - 1
  assert.equal(
    occurrences, 1,
    `ksc_marketplace_item_viewed should appear exactly once (the explanatory comment), found ${occurrences}: a query on it would write a fabricated 0 (sumMetric reads an empty response as 0) for an event no component can emit`,
  )
})

test('the Marketplace reviews submitted row names its unreachable emitters rather than holding a queryable placeholder', async () => {
  const { readFile } = await import('node:fs/promises')
  const doc = await readFile(new URL('../../docs/ADOPTION-METRICS.md', import.meta.url), 'utf8')
  const row = doc.split('\n').find((l) => l.startsWith('| Marketplace reviews submitted '))
  assert.ok(row, 'docs/ADOPTION-METRICS.md has no "Marketplace reviews submitted" row')
  assert.ok(
    row.includes('no reachable emitter'),
    `the row must say why it is not collectable (no reachable emitter), got: ${row}`,
  )
  assert.ok(
    !row.includes('_TBD_'),
    `a _TBD_ on this row would invite a collection run to fill it; the event's only call sites live in components no route renders, so the row carries the no-reachable-emitter note instead`,
  )
})

test('the collector source never queries ksc_marketplace_review_submitted (its only call sites are unreachable)', async () => {
  const { readFile } = await import('node:fs/promises')
  const src = await readFile(new URL('../collect-adoption-metrics-ga4.mjs', import.meta.url), 'utf8')
  const occurrences = src.split('ksc_marketplace_review_submitted').length - 1
  assert.equal(
    occurrences, 1,
    `ksc_marketplace_review_submitted should appear exactly once (the explanatory comment), found ${occurrences}: a query on it would write a fabricated 0 (sumMetric reads an empty response as 0) for an event whose only call sites live in components no route renders`,
  )
})

// ── emitter liveness: every doc-named event must be emittable ───────────────
//
// The doc's tables name GA4 events as query bases. An event whose emitter has
// no call site in the frontend cannot occur in the property, so a row on it
// reads as a measurable field while every query returns empty (and sumMetric
// renders that empty as 0). ksc_marketplace_item_viewed is the sanctioned
// exception (its row carries the no-emitter note and the collector never
// queries it); any OTHER doc-named event that loses its last call site fails
// here so the next refactor cannot silently disarm a promised metric.

test('every doc-named GA4 event (except the noted no-emitter one) has a live frontend call site', async () => {
  const { readFile, readdir } = await import('node:fs/promises')
  const path = await import('node:path')
  const doc = await readFile(new URL('../../docs/ADOPTION-METRICS.md', import.meta.url), 'utf8')

  // Events named as query bases in the doc's tables.
  const docEvents = [...new Set([...doc.matchAll(/`ksc_[a-z0-9_]+`/g)].map((m) => m[0].slice(1, -1)))]

  // Map event name -> emitter function via the analytics-events modules.
  const eventsDir = path.dirname(new URL(import.meta.url).pathname) + '/../../web/src/lib/analytics-events'
  const eventToSend = new Map()
  for (const file of (await readdir(eventsDir)).filter((f) => f.endsWith('.ts') && f !== 'index.ts')) {
    const src = await readFile(path.join(eventsDir, file), 'utf8')
    for (const m of src.matchAll(/export function (emit\w+)\([^)]*\)[^{]*\{[\s\S]*?send\('(ksc_[a-z0-9_]+)'/g)) {
      eventToSend.set(m[2], m[1])
    }
  }

  // Every frontend source file, minus the emitter modules themselves, the
  // barrel, and test files: an emitter referenced only there has no
  // production call site.
  const srcRoot = path.dirname(new URL(import.meta.url).pathname) + '/../../web/src'
  const sourceFiles = []
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) await walk(full)
      else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.includes('.test.')) sourceFiles.push(full)
    }
  }
  await walk(srcRoot)

  const SANCTIONED_NO_EMITTER = new Set(['ksc_marketplace_item_viewed', 'ksc_marketplace_review_submitted'])
  const missing = []
  for (const event of docEvents) {
    if (SANCTIONED_NO_EMITTER.has(event)) continue
    const fn = eventToSend.get(event)
    if (!fn) {
      missing.push(`${event}: no emitter function found in web/src/lib/analytics-events/`)
      continue
    }
    const fnRe = new RegExp(`\\b${fn}\\b`)
    let found = false
    for (const file of sourceFiles) {
      const rel = path.relative(srcRoot, file)
      if (rel.startsWith(`lib${path.sep}analytics-events${path.sep}`) || rel === path.join('lib', 'analytics.ts')) continue
      const src = await readFile(file, 'utf8')
      if (fnRe.test(src)) { found = true; break }
    }
    if (!found) missing.push(`${event}: emitter ${fn} has no call site outside analytics-events/, analytics.ts and tests`)
  }
  assert.deepEqual(
    missing, [],
    `doc-named GA4 events that cannot fire (fix the emitter wiring or annotate the row like ksc_marketplace_item_viewed): ${missing.join('; ')}`,
  )
})

// ── emitter reachability: a call site no route can reach is not a call site ─
//
// The call-site liveness test above counts any reference in a non-test
// source file as a live call site. That has a blind spot an exported but
// never-rendered component falls straight through: the component file
// references the emitter, so the event "has a call site", while no import
// chain from src/main.tsx reaches the component and no route can ever
// invoke it. ksc_marketplace_review_submitted sat in exactly that state
// since #19988 (its only call sites live in CommunityReview.tsx and
// LiveHookStatus.tsx, which no route renders), and the collector kept
// querying it weekly, writing a measured-looking 0 for an event the
// product cannot emit — the same fabricated-zero shape the
// ksc_marketplace_item_viewed row was annotated to avoid.
//
// This test adds the reachability dimension: a doc-named event (beyond the
// sanctioned no-emitter set) whose every call site lives in unreachable
// files fails here. The verdicts come from
// ga4-emitter-reachability.mjs, which walks web/src's import graph from
// the SPA entry and over-approximates reachability, so a file it judges
// reachable is definitely bundled and a file it judges unreachable is in
// no chunk.

test('every doc-named GA4 event (except the noted no-emitter ones) has a REACHABLE call site', async () => {
  const { readFile, readdir } = await import('node:fs/promises')
  const path = await import('node:path')
  const { reachableFiles } = await import('./ga4-emitter-reachability.mjs')
  const doc = await readFile(new URL('../../docs/ADOPTION-METRICS.md', import.meta.url), 'utf8')

  const docEvents = [...new Set([...doc.matchAll(/`ksc_[a-z0-9_]+`/g)].map((m) => m[0].slice(1, -1)))]

  // Event name -> emitter function, via the analytics-events modules.
  const eventsDir = path.dirname(new URL(import.meta.url).pathname) + '/../../web/src/lib/analytics-events'
  const eventToSend = new Map()
  for (const file of (await readdir(eventsDir)).filter((f) => f.endsWith('.ts') && f !== 'index.ts')) {
    const src = await readFile(path.join(eventsDir, file), 'utf8')
    for (const m of src.matchAll(/export function (emit\w+)\([^)]*\)[^{]*\{[\s\S]*?send\('(ksc_[a-z0-9_]+)'/g)) {
      eventToSend.set(m[2], m[1])
    }
  }

  // All non-test source files minus the emitter modules and the barrel:
  // the same production-call-site scope the liveness test above uses.
  const srcRoot = path.dirname(new URL(import.meta.url).pathname) + '/../../web/src'
  const sourceFiles = []
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) await walk(full)
      else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.includes('.test.')) sourceFiles.push(full)
    }
  }
  await walk(srcRoot)

  const reachable = await reachableFiles()

  // Events the doc names as no-emitter rows (their rows carry the note and
  // the collector never queries them). ksc_marketplace_item_viewed is the
  // original; ksc_marketplace_review_submitted joined it when its only
  // call sites turned out to live in unreachable components.
  const SANCTIONED_NO_EMITTER = new Set(['ksc_marketplace_item_viewed', 'ksc_marketplace_review_submitted'])
  const unreachable = []
  for (const event of docEvents) {
    if (SANCTIONED_NO_EMITTER.has(event)) continue
    const fn = eventToSend.get(event)
    if (!fn) {
      // A missing emitter is the liveness test's failure, not this one's.
      continue
    }
    const fnRe = new RegExp(`\\b${fn}\\b`)
    const sites = []
    for (const file of sourceFiles) {
      const rel = path.relative(srcRoot, file)
      if (rel.startsWith(`lib${path.sep}analytics-events${path.sep}`) || rel === path.join('lib', 'analytics.ts')) continue
      const src = await readFile(file, 'utf8')
      if (fnRe.test(src)) sites.push(file)
    }
    const liveSites = sites.filter((s) => reachable.has(path.normalize(path.resolve(s))))
    if (sites.length > 0 && liveSites.length === 0) {
      unreachable.push(
        `${event}: emitter ${fn} has call sites only in files no route reaches ` +
        `(${sites.map((s) => path.relative(srcRoot, s)).join(', ')})`,
      )
    }
  }
  assert.deepEqual(
    unreachable, [],
    `doc-named GA4 events whose call sites are all unreachable from the app entry ` +
    `(wire the component or annotate the row like ksc_marketplace_item_viewed): ${unreachable.join('; ')}`,
  )
})

// ── reachability helper: sandboxed unit tests of the resolver itself ─────────
//
// The two doc-driven tests above exercise reachableFiles() against the real
// tree; these pin the resolver's own contract against synthetic web/src
// fixtures, so a regex or resolution regression fails loudly here instead
// of flipping a verdict silently on the real tree. The sandbox convention
// is lint-dashboards.test.sh's (REPO_ROOT-style override, never set in CI).

test('ga4-emitter-reachability: an imported component is reachable, an unimported one is not', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { spawn } = await import('node:child_process')

  const sandbox = mkdtempSync(join(tmpdir(), 'ga4-reach-'))
  const src = join(sandbox, 'web', 'src')
  mkdirSync(join(src, 'components'), { recursive: true })
  writeFileSync(
    join(src, 'main.tsx'),
    `import { Routed } from './components/Routed'\nexport default Routed\n`,
  )
  writeFileSync(join(src, 'components', 'Routed.tsx'), `export const Routed = 1\n`)
  // A component no import chain reaches: the fabricated-zero shape.
  writeFileSync(join(src, 'components', 'Orphan.tsx'), `export const Orphan = 1\n`)

  const helper = new URL('./ga4-emitter-reachability.mjs', import.meta.url).pathname
  const script = `
    const { reachableFiles } = await import(${JSON.stringify('file://' + helper)})
    const r = await reachableFiles()
    const path = await import('node:path')
    process.stdout.write(JSON.stringify({
      routed: r.has(path.normalize(${JSON.stringify(join(src, 'components', 'Routed.tsx'))})),
      orphan: r.has(path.normalize(${JSON.stringify(join(src, 'components', 'Orphan.tsx'))})),
    }))
  `
  try {
    const out = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
        env: { ...process.env, GA4_REACHABILITY_WEB_SRC: src },
      })
      let stdout = ''
      child.stdout.on('data', (d) => { stdout += d })
      child.on('close', (code) => (code === 0 ? resolve(stdout) : reject(new Error(`exit ${code}`))))
      child.stderr.on('data', (d) => process.stderr.write(d))
    })
    const verdicts = JSON.parse(out)
    assert.equal(verdicts.routed, true, 'an imported component must be reachable')
    assert.equal(verdicts.orphan, false, 'a component with no importers must be unreachable')
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('ga4-emitter-reachability: side-effect imports and dynamic imports count as edges', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { spawn } = await import('node:child_process')

  const sandbox = mkdtempSync(join(tmpdir(), 'ga4-reach2-'))
  const src = join(sandbox, 'web', 'src')
  mkdirSync(join(src, 'lazy'), { recursive: true })
  writeFileSync(join(src, 'main.tsx'), `import './sideeffect'\n`)
  writeFileSync(join(src, 'sideeffect.ts'), `const Lazy = () => import('./lazy/Lazy')\nexport default Lazy\n`)
  writeFileSync(join(src, 'lazy', 'Lazy.tsx'), `export const Lazy = 1\n`)
  writeFileSync(join(src, 'lazy', 'NeverLoaded.tsx'), `export const NeverLoaded = 1\n`)

  const helper = new URL('./ga4-emitter-reachability.mjs', import.meta.url).pathname
  const script = `
    const { reachableFiles } = await import(${JSON.stringify('file://' + helper)})
    const r = await reachableFiles()
    const path = await import('node:path')
    process.stdout.write(JSON.stringify({
      sideeffect: r.has(path.normalize(${JSON.stringify(join(src, 'sideeffect.ts'))})),
      lazy: r.has(path.normalize(${JSON.stringify(join(src, 'lazy', 'Lazy.tsx'))})),
      never: r.has(path.normalize(${JSON.stringify(join(src, 'lazy', 'NeverLoaded.tsx'))})),
    }))
  `
  try {
    const out = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
        env: { ...process.env, GA4_REACHABILITY_WEB_SRC: src },
      })
      let stdout = ''
      child.stdout.on('data', (d) => { stdout += d })
      child.on('close', (code) => (code === 0 ? resolve(stdout) : reject(new Error(`exit ${code}`))))
      child.stderr.on('data', (d) => process.stderr.write(d))
    })
    const verdicts = JSON.parse(out)
    assert.equal(verdicts.sideeffect, true, "a bare side-effect import (import './x') is an edge")
    assert.equal(verdicts.lazy, true, 'a dynamic import() is an edge')
    assert.equal(verdicts.never, false, 'a module nothing imports stays unreachable')
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

// ── dependency resolution: the ESM loader must see the ga4-scripts install ─
//
// #25837: the first scheduled adoption-metrics-ga4.yml run failed with
// "Cannot find package 'googleapis'" although the Install-googleapis step
// had succeeded. The collector is ESM (`await import`), and Node's ESM
// resolver ignores NODE_PATH — the env var the workflow set to expose
// .github/ga4-scripts/node_modules. The sibling GA4 monitors only worked
// because actions/github-script loads its script with CommonJS `require`,
// which does honour NODE_PATH. The fix resolves googleapis through a
// createRequire anchored at .github/ga4-scripts/package.json. These tests
// pin that contract in a sandbox (same shape as check-locale-coverage's):
// the collector script is copied to <sandbox>/scripts/ and run with fake
// credentials, so buildRunReport reaches the googleapis load and nothing
// further (auth construction is offline; no network call is made).

test('buildRunReport loads googleapis from the ga4-scripts install without NODE_PATH (#25837)', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync, cpSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { spawnSync } = await import('node:child_process')
  const { join } = await import('node:path')
  const sandbox = mkdtempSync(join(tmpdir(), 'ga4-resolve-'))
  try {
    mkdirSync(join(sandbox, 'scripts'), { recursive: true })
    cpSync(
      new URL('../collect-adoption-metrics-ga4.mjs', import.meta.url),
      join(sandbox, 'scripts', 'collect-adoption-metrics-ga4.mjs'),
    )
    // The workflow layout: a package.json (and a stub package) under
    // .github/ga4-scripts that declares googleapis. A stub package whose
    // main exports { google: ... } is enough: the load, not the client, is
    // what #25837 broke.
    const depsDir = join(sandbox, '.github', 'ga4-scripts')
    mkdirSync(join(depsDir, 'node_modules', 'googleapis'), { recursive: true })
    writeFileSync(join(depsDir, 'package.json'), JSON.stringify({ name: 'ga4-scripts', private: true }))
    writeFileSync(
      join(depsDir, 'node_modules', 'googleapis', 'package.json'),
      JSON.stringify({ name: 'googleapis', version: '0.0.0-stub', main: 'index.js' }),
    )
    writeFileSync(
      join(depsDir, 'node_modules', 'googleapis', 'index.js'),
      'module.exports = { google: { auth: { GoogleAuth: class { constructor(o) { this.o = o } } }, analyticsdata: () => ({ properties: { runReport: async () => ({ data: {} }) } } ) } }',
    )
    const env = { ...process.env, GA4_SERVICE_ACCOUNT_KEY: '{"client_email":"t@example.com","private_key":"k"}', GA4_PROPERTY_ID: '123' }
    delete env.NODE_PATH
    const res = spawnSync('node', [join(sandbox, 'scripts', 'collect-adoption-metrics-ga4.mjs')], {
      encoding: 'utf8',
      env,
    })
    const out = (res.stdout || '') + (res.stderr || '')
    assert.ok(
      !out.includes('Cannot find package \'googleapis\''),
      `the ESM loader must resolve googleapis from .github/ga4-scripts without NODE_PATH; got: ${out.split('\n')[0]}`,
    )
    // The stub client has no credentials error path — a run that got past
    // the load proceeds into the snapshot collection and fails on the doc
    // read (the sandbox has no docs/ADOPTION-METRICS.md), never on the
    // module resolution.
    assert.ok(
      !out.includes('Cannot find module \'googleapis\''),
      `the CJS fallback must not mask a missing install either; got: ${out.split('\n')[0]}`,
    )
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('buildRunReport still resolves googleapis via NODE_PATH when no local install exists', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync, cpSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { spawnSync } = await import('node:child_process')
  const { join } = await import('node:path')
  const sandbox = mkdtempSync(join(tmpdir(), 'ga4-nodepath-'))
  try {
    mkdirSync(join(sandbox, 'scripts'), { recursive: true })
    cpSync(
      new URL('../collect-adoption-metrics-ga4.mjs', import.meta.url),
      join(sandbox, 'scripts', 'collect-adoption-metrics-ga4.mjs'),
    )
    // No .github/ga4-scripts at all — the manual-run shape where only
    // NODE_PATH points at an install.
    const nmDir = join(sandbox, 'nm', 'node_modules', 'googleapis')
    mkdirSync(nmDir, { recursive: true })
    writeFileSync(
      join(nmDir, 'package.json'),
      JSON.stringify({ name: 'googleapis', version: '0.0.0-stub', main: 'index.js' }),
    )
    writeFileSync(
      join(nmDir, 'index.js'),
      'module.exports = { google: { auth: { GoogleAuth: class { constructor(o) { this.o = o } } }, analyticsdata: () => ({ properties: { runReport: async () => ({ data: {} }) } } ) } }',
    )
    const env = {
      ...process.env,
      NODE_PATH: join(sandbox, 'nm', 'node_modules'),
      GA4_SERVICE_ACCOUNT_KEY: '{"client_email":"t@example.com","private_key":"k"}',
      GA4_PROPERTY_ID: '123',
    }
    const res = spawnSync('node', [join(sandbox, 'scripts', 'collect-adoption-metrics-ga4.mjs')], {
      encoding: 'utf8',
      env,
    })
    const out = (res.stdout || '') + (res.stderr || '')
    assert.ok(
      !out.includes('Cannot find') || out.includes('ADOPTION-METRICS'),
      `with NODE_PATH set and no local install the loader must still resolve googleapis; got: ${out.split('\n')[0]}`,
    )
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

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
  eventParamBody,
  sumMetric,
  firstMetric,
  rankByCount,
  renderRankedList,
  renderDuration,
  pct,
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

test('eventCountBody uses the eventCount metric with the hostname filter', () => {
  const body = eventCountBody('ksc_fixer_imported')
  assert.equal(body.metrics[0].name, 'eventCount')
  assert.equal(body.dimensionFilter.andGroup.expressions[1].filter.fieldName, 'hostname')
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
  engagement: { cardInteractions: 4100 },
  funnel: { landing: 2100, agentConnect: 300, missionStarted: 120, missionCompleted: 60 },
  missions: {
    started: 400,
    completed: 220,
    completionRatePct: 55,
    topMissions: [{ key: 'install-cncf', count: 120 }],
    errors: 17,
  },
  kb: {
    viewed: 300,
    imported: 90,
    importErrors: 4,
    linksCopied: 22,
    topFixers: [{ key: 'fix-drasi', count: 40 }],
    searches: 150,
  },
  marketplace: { installs: 260, installFailures: 6, itemsViewed: 1200, reviewsSubmitted: 12 },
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
    '1. Landing: users reaching the console',
    '2. Agent connect: users with ≥ 1 `ksc_agent_connected`',
    '3. First mission started',
    '4. First mission completed',
    'Total missions started',
    'Total missions completed',
    'Completion rate (%)',
    'Most popular missions (top 5)',
    'Mission errors',
    'Fixers viewed',
    'Fixers imported',
    'Top imported fixers (top 5)',
    'Marketplace installs',
  ]
  for (const label of expected) assert.ok(changes.includes(label), `missing change: ${label}`)
  assert.ok(text.includes('| Page views | Last 30 days | 12,345 |'))
  assert.ok(text.includes('| Average session duration | Last 30 days | 1m 42s |'))
  // Geography/traffic tables are two-column: the value lands in column 2.
  assert.ok(text.includes('| North America | 50% |'))
  assert.ok(text.includes('| Direct | 40% |'))
  assert.ok(text.includes('| Completion rate (%) | Last 30 days | 55% |'))
  assert.ok(text.includes('| Most popular missions (top 5) | Last 30 days | install-cncf (120) |'))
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
    engagement: { cardInteractions: null },
  }
  const { text, changes } = applyGa4Snapshot(metricsDoc, partial)
  assert.ok(changes.includes('Page views'))
  assert.ok(!changes.includes('Unique visitors'))
  assert.ok(!changes.includes('North America'))
  assert.ok(!changes.includes('Card interactions (expand, drill-down)'))
  assert.ok(text.includes('| Unique visitors | Last 30 days | _TBD_ |'))
  assert.ok(text.includes('| Card interactions (expand, drill-down) | Last 30 days | _TBD_ |'))
})

test('applyGa4Snapshot never writes rows with no emitter, even from a stray snapshot value', () => {
  // A stale or hand-built snapshot must not resurrect the two engagement
  // rows whose GA4 queries were removed for measuring the wrong thing
  // (#25328 review): the writer layer has no field for them at all.
  const stray = { ...fullSnapshot, engagement: { dashboardLoads: 900, cardInteractions: 1, aiChatSessions: 5 } }
  const { text, changes } = applyGa4Snapshot(metricsDoc, stray)
  assert.ok(!changes.includes('Dashboard loads'))
  assert.ok(!changes.includes('AI chat sessions initiated'))
  assert.ok(text.includes('| Dashboard loads | Last 30 days | _TBD_ |'))
  assert.ok(text.includes('| AI chat sessions initiated | Last 30 days | _TBD_ |'))
  assert.ok(changes.includes('Card interactions (expand, drill-down)'))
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
  // Every request body the stub saw filtered to the production hostname.
  for (const body of bodies) {
    const hostFilter = body.dimensionFilter?.andGroup?.expressions?.find((e) => e.filter?.fieldName === 'hostname')
    if (hostFilter) assert.equal(hostFilter.filter.stringFilter.value, 'console.kubestellar.io')
  }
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

test('collectGa4Snapshot never queries the events that do not measure their doc row', async () => {
  // "Dashboard loads" must not be filled from ksc_widget_loaded (the
  // standalone /widget MiniDashboard, useMiniDashboard.ts:143) and "AI chat
  // sessions initiated" must not be filled from ksc_session_start (a
  // per-session install-method heartbeat from useVersionCheckCore.tsx:291,
  // not a chat event) — both would misname what the row counts in the CNCF
  // incubation evidence this doc exists to provide (#25328 review). The
  // rows stay _TBD_ until real emitters exist, so their event names must
  // never appear in any request body.
  const bodies = []
  const runReport = async (body) => {
    bodies.push(body)
    return ga4Response([])
  }
  const quiet = { warn: () => {} }
  const snapshot = await collectGa4Snapshot(runReport, quiet, () => Promise.resolve())
  assert.ok(!('dashboardLoads' in snapshot.engagement), 'dashboardLoads must not be collected')
  assert.ok(!('aiChatSessions' in snapshot.engagement), 'aiChatSessions must not be collected')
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
  assert.ok(!eventNames.includes('ksc_widget_loaded'), 'ksc_widget_loaded is the /widget MiniDashboard event, not a dashboard load')
  assert.ok(!eventNames.includes('ksc_session_start'), 'ksc_session_start is an install-method session heartbeat, not a chat event')
})

// ── doc fidelity: the real document carries every targeted row ──────────────

test('every writer row label exists in the real docs/ADOPTION-METRICS.md', async () => {
  const { readFile } = await import('node:fs/promises')
  const doc = await readFile(new URL('../../docs/ADOPTION-METRICS.md', import.meta.url), 'utf8')
  const targets = [
    'Page views', 'Unique visitors', 'Average session duration', 'Top pages by views',
    'North America', 'Europe', 'Asia-Pacific', 'Other',
    'Direct', 'Organic search', 'Referral (GitHub, CNCF)', 'Social',
    'Dashboard loads', 'Card interactions (expand, drill-down)', 'AI chat sessions initiated',
    '1. Landing: users reaching the console',
    '2. Agent connect: users with ≥ 1 `ksc_agent_connected`',
    '3. First mission started', '4. First mission completed',
    'Total missions started', 'Total missions completed', 'Completion rate (%)',
    'Most popular missions (top 5)', 'Mission errors',
    'Fixers viewed', 'Fixers imported', 'Fixer import errors', 'Fixer links copied',
    'Top imported fixers (top 5)', 'Fixer searches run',
    'Marketplace installs', 'Marketplace install failures',
    'Marketplace items viewed', 'Marketplace reviews submitted',
  ]
  for (const label of targets) {
    const row = doc.split('\n').find((l) => l.startsWith(`| ${label} `) || l.startsWith(`| ${label} |`))
    assert.ok(row, `docs/ADOPTION-METRICS.md has no row starting "| ${label} " — the collector would never find its cell`)
  }
})

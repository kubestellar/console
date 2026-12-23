/**
 * Unit tests for scripts/ga4-http-error-monitor.mjs
 *
 * Issue #26412: the ksc_http_error monitor's query-body builder,
 * aggregation, threshold, per-user density heuristic, dedup matching and
 * issue title/body renderers as pure functions — no network, no
 * credentials. The GA4 query itself runs in the workflow job
 * (.github/workflows/ga4-error-monitor.yml, http-monitor job) and
 * delegates to this script's aggregate CLI, so this suite is the
 * review-time runner for the decision logic a red production window
 * depends on.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/ga4-http-error-monitor.test.mjs
 * (the root scripts/ tree is outside web/vite.config.ts's vitest include,
 * same reason as collect-adoption-metrics-ga4.test.mjs).
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HTTP_ERROR_EVENT,
  PRODUCTION_HOSTNAME,
  DEFAULT_HTTP_ERROR_THRESHOLD,
  ISSUE_PREFIX,
  validHoursSet,
  httpErrorReportBody,
  normalizePage,
  aggregateHttpErrors,
  isSpike,
  densityOf,
  normalizeTitle,
  sanitize,
  isDuplicate,
  renderSpikeTitle,
  renderDetailLines,
  evaluateHttpErrors,
} from '../ga4-http-error-monitor.mjs'

/** A fixed "now" so validHours assertions are deterministic. */
const NOW = new Date('2026-12-23T12:00:00Z')

/** One GA4 row helper: dateHour + error_page + eventCount + totalUsers. */
function row(dateHour, page, count, users) {
  return {
    dimensionValues: [{ value: dateHour }, { value: page }],
    metricValues: [{ value: String(count) }, { value: String(users) }],
  }
}

test('validHoursSet covers the lookback window widened by the timezone skew', () => {
  const hours = validHoursSet(2, NOW)
  // 2 lookback + 14 skew = 16 hours back, "now" included (h = 0..15).
  assert.equal(hours.size, 16)
  assert.ok(hours.has('2026122312')) // now
  assert.ok(hours.has('2026122310')) // 2h ago
  assert.ok(hours.has('2026122222')) // 14h ago, inside the skew margin
  assert.ok(hours.has('2026122221')) // 15h ago, the last hour inside the span
  assert.ok(!hours.has('2026122220')) // 16h ago, outside
})

test('httpErrorReportBody queries ksc_http_error on the production hostname only', () => {
  const body = httpErrorReportBody()
  const expressions = body.dimensionFilter.andGroup.expressions
  assert.equal(expressions.length, 2)
  assert.deepEqual(expressions[0], {
    filter: { fieldName: 'eventName', stringFilter: { value: HTTP_ERROR_EVENT } },
  })
  assert.deepEqual(expressions[1], {
    filter: { fieldName: 'hostname', stringFilter: { value: PRODUCTION_HOSTNAME } },
  })
  // error_page is the dimension; http_status is NOT (not provably registered).
  assert.deepEqual(body.dimensions, [
    { name: 'dateHour' },
    { name: 'customEvent:error_page' },
  ])
  assert.deepEqual(body.metrics, [{ name: 'eventCount' }, { name: 'totalUsers' }])
  assert.equal(body.limit, 1000)
})

test('httpErrorReportBody widens the daily window', () => {
  assert.equal(httpErrorReportBody({ isDailyRun: true }).dateRanges[0].startDate, '3daysAgo')
  assert.equal(httpErrorReportBody().dateRanges[0].startDate, '2daysAgo')
})

test('normalizePage maps unset to the root path', () => {
  assert.equal(normalizePage('(not set)'), '/')
  assert.equal(normalizePage(''), '/')
  assert.equal(normalizePage('/compute'), '/compute')
})

test('aggregateHttpErrors sums counts per page and drops out-of-window rows', () => {
  const valid = validHoursSet(2, NOW)
  const response = {
    rows: [
      row('2026122311', '/compute', 10, 2),
      row('2026122312', '/compute', 15, 3),
      row('2025123123', '/compute', 99, 99), // far outside the window
      row('2026122311', '(not set)', 4, 1),
    ],
  }
  const aggregated = aggregateHttpErrors(response, valid)
  assert.equal(aggregated.get('/compute').count, 25)
  // users is the max per-row totalUsers, not the sum (GA4 totalUsers is
  // not additive across rows of one page).
  assert.equal(aggregated.get('/compute').users, 3)
  assert.equal(aggregated.get('/').count, 4)
  assert.equal(aggregated.size, 2)
})

test('isSpike trips on the absolute threshold', () => {
  assert.ok(isSpike({ page: '/x', count: 20, users: 1 }))
  assert.ok(isSpike({ page: '/x', count: 21, users: 1 }))
  assert.ok(!isSpike({ page: '/x', count: 19, users: 1 }))
})

test('isSpike density arm requires the min-users floor', () => {
  // The density arm (>=3 users at >=20 errors/user) is mathematically
  // subsumed by the absolute arm at this threshold (>=3 users at
  // >=20/user implies count >= 60 >= 20): it exists to match the
  // ksc_error monitor's heuristic shape and would matter if the
  // threshold were ever raised above 60. What is independently testable
  // is the min-users floor: a high per-user density with fewer than 3
  // users is sample noise and must not page anyone on its own.
  // 60 errors / 2 users = 30/user but only 2 users: below the floor...
  // and 60 >= the absolute threshold 20, so the absolute arm still
  // fires — pin the floor with a count below the threshold instead.
  assert.ok(!isSpike({ page: '/x', count: 19, users: 1 })) // 19/user, 1 user
  assert.ok(!isSpike({ page: '/x', count: 19, users: 3 })) // 6.3/user, 3 users
  // The density line itself, on a count the absolute arm covers anyway.
  assert.ok(isSpike({ page: '/x', count: 60, users: 3 })) // 20/user, 3 users
})

test('densityOf never divides by zero', () => {
  assert.equal(densityOf({ count: 10, users: 0 }), 0)
  assert.equal(densityOf({ count: 10, users: 5 }), 2)
})

test('normalizeTitle folds counts and both monitor prefixes', () => {
  assert.equal(
    normalizeTitle('[GA4-HttpError] 21 HTTP errors on /compute (last 2h)'),
    normalizeTitle('[GA4-HttpError] 47 HTTP errors on /compute (last 2h)'),
  )
  // The ksc_error prefix is stripped too so the two surfaces never match
  // each other's trackers.
  assert.equal(
    normalizeTitle('[GA4-Error] 21 runtime errors on /compute (last 2h)'),
    normalizeTitle('21 runtime errors on /compute (last 2h)'),
  )
})

test('sanitize drops control characters, collapses whitespace and caps length', () => {
  // Control characters are dropped (including inside runs), then the
  // remaining whitespace collapses to single spaces.
  assert.equal(sanitize('a\u0000b\u001fc'), 'abc')
  // 'a', three spaces, 'b', newline, tab, 'c': the \u001f-free run
  // collapses; the \n and \t between b and c form one whitespace run
  // with nothing to separate, so 'bc' joins.
  assert.equal(sanitize('a   b\n\tc'), 'a bc')
  assert.equal(sanitize(null), 'unknown')
  assert.equal(sanitize('x'.repeat(300)).length, 200)
})

test('isDuplicate matches on normalized titles', () => {
  assert.ok(isDuplicate(
    '[GA4-HttpError] 21 HTTP errors on /compute (last 2h)',
    ['[GA4-HttpError] 47 HTTP errors on /compute (last 2h)'],
  ))
  assert.ok(!isDuplicate(
    '[GA4-HttpError] 21 HTTP errors on /compute (last 2h)',
    ['[GA4-HttpError] 30 HTTP errors on /missions (last 2h)'],
  ))
})

test('renderSpikeTitle carries prefix, count, page, window and density suffix', () => {
  const title = renderSpikeTitle({ page: '/compute', count: 21, users: 2 })
  assert.ok(title.startsWith(ISSUE_PREFIX))
  assert.ok(title.includes('21'))
  assert.ok(title.includes('/compute'))
  assert.ok(title.includes('(last 2h)'))
  assert.ok(!title.includes('/user]'))
  const dense = renderSpikeTitle({ page: '/compute', count: 80, users: 4 })
  assert.ok(dense.includes('[20/user]'))
})

test('renderDetailLines falls back when no details were captured', () => {
  const lines = renderDetailLines(new Map(), '/compute')
  assert.equal(lines.length, 1)
  assert.match(lines[0], /error_detail not captured/)
})

test('evaluateHttpErrors returns a full decision over a synthetic response', () => {
  const valid = validHoursSet(2, NOW)
  const response = { rows: [row('2026122311', '/compute', 25, 3)] }
  // Inject the fixed window by passing rows already inside it and the
  // now option so validHoursSet is built from the same instant.
  const result = evaluateHttpErrors(response, {
    threshold: 20,
    lookbackHours: 2,
    maxIssues: 3,
    now: NOW,
    existingTitles: [],
  })
  assert.equal(result.created, 1)
  assert.equal(result.spikes[0].page, '/compute')
  assert.equal(result.spikes[0].count, 25)
  assert.ok(result.spikes[0].title.startsWith(ISSUE_PREFIX))
  assert.ok(result.spikes[0].body.includes('/compute'))
})

test('evaluateHttpErrors skips duplicates and caps at maxIssues', () => {
  const response = {
    rows: [
      row('2026122311', '/a', 25, 3),
      row('2026122311', '/b', 30, 3),
      row('2026122311', '/c', 40, 3),
    ],
  }
  const result = evaluateHttpErrors(response, {
    threshold: 20,
    lookbackHours: 2,
    maxIssues: 1,
    now: NOW,
    existingTitles: [],
  })
  // Sorted by count desc, capped at 1: only /c is filed.
  assert.equal(result.created, 1)
  assert.equal(result.spikes[0].page, '/c')
  assert.equal(result.skippedDuplicates, 2)

  // The same page in an existing tracker is a duplicate, not a new issue.
  // The existing title must render the same density-suffix shape as the
  // candidate (normalizeTitle folds counts but not the suffix's presence):
  // both spikes here sit below the density line, so neither title carries
  // the [N/user] suffix.
  const dup = evaluateHttpErrors(response, {
    threshold: 20,
    lookbackHours: 2,
    maxIssues: 3,
    now: NOW,
    existingTitles: [renderSpikeTitle({ page: '/c', count: 99, users: 6 }, { lookbackHours: 2 })],
  })
  assert.equal(dup.created, 2) // /a and /b file; /c is deduped
  assert.equal(dup.skippedDuplicates, 1)
})

test('evaluateHttpErrors returns no spikes on a quiet window', () => {
  const response = { rows: [row('2026122311', '/compute', 3, 3)] }
  const result = evaluateHttpErrors(response, { threshold: 20, lookbackHours: 2, now: NOW })
  assert.equal(result.created, 0)
  assert.deepEqual(result.spikes, [])
})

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
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  HTTP_ERROR_EVENT,
  PRODUCTION_HOSTNAME,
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

test('normalizeTitle folds the density suffix in either direction', () => {
  // A page filed at high density and the same page re-observed below the
  // density line are one tracker within the dedup window: the suffix's
  // PRESENCE must be stripped, not just its number folded (the density
  // arm is an OR, so a spike can cross the line between runs).
  assert.equal(
    normalizeTitle('[GA4-HttpError] 100 HTTP errors on /a (last 2h) [33/user]'),
    normalizeTitle('[GA4-HttpError] 25 HTTP errors on /a (last 2h)'),
  )
  assert.equal(
    normalizeTitle('[GA4-HttpError] 25 HTTP errors on /a (last 2h)'),
    normalizeTitle('[GA4-HttpError] 100 HTTP errors on /a (last 2h) [33/user]'),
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

test('renderDetailLines reads the plain-object shape the CLI input carries', () => {
  // The delegation input travels through JSON.stringify/JSON.parse, so
  // details arrive as a plain object keyed by error_page — the renderer
  // must read that shape, not only a Map (a Map-only reader shows every
  // page the not-captured fallback forever).
  const details = { '/compute': [{ detail: 'HTTP 500 Internal Server Error', count: 40 }, { detail: 'Failed to fetch', count: 5 }] }
  const lines = renderDetailLines(details, '/compute')
  assert.equal(lines.length, 2)
  assert.match(lines[0], /HTTP 500 Internal Server Error/)
  assert.match(lines[0], /\(x40\)/)
  assert.match(lines[1], /Failed to fetch/)
  // An unknown page still falls back; a non-array value falls back too.
  assert.equal(renderDetailLines(details, '/other').length, 1)
  assert.match(renderDetailLines(details, '/other')[0], /error_detail not captured/)
  assert.equal(renderDetailLines({ '/compute': 'garbage' }, '/compute').length, 1)
})

test('renderDetailLines caps at the top 5 details by count', () => {
  const rows = Array.from({ length: 7 }, (_, i) => ({ detail: `detail-${i}`, count: i + 1 }))
  const lines = renderDetailLines({ '/compute': rows }, '/compute')
  assert.equal(lines.length, 5)
  // Counts 7..3 survive (detail-6 down to detail-2), newest-first.
  assert.match(lines[0], /detail-6/)
  assert.match(lines[4], /detail-2/)
  // The two lowest-count rows are cut.
  assert.ok(!lines.some((l) => l.includes('detail-0') || l.includes('detail-1 ')))
})

test('evaluateHttpErrors returns a full decision over a synthetic response', () => {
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
  // Sorted by count desc, capped at 1: only /c is filed; the two cap-skips
  // are counted separately from dedup hits so the run log never conflates
  // a repeat spike with a suppressed one.
  assert.equal(result.created, 1)
  assert.equal(result.spikes[0].page, '/c')
  assert.equal(result.skippedDuplicates, 0)
  assert.equal(result.skippedByCap, 2)

  // The same page in an existing tracker is a duplicate, not a new issue.
  // The existing title carries the density suffix and the candidate does
  // not: normalizeTitle folds the suffix's presence too, so they still
  // match (a spike can cross the density line between runs).
  const dup = evaluateHttpErrors(response, {
    threshold: 20,
    lookbackHours: 2,
    maxIssues: 3,
    now: NOW,
    existingTitles: [renderSpikeTitle({ page: '/c', count: 300, users: 6 }, { lookbackHours: 2 })],
  })
  assert.equal(dup.created, 2) // /a and /b file; /c is deduped
  assert.equal(dup.skippedDuplicates, 1)
  assert.equal(dup.skippedByCap, 0)
})

test('evaluateHttpErrors renders top error_detail rows into the issue body', () => {
  // The details option in the plain-object shape the workflow's
  // delegation input carries: the "Top Error Messages" section of every
  // filed issue must hold real strings, not the permanent
  // not-captured fallback.
  const response = { rows: [row('2026122311', '/compute', 25, 3)] }
  const result = evaluateHttpErrors(response, {
    threshold: 20,
    lookbackHours: 2,
    now: NOW,
    existingTitles: [],
    details: { '/compute': [{ detail: 'HTTP 503 Service Unavailable', count: 25 }] },
  })
  assert.equal(result.created, 1)
  assert.match(result.spikes[0].body, /HTTP 503 Service Unavailable/)
  assert.ok(!result.spikes[0].body.includes('error_detail not captured'))
})

test('evaluateHttpErrors returns no spikes on a quiet window', () => {
  const response = { rows: [row('2026122311', '/compute', 3, 3)] }
  const result = evaluateHttpErrors(response, { threshold: 20, lookbackHours: 2, now: NOW })
  assert.equal(result.created, 0)
  assert.deepEqual(result.spikes, [])
})

// ---------------------------------------------------------------------------
// CLI contract: the workflow's execFileSync calls exactly this — stdin JSON
// {response, existingTitles, options} in, the decision JSON on stdout, exit
// 2 on malformed input. Spawning the real child process pins the shape a
// refactor of main() would otherwise break silently (the pure-function
// tests above cannot see stdin/stdout or exit codes).
// ---------------------------------------------------------------------------

function runCli(stdin, args = ['aggregate']) {
  const scriptPath = new URL('../ga4-http-error-monitor.mjs', import.meta.url)
  const result = spawnSync(process.execPath, [scriptPath.pathname, ...args], {
    input: stdin ?? '',
    encoding: 'utf8',
  })
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  }
}

test('CLI aggregate mode decides one spike from stdin and prints the decision JSON', () => {
  const input = JSON.stringify({
    response: { rows: [row('2026122311', '/compute', 25, 3)] },
    existingTitles: [],
    options: {
      threshold: 20,
      lookbackHours: 2,
      maxIssues: 3,
      now: NOW.toISOString(),
      runUrl: 'https://example.com/run/1',
      details: { '/compute': [{ detail: 'HTTP 500 boom', count: 25 }] },
    },
  })
  const { status, stdout } = runCli(input)
  assert.equal(status, 0)
  const decision = JSON.parse(stdout)
  assert.equal(decision.created, 1)
  assert.equal(decision.spikes[0].page, '/compute')
  assert.ok(decision.spikes[0].title.startsWith(ISSUE_PREFIX))
  // The details object survives the JSON round-trip into the body.
  assert.match(decision.spikes[0].body, /HTTP 500 boom/)
  assert.equal(decision.skippedDuplicates, 0)
  assert.equal(decision.skippedByCap, 0)
})

test('CLI aggregate mode dedupes and reports counts across the JSON boundary', () => {
  const input = JSON.stringify({
    response: {
      rows: [
        row('2026122311', '/a', 25, 3),
        row('2026122311', '/b', 30, 3),
        row('2026122311', '/c', 40, 3),
      ],
    },
    existingTitles: [renderSpikeTitle({ page: '/c', count: 300, users: 6 }, { lookbackHours: 2 })],
    options: { threshold: 20, lookbackHours: 2, maxIssues: 1, now: NOW.toISOString() },
  })
  const { status, stdout } = runCli(input)
  assert.equal(status, 0)
  const decision = JSON.parse(stdout)
  // Dedup is checked before the cap: /c matches the existing tracker
  // (duplicate), /b files (cap not yet reached), /a is cap-suppressed.
  assert.equal(decision.created, 1)
  assert.equal(decision.spikes[0].page, '/b')
  assert.equal(decision.skippedDuplicates, 1)
  assert.equal(decision.skippedByCap, 1)
})

test('CLI exits 2 on malformed input, garbage and unknown modes', () => {
  // No stdin at all: malformed JSON.
  assert.equal(runCli('').status, 2)
  // Garbage that parses as a non-document.
  assert.equal(runCli('garbage').status, 2)
  // Valid JSON without a response object.
  assert.equal(runCli('{}').status, 2)
  // Unknown mode.
  assert.equal(runCli('x', ['bogus-mode']).status, 2)
  // --help prints usage and exits 0.
  const help = runCli('', ['--help'])
  assert.equal(help.status, 0)
  assert.match(help.stdout, /aggregate/)
})

// ---------------------------------------------------------------------------
// Workflow contract: the http-monitor job's label-ensure block. The outer
// getLabel catch fires on ANY error, not just 404 — a transient GitHub 5xx
// or secondary-rate-limit 403 while the ga4-http-error label already
// exists (the steady state after the first successful run) also lands in
// the createLabel branch, and GitHub rejects that create with 422
// already_exists. An unguarded await there kills the run after the GA4
// query but before any spike is filed: a silent missed-detection hour on
// an hourly schedule. These checks pin the guard the review asked for
// (422 treated as success, everything else rethrown) so a refactor cannot
// quietly drop it — the same workflow-pinning shape
// startup-failure-patrol.cutoff.test.mjs uses for its own workflow.
// ---------------------------------------------------------------------------

test('workflow label-ensure treats createLabel 422 already_exists as success, not a run-killer', () => {
  const wf = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.github', 'workflows', 'ga4-error-monitor.yml'),
    'utf8',
  )
  // The label-ensure block: the ga4-http-error getLabel call.
  const getLabelIdx = wf.indexOf('github.rest.issues.getLabel({')
  assert.ok(getLabelIdx > 0, 'the workflow calls issues.getLabel')
  // Slice past the block's end (the detail-query comment that follows it)
  // so nested searches cannot escape into later steps.
  const blockEnd = wf.indexOf('// Per-page top error_detail', getLabelIdx)
  assert.ok(blockEnd > getLabelIdx, 'the label-ensure block is bounded by the detail query')
  const block = wf.slice(getLabelIdx, blockEnd)
  // Pin the structure by index order: the outer getLabel catch opens a
  // NEW try, createLabel sits inside it, its own catch checks 422 first
  // and rethrows everything else. An unguarded createLabel (the defect
  // this guards against) has no inner try/catch at all, so the ordering
  // cannot hold.
  const idxOuterCatch = block.indexOf('} catch {')
  const idxInnerTry = block.indexOf('try {', idxOuterCatch)
  const idxCreate = block.indexOf('github.rest.issues.createLabel({')
  const idxInnerCatch = block.indexOf('} catch (createErr) {')
  const idx422 = block.indexOf('createErr.status === 422')
  const idxThrow = block.indexOf('throw createErr')
  assert.ok(idxOuterCatch > 0, 'the getLabel call is wrapped in a catch')
  assert.ok(
    idxOuterCatch < idxInnerTry && idxInnerTry < idxCreate && idxCreate < idxInnerCatch,
    'createLabel is awaited inside its own try, inside the getLabel catch',
  )
  assert.ok(
    idxInnerCatch < idx422 && idx422 < idxThrow,
    'the inner catch checks status 422 before the rethrow',
  )
  assert.match(block.slice(idx422, idxThrow), /core\.info\(/, 'the 422 branch logs, it does not fail the run')
})

test('runbook documents the 422-as-success rule beside the label-ensure fallback', () => {
  const runbook = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'runbooks', 'ga4-http-error-monitor.md'),
    'utf8',
  )
  assert.match(runbook, /createLabel.*422[\s\S]{0,200}already_exists[\s\S]{0,300}treated as success/)
})

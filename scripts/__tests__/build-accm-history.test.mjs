/**
 * Unit tests for scripts/build-accm-history.mjs
 *
 * Issue #25343: the daily ACCM-history build produced all-zero CI pass
 * rates for the chart's entire life because fetchCIWorkflowRuns read only
 * page 1 of the repository's workflow list. GitHub's default page size for
 * that endpoint is 30 and the repo holds 114 workflows, so neither
 * "Coverage Suite" nor "Nightly Compliance & Perf" was ever in the page
 * the script fetched; the lookup returned [], the run stayed green, and
 * the public gist recorded rate 0 for all 47 weeks.
 *
 * These tests pin the fix and the surrounding contract:
 *   1. findWorkflowByName paginates: a name on page 2 of a >100-workflow
 *      list is found (the exact #25343 shape), and a name only in the
 *      default 30-entry first page is found too.
 *   2. A name on no page resolves to null (missing workflows must be
 *      distinguishable from "found with zero runs").
 *   3. The lookup stops after the first short page instead of paging
 *      forever, and never fetches more pages than the cap.
 *   4. The list URL asks for per_page=100 with an explicit page number —
 *      the regression is exactly "no per_page and no page".
 *   5. aggregateCIPassRates computes the weekly rate from run
 *      conclusions, and produces rate 0 only for weeks with no runs —
 *      so an all-zero output is detectable, not normal.
 *   6. aggregateWeeklyActivity / aggregateContributorGrowth /
 *      isAIContribution basics (the output shape the gist consumer and
 *      web/public/analytics.js read).
 *   7. Importing the module does NOT run main() (the direct-invocation
 *      guard) and does not require a token — without the guard this
 *      suite could not exist at all.
 *   8. ghFetch retries transient 5xx server errors (500/502/503/504)
 *      with a bounded attempt count, and still throws on a client error
 *      (4xx other than 403) — the 502 that killed the daily run (#25421)
 *      must not fail the whole rebuild, while genuine errors still fail
 *      fast.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/build-accm-history.test.mjs
 * The root scripts/ tree is outside web/vite.config.ts's vitest include,
 * so vitest cannot collect it (see pre-merge-gate.yml "Repo scripts unit
 * tests"); node --test needs no web/ install.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  findWorkflowByName,
  aggregateCIPassRates,
  aggregateWeeklyActivity,
  aggregateContributorGrowth,
  isAIContribution,
  isoWeek,
  weeksBetween,
  dateSlices,
  ghFetch,
  _setServerErrorBackoffForTests,
} from '../build-accm-history.mjs'

// ---------------------------------------------------------------------------
// Synthetic workflow list fixtures
// ---------------------------------------------------------------------------

const WORKFLOW_LIST_PER_PAGE = 100

/** A list page of `count` filler workflows; page 2 carries the CI names. */
function makeWorkflowsPage(count, extra = []) {
  const filler = Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: `Workflow ${i + 1}`,
    path: `.github/workflows/filler-${i + 1}.yml`,
  }))
  return { total_count: 114, workflows: [...filler, ...extra] }
}

const coverageSuite = { id: 254860145, name: 'Coverage Suite', path: '.github/workflows/coverage-gate.yml' }
const nightlyCompliance = { id: 987654321, name: 'Nightly Compliance & Perf', path: '.github/workflows/nightly-compliance.yml' }

/** Stub fetcher serving the #25343 shape: 114 workflows, CI names on page 2. */
function stubTwoPageList() {
  const calls = []
  const pages = [
    makeWorkflowsPage(100),
    makeWorkflowsPage(13, [coverageSuite, nightlyCompliance]),
  ]
  const fetchJson = async (url) => {
    calls.push(url)
    const page = Number(new URL(url, 'https://api.github.com').searchParams.get('page') || '1')
    return pages[page - 1] ?? { total_count: 114, workflows: [] }
  }
  return { fetchJson, calls }
}

// ---------------------------------------------------------------------------
// 1-4. findWorkflowByName (the #25343 fix)
// ---------------------------------------------------------------------------

test('findWorkflowByName finds a workflow that sits on page 2 of the list (the #25343 shape)', async () => {
  const { fetchJson, calls } = stubTwoPageList()
  const wf = await findWorkflowByName('Coverage Suite', fetchJson)
  assert.equal(wf?.id, coverageSuite.id)
  assert.equal(calls.length, 2, 'must fetch page 2 when page 1 is full and has no match')
})

test('findWorkflowByName finds a workflow in the default 30-entry first page', async () => {
  const firstPage = makeWorkflowsPage(29, [nightlyCompliance])
  const calls = []
  const fetchJson = async () => {
    calls.push('page1')
    return firstPage
  }
  const wf = await findWorkflowByName('Nightly Compliance & Perf', fetchJson)
  assert.equal(wf?.name, 'Nightly Compliance & Perf')
  assert.equal(calls.length, 1, 'a short first page is the last page: no second fetch')
})

test('findWorkflowByName matches case-insensitively', async () => {
  const { fetchJson } = stubTwoPageList()
  const wf = await findWorkflowByName('coverage suite', fetchJson)
  assert.equal(wf?.id, coverageSuite.id)
})

test('findWorkflowByName returns null when the name is on no page', async () => {
  const { fetchJson } = stubTwoPageList()
  const wf = await findWorkflowByName('Renamed Away Workflow', fetchJson)
  assert.equal(wf, null)
})

test('findWorkflowByName stops at the first short page instead of paging to the cap', async () => {
  let calls = 0
  const fetchJson = async () => {
    calls++
    return makeWorkflowsPage(42) // short page: fewer than 100 entries, no match
  }
  const wf = await findWorkflowByName('Coverage Suite', fetchJson)
  assert.equal(wf, null)
  assert.equal(calls, 1, 'a short page ends the scan even without a match')
})

test('findWorkflowByName never exceeds the page cap on a pathological always-full list', async () => {
  let calls = 0
  const fetchJson = async () => {
    calls++
    return makeWorkflowsPage(100) // always full, never matches
  }
  const wf = await findWorkflowByName('Coverage Suite', fetchJson)
  assert.equal(wf, null)
  assert.ok(calls <= 10, `page cap must bound the scan (made ${calls} calls)`)
})

test('findWorkflowByName requests an explicit per_page and page number (regression: page 1 only, default size 30)', async () => {
  const { fetchJson, calls } = stubTwoPageList()
  await findWorkflowByName('Coverage Suite', fetchJson)
  assert.ok(calls.length >= 1)
  for (const url of calls) {
    const params = new URL(url, 'https://api.github.com').searchParams
    assert.equal(params.get('per_page'), String(WORKFLOW_LIST_PER_PAGE),
      'the lookup must ask for the large page size, not GitHub\'s 30-entry default')
    assert.ok(params.has('page'), 'the lookup must pass an explicit page number')
  }
})

// ---------------------------------------------------------------------------
// 5. aggregateCIPassRates (the output that was silently all-zero)
// ---------------------------------------------------------------------------

const W1 = '2026-W44'
const W2 = '2026-W45'

test('aggregateCIPassRates computes the weekly pass rate from run conclusions', () => {
  const runs = [
    { created_at: '2026-10-29T00:00:00Z', conclusion: 'success', status: 'completed' }, // W44
    { created_at: '2026-10-30T00:00:00Z', conclusion: 'failure', status: 'completed' }, // W44
    { created_at: '2026-10-31T00:00:00Z', conclusion: 'success', status: 'completed' }, // W44
    { created_at: '2026-11-04T00:00:00Z', conclusion: 'success', status: 'completed' }, // W45
  ]
  const out = aggregateCIPassRates(runs, [], [W1, W2])
  assert.equal(out[0].coverage.total, 3)
  assert.equal(out[0].coverage.passed, 2)
  assert.equal(out[0].coverage.rate, 67)
  assert.equal(out[1].coverage.total, 1)
  assert.equal(out[1].coverage.rate, 100)
  assert.equal(out[0].nightly.total, 0)
})

test('aggregateCIPassRates reports rate 0 for weeks with no runs (the detectable all-zero signature)', () => {
  const out = aggregateCIPassRates([], [], [W1, W2])
  for (const week of out) {
    assert.equal(week.coverage.total, 0)
    assert.equal(week.coverage.rate, 0)
    assert.equal(week.nightly.total, 0)
  }
})

test('aggregateCIPassRates ignores runs outside the week list', () => {
  const runs = [{ created_at: '2025-01-01T00:00:00Z', conclusion: 'success', status: 'completed' }]
  const out = aggregateCIPassRates(runs, [], [W1])
  assert.equal(out[0].coverage.total, 0)
})

// ---------------------------------------------------------------------------
// 6. weekly activity, contributor growth, AI classification
// ---------------------------------------------------------------------------

function makePR(overrides = {}) {
  return {
    created_at: '2026-10-29T10:00:00Z', // W44
    merged_at: null,
    user: { login: 'human-dev' },
    labels: [],
    ...overrides,
  }
}

function makeIssue(overrides = {}) {
  return {
    created_at: '2026-10-29T10:00:00Z', // W44
    closed_at: null,
    user: { login: 'human-dev' },
    labels: [],
    ...overrides,
  }
}

test('aggregateWeeklyActivity counts opened PRs in the creation week and merged PRs in the merge week', () => {
  const prs = [
    makePR(),
    makePR({ merged_at: '2026-11-04T10:00:00Z' }), // merged in W45
  ]
  const out = aggregateWeeklyActivity(prs, [], [W1, W2])
  assert.equal(out[0].prsOpened, 2)
  assert.equal(out[0].prsMerged, 0)
  assert.equal(out[1].prsMerged, 1)
})

test('aggregateWeeklyActivity classifies AI vs human PRs', () => {
  const prs = [
    makePR({ user: { login: 'hivecommons-hive[bot]' } }),
    makePR({ user: { login: 'Karibhou' } }),
    makePR({ user: { login: 'someone' }, labels: [{ name: 'ai-generated' }] }),
  ]
  const out = aggregateWeeklyActivity(prs, [], [W1])
  assert.equal(out[0].aiPrs, 2)
  assert.equal(out[0].humanPrs, 1)
})

test('aggregateWeeklyActivity counts unique contributors per week', () => {
  const prs = [
    makePR({ user: { login: 'a' } }),
    makePR({ user: { login: 'b' } }),
    makePR({ user: { login: 'a' } }),
  ]
  const out = aggregateWeeklyActivity(prs, [], [W1])
  assert.equal(out[0].uniqueContributors, 2)
})

test('aggregateContributorGrowth counts first-seen weeks and the running total', () => {
  const prs = [
    makePR({ user: { login: 'a' } }),
    makePR({ user: { login: 'b' }, created_at: '2026-11-04T10:00:00Z' }), // first seen W45
  ]
  const { total, weekly } = aggregateContributorGrowth(prs, [], [W1, W2])
  assert.equal(total, 2)
  assert.equal(weekly[0].newContributors, 1)
  assert.equal(weekly[1].newContributors, 1)
  assert.equal(weekly[1].totalToDate, 2)
})

test('isAIContribution: known authors, [bot] suffixes, the ai-generated label, and nothing else', () => {
  assert.equal(isAIContribution([], 'clubanderson'), true)
  assert.equal(isAIContribution([], 'Copilot'), true)
  assert.equal(isAIContribution([], 'hivecommons-hive[bot]'), true)
  assert.equal(isAIContribution([{ name: 'ai-generated' }], 'someone'), true)
  assert.equal(isAIContribution([], 'Karibhou'), false)
  assert.equal(isAIContribution([{ name: 'bug' }], 'someone'), false)
  assert.equal(isAIContribution(undefined, undefined), false)
})

// ---------------------------------------------------------------------------
// 7. Week math used by every bucket
// ---------------------------------------------------------------------------

test('isoWeek returns ISO-8601 week numbers with zero padding', () => {
  assert.equal(isoWeek(new Date('2026-01-01T00:00:00Z')), '2026-W01')
  assert.match(isoWeek(new Date('2026-10-26T00:00:00Z')), /^2026-W\d{2}$/)
})

test('weeksBetween returns ordered unique week strings covering the range', () => {
  const weeks = weeksBetween(new Date('2026-10-26T00:00:00Z'), new Date('2026-11-09T00:00:00Z'))
  assert.ok(weeks.length >= 2 && weeks.length <= 3)
  for (let i = 1; i < weeks.length; i++) {
    assert.ok(weeks[i] > weeks[i - 1], 'weeks must be sorted and unique')
  }
})

test('dateSlices yields 7-day windows covering the range with no gap', () => {
  const slices = [...dateSlices(new Date('2026-01-01T00:00:00Z'), new Date('2026-01-20T00:00:00Z'))]
  assert.equal(slices.length, 3)
  const dayOf = (d) => d.toISOString().slice(0, 10)
  for (const [s, e] of slices) {
    const days = (Date.parse(dayOf(e)) - Date.parse(dayOf(s))) / 86400000 + 1
    assert.ok(days === 7 || days === 6, `each slice spans about 7 calendar days (got ${days})`)
  }
  for (let i = 1; i < slices.length; i++) {
    const gap = (Date.parse(dayOf(slices[i][0])) - Date.parse(dayOf(slices[i - 1][1]))) / 86400000
    assert.equal(gap, 1, 'slices must be consecutive')
  }
})

// ---------------------------------------------------------------------------
// 8. Importing the module must not run main()
// ---------------------------------------------------------------------------

test('importing the module does not execute main() or require a token', async () => {
  // This suite itself is the proof: it imported the module at the top with no
  // GH_TOKEN set and no network access, and node:test reached this line. A
  // top-level main() invocation (the pre-#25343 shape) would have either
  // process.exit(1)ed on the missing token or started fetching.
  // Belt-and-braces: re-import returns the cached module with the same exports.
  const mod = await import('../build-accm-history.mjs')
  assert.equal(typeof mod.main, 'function')
  assert.equal(typeof mod.findWorkflowByName, 'function')
})

// ---------------------------------------------------------------------------
// 9. ghFetch retries transient 5xx server errors (#25421)
// ---------------------------------------------------------------------------

// Shrink the server-error backoff so the bounded-retry test sleeps 1ms per
// attempt instead of 5s (the production value stays 5s in the script).
_setServerErrorBackoffForTests(1)

/** Minimal Response-like object for stubbed fetches. ghFetch reads status,
 *  headers.get, text(), and json(). */
function stubResponse(status, body = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: () => null },
    text: async () => JSON.stringify(body),
    json: async () => body,
  }
}

test('ghFetch retries a transient 502 and succeeds on the next attempt (the #25421 shape)', async () => {
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    if (calls === 1) return stubResponse(502, { message: 'Server Error' })
    return stubResponse(200, { ok: true, items: [] })
  }
  const out = await ghFetch('https://api.example.test/anything', 1, fetchImpl)
  assert.equal(calls, 2, 'exactly one retry after the 502')
  assert.deepEqual(out, { ok: true, items: [] })
})

test('ghFetch retries each of 500/502/503/504 at least once before giving up', async () => {
  for (const status of [500, 502, 503, 504]) {
    let calls = 0
    const fetchImpl = async () => {
      calls += 1
      return stubResponse(status, { message: 'Server Error' })
    }
    await assert.rejects(
      ghFetch('https://api.example.test/anything', 1, fetchImpl),
      /after 5 retries/,
      `status ${status} must exhaust the bounded retry budget, not throw on attempt 1`
    )
    assert.equal(calls, 6, `status ${status}: 6 calls = 1 initial + 5 retries`)
  }
})

test('ghFetch still throws immediately on a non-retryable client error', async () => {
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    return stubResponse(404, { message: 'Not Found' })
  }
  await assert.rejects(
    ghFetch('https://api.example.test/anything', 1, fetchImpl),
    /GitHub API 404/,
    'a 404 must fail fast without burning the retry budget'
  )
  assert.equal(calls, 1, 'no retries for a client error')
})

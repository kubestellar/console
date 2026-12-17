/**
 * Unit tests for the startup-failure-patrol list-runs CLI walk — part 2
 * of the console-side startup-failure patrol suite.
 *
 * Split from the single-file suite by console#25704 (a mechanical
 * split: no behaviour change). The shared scaffold (CLI path, pinned
 * clock, runCli, the range-keyed fake gh) lives in
 * startup-failure-patrol.helpers.mjs.
 *
 * This part carries the original section 8: the CLI list-runs walk
 * (stubbed gh, fixed clock) — the page walk, the page-cap and
 * enumeration-boundary contracts, the slice walk over the
 * enumeration ceiling, the boundary dedupe, the pipe-buffer flush,
 * and the list-runs/patrol-body/patrol-summary CLI exit contracts.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/startup-failure-patrol.walk.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CLI, NOW, runCli, makeFakeGh } from './startup-failure-patrol.helpers.mjs'
import {
  lookbackCutoff,
  renderRunTsv,
  renderPatrolBody,
  newestFirstRuns,
  windowSlices,
  PER_PAGE,
  MAX_PAGES,
  ENUMERATION_ITEM_LIMIT,
  BODY_BYTE_BUDGET,
} from '../lib/startup-failure-patrol.mjs'

test('CLI list-runs: two mixed-event pages walk to the partial page and filter', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-'))
  try {
    const page1 = [
      '# window_total 102',
      '# page_runs 100',
      ...Array.from(
        { length: 99 },
        (_, i) =>
          [1000 + i, 'Wf ' + i, new Date(NOW.getTime() - i * 60000).toISOString(), 'br' + i].join('\t'),
      ),
      '1099\tHold Issue Guard\t2026-12-08T11:00:00Z\tscanner/fix-25210',
    ].join('\n') + '\n'
    const page2 = '# page_runs 3\n2000\tGreetings\t2026-12-08T10:00:00Z\tb\n2001\tGreetings\t2026-12-08T09:00:00Z\tb\n'
    const { gh } = makeFakeGh(dir, [page1, page2])
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: NOW.toISOString(),
    })
    // 100 runs on page 1 + 2 on the partial page 2 (marker stripped,
    // window filter applied against NOW). env must not carry GH_TOKEN
    // from this process (the real gh would try to use it).
    const lines = r.out.trim().split('\n')
    if (r.code !== 0) {
      assert.fail('list-runs failed: ' + r.out)
    }
    assert.equal(lines.length, 102)
    assert.ok(lines.includes('1099\tHold Issue Guard\t2026-12-08T11:00:00Z\tscanner/fix-25210'))
    assert.ok(lines.includes('2000\tGreetings\t2026-12-08T10:00:00Z\tb'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// Builders for the page-cap contract cases (homebrew-tap #905's shape,
// the contract the accepted #25472 class names): each full page carries
// PER_PAGE in-window runs plus the raw-count marker, and the first page
// additionally carries the API's server-computed window total.
function fullPage(pageIndex, windowTotal) {
  const lines = []
  if (windowTotal !== undefined) {
    lines.push(`# window_total ${windowTotal}`)
  }
  lines.push(`# page_runs ${PER_PAGE}`)
  for (let i = 0; i < PER_PAGE; i++) {
    const runId = 100000 + pageIndex * PER_PAGE + i
    const created = new Date(NOW.getTime() - i * 1000 - pageIndex * 1000).toISOString()
    lines.push([runId, 'Hold Issue Guard', created, `br-${pageIndex}-${i}`].join('\t'))
  }
  return lines.join('\n') + '\n'
}

function tenFullPages(windowTotal) {
  return Array.from({ length: 10 }, (_, i) =>
    fullPage(i, i === 0 ? windowTotal : undefined),
  )
}

/**
 * A full MAX_PAGES-deep walk of the open-ended window (no partial
 * page): the page-cap arm of the sub-ceiling path. Replaces the old
 * tenFullPages shape for the cap tests - the walk now pages to
 * MAX_PAGES (30), so a 10-full-page fixture would read as a partial
 * page 11 (a failed gh call) instead of a cap exhaustion.
 */
function maxPagesFullWalk(windowTotal) {
  return Array.from({ length: MAX_PAGES }, (_, i) =>
    fullPage(i, i === 0 ? windowTotal : undefined),
  )
}

test('CLI list-runs: a sub-ceiling window whose page-cap-exhausted walk fetched less than the total exits 1 naming both numbers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-cap-'))
  try {
    // The whole-window total (1247) exceeds the enumeration ceiling
    // (1000), so the walk slices; each slice's walk exhausts the fake
    // gh's scripted pages (every page full, page MAX_PAGES+1 unserved
    // -> the cap diagnostic), and the mode must fail loudly with the
    // range and the cap named instead of reporting a truncated burst
    // as the whole window (tap #905's capped-and-truncated arm; the
    // #846 page-ceiling class one tier up).
    const { gh } = makeFakeGh(dir, maxPagesFullWalk(1247))
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: NOW.toISOString(),
    })
    assert.equal(r.code, 1)
    assert.match(r.out, /page cap exhausted/)
    assert.match(r.out, /raise MAX_PAGES/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI list-runs: the exact enumeration boundary (window total 1000) reports in full and exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-boundary-'))
  try {
    // The whole-window total is exactly the enumeration ceiling: the
    // sub-ceiling walk covers it in 10 full pages and a partial page
    // 11 (1000 runs), the guard must not false-alarm on the boundary -
    // the patrol reports the full 1000-run window and exits 0 (tap
    // #905's capped-and-complete arm).
    const { gh } = makeFakeGh(dir, tenFullPages(1000).concat(['# page_runs 0\n']))
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: NOW.toISOString(),
    })
    assert.equal(r.code, 0)
    const lines = r.out.trim().split('\n')
    assert.equal(lines.length, 1000)
    // the OLDEST run of the LAST fetched page survives: it is exactly
    // the run a silent cap would drop first (fixture line must match
    // fullPage's construction: run 100999, created 99s + 9s before NOW)
    const oldestId = 100000 + 9 * PER_PAGE + PER_PAGE - 1
    const oldestCreated = new Date(
      NOW.getTime() - (PER_PAGE - 1) * 1000 - 9 * 1000,
    ).toISOString()
    assert.ok(
      lines.includes(`${oldestId}\tHold Issue Guard\t${oldestCreated}\tbr-9-${PER_PAGE - 1}`),
    )
    assert.ok(!/# window_total|# page_runs/.test(r.out))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI list-runs: a walk with no whole-window total to verify against fails as unverified', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-unverified-'))
  try {
    // A stub or API variant that omits total_count cannot be checked
    // against the fetched total: the walk is reported unverified rather
    // than assumed complete, so no silent path remains either way (tap
    // #905's unverified-capped arm).
    const { gh } = makeFakeGh(dir, tenFullPages(undefined))
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: NOW.toISOString(),
    })
    assert.equal(r.code, 1)
    assert.match(r.out, /no window total to verify against/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI list-runs: a clean window (empty pages) prints nothing and exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-'))
  try {
    const { gh } = makeFakeGh(dir, ['# window_total 0\n# page_runs 0\n'])
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: NOW.toISOString(),
    })
    assert.equal(r.code, 0)
    assert.equal(r.out.trim(), '')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('windowSlices: disjoint one-second-offset slices covering the whole window', () => {
  const now = new Date('2026-12-09T08:30:00Z')
  const since = '2026-12-08T06:28:00Z'
  const pairs = windowSlices(since, 4, now)
  assert.equal(pairs.length, 4)
  // First slice starts at the window start; last ends at now (floored
  // to the whole second the API's created filter matches at).
  assert.equal(pairs[0][0], since)
  assert.equal(pairs[3][1], '2026-12-09T08:30:00Z')
  // Every boundary is one second apart: the inclusive-on-both-ends
  // created ranges never share an instant, so no run is counted twice.
  for (let i = 1; i < pairs.length; i++) {
    assert.equal(Date.parse(pairs[i][0]) - Date.parse(pairs[i - 1][1]), 1000)
  }
  // No gaps: each slice's span plus the 1s step covers continuously.
  assert.equal(pairs[1][0], '2026-12-08T12:58:30Z')
  // Invalid inputs throw rather than producing a wrong split.
  assert.throws(() => windowSlices(since, 0, now), /positive integer/)
  assert.throws(() => windowSlices('not-a-date', 2, now), /parseable ISO-8601/)
})

test('CLI list-runs: an over-ceiling window walks in slices and reports in full', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-slice-'))
  try {
    // The 2026-12-09 production shape, scaled down to the fixture:
    // the whole-window total (1247) exceeds ENUMERATION_ITEM_LIMIT,
    // so the open-ended walk CANNOT cover the window (the API stops
    // enumerating filtered queries at item 1000 - page 11 serves an
    // empty page, which the old walk read as "partial page = window
    // end" and reported 1000 of 1247 runs as the whole burst, exit 0:
    // the silent-truncation arm this slice walk exists to close).
    //
    // The fake gh serves each slice's range its OWN pages (keyed by
    // the created=A..B bounds as well as the page number), so this
    // fixture also pins the slicing itself: a walk whose slice ranges
    // overlap, drop seconds, or miss part of the window requests a
    // range the fixture does not script and fails loudly instead of
    // silently passing.
    const since = lookbackCutoff(26, NOW)
    // 2 slices first (the walk doubles from 2): the half-window split
    // windowSlices produces for the 26h lookback.
    const pairs = windowSlices(since, 2, NOW)
    // 1247 runs across the two slices: 600 in the older slice, 647 in
    // the newer. Per slice: full pages of 100, then a partial page.
    const runLine = (id, createdSec) =>
      [
        id,
        'Hold Issue Guard',
        new Date(NOW.getTime() - createdSec * 1000).toISOString(),
        `sbr-${id}`,
      ].join('\t')
    const pages = []
    // whole-window page 1: the total marker plus a full page of runs
    // (only the total matters on this path; the slice walk re-walks
    // the window, so these probe-page ids never reach the report).
    pages.push(
      ['# window_total 1247', '# page_runs 100', ...Array.from({ length: 100 }, (_, i) => runLine(900000 + i, i))].join('\n') + '\n',
    )
    const slicePlan = [
      { range: pairs[0], runs: 600, baseId: 100000 },
      { range: pairs[1], runs: 647, baseId: 200000 },
    ]
    for (const { range, runs, baseId } of slicePlan) {
      let served = 0
      let page = 1
      // 647 = 6 full pages + a 47-run partial, so the walk terminates
      // on the partial page itself; 600 = 6 FULL pages, which would
      // page on to an unserved page 7, so its walk needs the empty
      // page after them to stop (the API's "partial page = window
      // end" signal).
      while (served < runs) {
        const count = Math.min(100, runs - served)
        const body = [
          `# page_runs ${count}`,
          ...Array.from({ length: count }, (_, i) =>
            runLine(baseId + served + i, served + i),
          ),
        ].join('\n') + '\n'
        // pin BOTH the slice's created range and the page number
        pages.push({ page, range: `created=${range[0]}..${range[1]}`, body })
        served += count
        page += 1
      }
      if (runs % 100 === 0) {
        pages.push({ page, range: `created=${range[0]}..${range[1]}`, body: '# page_runs 0\n' })
      }
    }
    const { gh } = makeFakeGh(dir, pages)
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: NOW.toISOString(),
    })
    assert.equal(r.code, 0, 'list-runs output: ' + r.out)
    // The sub-ceiling path was NOT taken: the report is the slice
    // walk's own collection (600 + 647 = 1247 unique runs; the
    // whole-window probe's 100 runs are distinct ids the slice walk
    // does not re-fetch, and the report excludes them because the
    // slice path never emits the probe's page).
    const lines = r.out.trim().split('\n')
    assert.equal(lines.length, 1247, `expected the slice walk to report the window, got ${lines.length}`)
    assert.ok(!/# window_total|# page_runs/.test(r.out))
    // the boundary instant belongs to exactly one slice: the run the
    // API would double-serve (created exactly at a slice end) is not
    // in this fixture, and no id appears twice in the report
    const ids = lines.map((l) => l.split('\t')[0])
    assert.equal(new Set(ids).size, ids.length, 'no run id is reported twice')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI list-runs: a slice-sum shortfall stays fatal, never a partial report', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-slice-short-'))
  try {
    // Over-ceiling total (1247) but the slices the fake gh serves
    // sum to less (each slice query hits an unserved page and the
    // walk fails): the mode must exit 1 with the shortfall named,
    // never report a partial window as complete.
    const pages = [['# window_total 1247', '# page_runs 100'].join('\n') + '\n']
    const { gh } = makeFakeGh(dir, pages)
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: NOW.toISOString(),
    })
    assert.equal(r.code, 1)
    assert.match(r.out, /gh api failed/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI list-runs: the slice walk serves each slice only its own range (a wrong slice bound fails the query)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-slice-range-'))
  try {
    // The fake gh keys slice pages by the created=A..B bounds, so a
    // walk that mis-splits the window (overlapping seconds, a dropped
    // middle, a slice end past the walk's clock) requests a range no
    // fixture serves and the query fails - the falsifiability the
    // page-number-only key could not provide. This fixture scripts
    // ONLY the ranges windowSlices actually produces for a 2-slice
    // walk; any other split is an unserved request.
    const since = lookbackCutoff(26, NOW)
    const pairs = windowSlices(since, 2, NOW)
    const runLine = (id, createdSec) =>
      [id, 'Hold Issue Guard', new Date(NOW.getTime() - createdSec * 1000).toISOString(), `rng-${id}`].join('\t')
    const pages = [
      ['# window_total 1200', '# page_runs 100', ...Array.from({ length: 100 }, (_, i) => runLine(900000 + i, i))].join('\n') + '\n',
    ]
    const slicePlan = [
      { range: pairs[0], runs: 600, baseId: 100000 },
      { range: pairs[1], runs: 600, baseId: 200000 },
    ]
    for (const { range, runs, baseId } of slicePlan) {
      let served = 0
      let page = 1
      while (served < runs) {
        const count = Math.min(100, runs - served)
        pages.push({
          page,
          range: `created=${range[0]}..${range[1]}`,
          body: [`# page_runs ${count}`, ...Array.from({ length: count }, (_, i) => runLine(baseId + served + i, served + i))].join('\n') + '\n',
        })
        served += count
        page += 1
      }
      // 600 = 6 FULL pages: the walk pages on, so each slice needs the
      // empty page after them to terminate
      pages.push({ page, range: `created=${range[0]}..${range[1]}`, body: '# page_runs 0\n' })
    }
    const { gh } = makeFakeGh(dir, pages)
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: NOW.toISOString(),
    })
    // the exact split is served: the walk reports the full window
    assert.equal(r.code, 0, 'list-runs output: ' + r.out)
    assert.equal(r.out.trim().split('\n').length, 1200)
    // now prove the fixture is falsifiable: shift the clock by one
    // second, so windowSlices produces bounds the fixture does not
    // script (a one-second offset moves every slice endpoint).
    const shifted = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: new Date(NOW.getTime() + 1000).toISOString(),
    })
    assert.equal(shifted.code, 1, 'a walk whose slice bounds the fixture does not script must fail, not pass')
    assert.match(shifted.out, /gh api failed/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('newestFirstRuns: reorder and dedupe, stable within ties', () => {
  // The slice walk's raw output shape: slices concatenated OLDEST slice
  // first, newest-first only within each slice, and a boundary run
  // served by two slices (the API's inclusive-on-both-ends created
  // ranges double-count exactly at a boundary instant).
  const runs = [
    { id: '3', name: 'W', created_at: '2026-12-08T01:00:00Z', head_branch: 'old-b' },
    { id: '4', name: 'W', created_at: '2026-12-08T00:59:59Z', head_branch: 'old-c' },
    // the boundary run: served by both slices
    { id: '2', name: 'W', created_at: '2026-12-08T12:00:00Z', head_branch: 'dup' },
    { id: '5', name: 'W', created_at: '2026-12-08T00:00:01Z', head_branch: 'oldest' },
    { id: '1', name: 'W', created_at: '2026-12-09T08:29:00Z', head_branch: 'newest' },
    { id: '2', name: 'W', created_at: '2026-12-08T12:00:00Z', head_branch: 'dup' },
  ]
  const out = newestFirstRuns(runs)
  assert.deepEqual(
    out.map((r) => r.id),
    ['1', '2', '3', '4', '5'],
    'globally newest-first with the duplicated id collapsed',
  )
  // idempotent: already-newest-first deduped input passes through
  assert.deepEqual(
    newestFirstRuns(out).map((r) => r.id),
    ['1', '2', '3', '4', '5'],
  )
  // ties keep input order (a stable sort, so equal created_at rows do
  // not reshuffle between runs)
  const ties = newestFirstRuns([
    { id: 'a', name: '', created_at: '2026-12-08T00:00:00Z', head_branch: '' },
    { id: 'b', name: '', created_at: '2026-12-08T00:00:00Z', head_branch: '' },
  ])
  assert.deepEqual(ties.map((r) => r.id), ['a', 'b'])
  // malformed created_at sinks rather than throwing (the window filter
  // drops such rows upstream; this only must not crash the render)
  const malformed = newestFirstRuns([
    { id: 'x', name: '', created_at: 'not-a-date', head_branch: '' },
    { id: 'y', name: '', created_at: '2026-12-09T00:00:00Z', head_branch: '' },
  ])
  assert.deepEqual(malformed.map((r) => r.id), ['y', 'x'])
  assert.deepEqual(newestFirstRuns([]), [])
})

test('renderPatrolBody: a slice-ordered burst still drops the OLDEST rows (the budget invariant holds on both walk shapes)', () => {
  // Red-first for the ordering fix: the slice walk concatenates its
  // slices oldest-slice-first (newest-first only WITHIN a slice), and
  // the byte budget drops rows from the END of its input. Before the
  // renderer normalized its input, this exact shape kept every row of
  // the two OLDER slices and dropped ALL rows of the newest slice,
  // while the truncation notice told the reader older runs had been
  // omitted - the exact inversion of the invariant the budget exists
  // to enforce.
  const SLICE_RUNS = 400
  const runs = []
  // The walk's actual concatenation order: OLDEST slice first (slice
  // 2), newest-first only WITHIN each slice. Feeding the
  // already-newest-first order would pass on the pristine renderer
  // too and pin nothing.
  for (let slice = 2; slice >= 0; slice--) {
    for (let i = 0; i < SLICE_RUNS; i++) {
      const created = new Date(
        NOW.getTime() - slice * SLICE_RUNS * 1000 - i * 1000,
      ).toISOString()
      runs.push({
        id: 480000000 + slice * SLICE_RUNS + i,
        name: 'Hold Issue Guard',
        created_at: created,
        head_branch: `slice-${slice}-${i}`,
      })
    }
  }
  const body = renderPatrolBody({
    repository: 'kubestellar/console',
    tsv: renderRunTsv(runs),
  })
  assert.ok(body.length <= 65536, `body must stay under GitHub's limit, got ${body.length}`)
  const rows = body.split('\n').filter((l) => l.startsWith('| ['))
  assert.ok(rows.length < runs.length, 'table must be truncated')
  // every surviving row must come from the NEWEST slice or the head of
  // the middle one: the kept set is a prefix of the newest-first order
  const branchOf = (row) => row.split(' | ')[3].replace(/`/g, '').replace(' |', '').trim()
  const keptSlice = (row) => parseInt(branchOf(row).split('-')[1], 10)
  assert.equal(keptSlice(rows[0]), 0, 'the very newest run survives (slice 0, run 0)')
  const survivingNewestSlice = rows.filter((r) => keptSlice(r) === 0).length
  assert.equal(survivingNewestSlice, SLICE_RUNS, 'the whole newest slice survives')
  const survivingOldestSlice = rows.filter((r) => keptSlice(r) === 2).length
  assert.equal(survivingOldestSlice, 0, 'the oldest slice is what the budget drops')
  // created_at is non-increasing across the table: the table itself is
  // globally newest-first, not slice-blocked
  for (let i = 1; i < rows.length; i++) {
    assert.ok(
      Date.parse(rows[i - 1].split(' | ')[2]) >= Date.parse(rows[i].split(' | ')[2]),
      `table order broke at row ${i}`,
    )
  }
  // the notice now tells the truth: the omitted runs are older than
  // every kept run
  assert.match(body, /\d+ older run\(s\) omitted from this table/)
  assert.match(body, /\*\*1200 run\(s\) across 1200 branch\(es\)\.\*\*/)
})

test('CLI list-runs: a slice boundary that double-serves a run reports the window once, not twice', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-dedupe-'))
  try {
    // Over-ceiling window sliced in two; the boundary run id 500 is
    // served to BOTH slices (the API's inclusive-on-both-ends
    // created=A..B ranges make a run created exactly at a boundary
    // instant match both). The fetch-side verification tolerates
    // fetched > total for exactly this reason, so the walk completes -
    // but the REPORT must state the window: the duplicated id
    // collapsed, never counted twice.
    //
    // This fixture pins no ranges, so every slice query reads the
    // SAME pages: page 1 = 100 runs
    // (raw marker 100 -> page on), page 2 = 99 runs + the boundary run
    // = 100 raw (page on), page 3 = 0 runs (partial page, walk ends).
    // Both slices of the 2-slice walk therefore fetch the same 200
    // raw runs; the whole-window total (200) is covered by the first
    // slice alone, and the second slice re-serves all 200 - the raw
    // stream carries 400 rows for a 200-run window.
    const runsFor = (baseId, startSec, count) =>
      Array.from({ length: count }, (_, i) => {
        const created = new Date(NOW.getTime() - (startSec + i) * 1000).toISOString()
        return [baseId + i, 'Hold Issue Guard', created, `dup-${baseId + i}`].join('\t')
      })
    // In-window for the whole 26h lookback (seconds 1..199 before NOW)
    const sliceRuns = runsFor(1000, 1, 199)
    const boundaryRun = [
      500,
      'Hold Issue Guard',
      new Date(NOW.getTime() - 200 * 1000).toISOString(),
      'boundary',
    ].join('\t')
    const page1 = ['# page_runs 100', ...sliceRuns.slice(0, 100)].join('\n') + '\n'
    const page2 = ['# page_runs 100', ...sliceRuns.slice(100), boundaryRun].join('\n') + '\n'
    const openPage =
      ['# window_total 200', '# page_runs 100', ...sliceRuns.slice(0, 100)].join('\n') + '\n'
    const { gh } = makeFakeGh(dir, [openPage, page1, page2, '# page_runs 0\n'])
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: NOW.toISOString(),
    })
    assert.equal(r.code, 0, 'list-runs output: ' + r.out)
    const lines = r.out.trim().split('\n')
    // 199 unique slice runs + the boundary run, each ONCE: both slices
    // served every one of them (page-keyed fixture), so the raw stream
    // carried 400 rows for this 200-run window and the report must
    // collapse them.
    assert.equal(lines.length, 200, `expected the deduped window, got ${lines.length}`)
    assert.equal(
      lines.filter((l) => l.startsWith('500\t')).length,
      1,
      'the boundary run appears exactly once',
    )
    // no id is reported twice at all
    const ids = lines.map((l) => l.split('\t')[0])
    assert.equal(new Set(ids).size, ids.length, 'no run id is reported twice')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI list-runs: a report larger than the pipe buffer is not truncated by the process exit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-pipe-flush-'))
  try {
    // The write-side truncation #25593 found and fixed on the page
    // walk, re-exposed by the slice walk: main() writes the report
    // with stdout.write and the CLI entry called process.exit() the
    // moment main() returned. A pipe write past the 64 KiB OS buffer
    // is asynchronous in Node, so the exit killed the queued
    // remainder and the report arrived truncated (measured on the
    // pristine PR head: 1111-1180 of 2947 lines, exit 0, 12/12 runs -
    // a silent truncation on exactly the write path the walk's cap
    // contract protects on the fetch path). The slice walk's report
    // is larger than the page walk's at the same window (duplicate
    // boundary rows), so the exposure grows on this path. The entry
    // now sets process.exitCode instead, letting the event loop drain
    // stdout before exit. This fixture sizes the slice-shaped report
    // at ~107 KB (1.6x the pipe buffer) via a command-substitution
    // capture exactly like the workflow's RUNS=$(node ... list-runs).
    const mkPage = (baseId, startSec) =>
      Array.from({ length: 100 }, (_, i) => {
        const created = new Date(NOW.getTime() - (startSec + i) * 1000).toISOString()
        return [baseId + i, 'Hold Issue Guard', created, `pf-${baseId + i}`].join('\t')
      })
    const pages = []
    // whole-window page 1: the over-ceiling total forces the slice path
    pages.push(
      ['# window_total 3000', '# page_runs 100', ...mkPage(900000000, 0)].join('\n') + '\n',
    )
    // every slice query pages 1..15 (keyed by &page=N): 1500 runs per
    // slice, then page 16 is a 47-run partial so each slice's walk
    // terminates on it.
    for (let p = 0; p < 15; p++) {
      pages.push(['# page_runs 100', ...mkPage(900100000 + p * 100, p * 100)].join('\n') + '\n')
    }
    const partial = Array.from({ length: 47 }, (_, i) => {
      const created = new Date(NOW.getTime() - (1500 + i) * 1000).toISOString()
      return [900100000 + 1500 + i, 'Hold Issue Guard', created, `pf-p-${i}`].join('\t')
    })
    pages.push(['# page_runs 47', ...partial].join('\n') + '\n')
    const { gh } = makeFakeGh(dir, pages)
    // Command substitution, the workflow's own capture shape: the
    // consumer is a pipe slower than the writer, which is the case
    // the exit race truncates.
    const r = spawnSync(
      'bash',
      [
        '-c',
        `RUNS=$(REPOSITORY=kubestellar/console GH=${JSON.stringify(
          gh,
        )} NOW=${JSON.stringify(NOW.toISOString())} node ${JSON.stringify(
          CLI,
        )} list-runs 2>/dev/null); printf '%s' "$RUNS" | grep -c .; exit 0`,
      ],
      { encoding: 'utf8' },
    )
    const delivered = parseInt((r.stdout || '').trim(), 10)
    assert.equal(r.status, 0)
    assert.ok(
      Number.isFinite(delivered),
      `command substitution lost the report entirely: ${JSON.stringify(r)}`,
    )
    // The unique report: 100 whole-window page-1 runs (ids 900000000+,
    // served once - the slice walk does not reuse the open-ended page)
    // + 1500 full-page slice runs + 47 partial-page runs, with every
    // slice query reading the SAME page-keyed fixture so the raw
    // stream repeats them per slice and the report's dedupe collapses
    // the repeats. 100 + 1500 + 47 = 1647 unique runs, ~107 KB - well
    // past the pipe buffer, so the exit race is deterministic.
    assert.equal(
      delivered,
      1647,
      `report truncated by the process exit: ${delivered} of 1647 lines`,
    )
    // and the last line's identity, the tail the exit race cuts first
    const out = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: NOW.toISOString(),
    })
    const lines = out.out.trim().split('\n')
    assert.ok(lines.length > 0)
    // the report is newest-first, so its LAST line is the oldest run of
    // the partial page (id 900101546, created 1546s before NOW): the
    // tail is what the exit race cut (the head always flushes; only the
    // queued remainder is at risk).
    assert.ok(
      lines[lines.length - 1].startsWith('900101546\t'),
      'the tail of the report is present',
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('renderPatrolBody: a burst over the body byte budget truncates the table oldest-first and states it', () => {
  // 1200 runs at ~166 bytes per row project past GitHub's 65536-char
  // body limit: the renderer must keep the table within
  // BODY_BYTE_BUDGET, drop the OLDEST rows (the walk reports
  // newest-first, so the freshest evidence survives), keep the full
  // count in the summary line, and state the truncation in the body
  // itself - the alternative is a patrol that detects the burst and
  // then fails to post the record at all.
  const runs = Array.from({ length: 1200 }, (_, i) => ({
    id: 480000000 + i,
    name: 'Hold Issue Guard',
    created_at: new Date(NOW.getTime() - i * 1000).toISOString(),
    head_branch: `scanner/fix-${i}`,
  }))
  const body = renderPatrolBody({
    repository: 'kubestellar/console',
    tsv: renderRunTsv(runs),
  })
  assert.ok(body.length <= 65536, `body must stay under GitHub's limit, got ${body.length}`)
  assert.ok(body.length > BODY_BYTE_BUDGET - 2000, `budget nearly used, got ${body.length}`)
  const rows = (body.match(/^\| \[/gm) || []).length
  assert.ok(rows < 1200, 'table must be truncated')
  assert.ok(rows > 0, 'some rows must survive')
  assert.match(body, /\*\*1200 run\(s\) across 1200 branch\(es\)\.\*\*/)
  assert.match(body, /\d+ older run\(s\) omitted from this table/)
})

test('CLI list-runs: a failed query exits 1 with the failure on stderr', () => {
  const r = runCli(['list-runs'], { REPOSITORY: 'kubestellar/console', GH: '/nonexistent/gh' })
  assert.equal(r.code, 1)
  assert.match(r.out, /gh api failed/)
})

test('CLI list-runs: missing REPOSITORY exits 1', () => {
  const r = runCli(['list-runs'], {})
  assert.equal(r.code, 1)
  assert.match(r.out, /missing required env var REPOSITORY/)
})

test('CLI list-runs: invalid LOOKBACK_HOURS exits 1 rather than widening the window', () => {
  const r = runCli(['list-runs'], { REPOSITORY: 'kubestellar/console', LOOKBACK_HOURS: 'NaN' })
  assert.equal(r.code, 1)
  assert.match(r.out, /invalid LOOKBACK_HOURS/)
})

test('CLI patrol-body: renders the issue body from stdin TSV', () => {
  const r = runCli(
    ['patrol-body'],
    { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() },
    '111\tHold Issue Guard\t2026-12-08T04:53:36Z\tscanner/fix-25210\n',
  )
  assert.equal(r.code, 0)
  assert.match(r.out, /## pull_request_target startup_failure burst/)
  assert.match(r.out, /Hold Issue Guard/)
  assert.match(r.out, /1 run\(s\) across 1 branch\(es\)/)
})

test('CLI clean-window-body: renders the resolution body', () => {
  const r = runCli(['clean-window-body'], { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() })
  assert.equal(r.code, 0)
  assert.match(r.out, /## Clean window: pull_request_target startup_failure burst/)
})

test('CLI patrol-summary: pass and burst exit 0, query_error exits 1 after emitting the record', () => {
  const ok = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
  })
  assert.equal(ok.code, 0)
  // the stuck legs ride the record as unknown when unset (no stuck
  // measurement was bound; never clean, the absent-measurement
  // polarity) - the pre-#25732 record plus the three stuck legs
  // (status, count, action - the action leg is issue #25766's, which
  // this branch's builder places after `action`, each arm's action
  // beside the arm's own measurements in the step-summary table)
  // and the three event-caller legs (issue #26039's workflow half,
  // the same shape one window over)
  assert.match(ok.out, /PATROL_SUMMARY: \{"level":"info","status":"pass","run_count":"0","stuck_status":"unknown","stuck_run_count":"unknown","lookback_hours":26,"action":"unknown","stuck_action":"unknown","event_caller_status":"unknown","event_caller_run_count":"unknown","event_caller_action":"unknown"\}/)

  const burst = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'burst',
    RUN_COUNT: '87',
    PATROL_ACTION: 'comment',
  })
  assert.equal(burst.code, 0)
  assert.match(burst.out, /"status":"burst"/)
  assert.match(burst.out, /"run_count":"87"/)

  const err = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'query_error',
    RUN_COUNT: 'unknown',
  })
  assert.equal(err.code, 1)
  assert.match(err.out, /"status":"query_error"/)
  assert.match(err.out, /"run_count":"unknown"/)
})

test('CLI patrol-summary: an unknown status value is rejected, not emitted', () => {
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'green',
    RUN_COUNT: '0',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /invalid PATROL_STATUS 'green'/)
})

test('CLI patrol-summary: STUCK_STATUS and STUCK_RUN_COUNT ride the record when set', () => {
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    PATROL_ACTION: 'clean_window',
    STUCK_STATUS: 'stuck',
    STUCK_RUN_COUNT: '35',
  })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /"stuck_status":"stuck"/)
  assert.match(r.out, /"stuck_run_count":"35"/)
})

test('CLI patrol-summary: an invalid STUCK_STATUS is rejected, not emitted', () => {
  // The vocabulary validation PATROL_STATUS already carries: a typo in
  // the workflow's env wiring must fail the step instead of emitting a
  // record nothing can interpret.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    STUCK_STATUS: 'green',
    STUCK_RUN_COUNT: '35',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /invalid STUCK_STATUS 'green'/)
})

test('CLI patrol-summary: a stuck query_error reds the summary step after emitting the record', () => {
  // The exit contract extended: the stuck step reds the job on its own
  // dead query, and the summary step (if: always()) must not wash that
  // red out by exiting 0 over a record whose stuck_status is
  // query_error - the same reason PATROL_STATUS=query_error returns 1.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    STUCK_STATUS: 'query_error',
    STUCK_RUN_COUNT: 'unknown',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /"stuck_status":"query_error"/)
})

test('CLI patrol-summary: a detected stuck window exits 0 (the incident is marked, not failed)', () => {
  // A stuck detection is the patrol detecting its class: the alarm
  // branch (exit 1) belongs to the stuck step that filed the tracker,
  // not the record. The summary step over a stuck window stays green
  // so the record line and the filed tracker are the outcome.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    STUCK_STATUS: 'stuck',
    STUCK_RUN_COUNT: '35',
  })
  assert.equal(r.code, 0)
  assert.match(r.out, /"status":"pass"/)
  assert.match(r.out, /"stuck_status":"stuck"/)
})

test('CLI patrol-summary: STUCK_ACTION rides the record when set (issue #25766)', () => {
  // The run that filed the stuck tracker #25755 recorded
  // action "none" because only the burst arm's steps write
  // PATROL_ACTION; STUCK_ACTION names what the stuck arm's own
  // branch did, in the same record line.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    PATROL_ACTION: 'none',
    STUCK_STATUS: 'stuck',
    STUCK_RUN_COUNT: '35',
    STUCK_ACTION: 'issue',
  })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /"action":"none"/)
  assert.match(r.out, /"stuck_action":"issue"/)
})

test('CLI patrol-summary: an unset STUCK_ACTION records unknown, never none', () => {
  // The absent-measurement polarity the other stuck legs carry:
  // no binding must not read as a measured did-nothing.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    STUCK_STATUS: 'stuck',
    STUCK_RUN_COUNT: '35',
  })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /"stuck_action":"unknown"/)
})

test('CLI patrol-summary: an invalid STUCK_ACTION is rejected, not emitted', () => {
  // The vocabulary validation STUCK_STATUS already carries: a typo in
  // the workflow's env wiring must fail the step instead of emitting
  // a record nothing can interpret.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    STUCK_ACTION: 'filed',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /invalid STUCK_ACTION 'filed'/)
})

test('CLI patrol-summary: a burst PATROL_STATUS cannot carry PATROL_ACTION none (the burst pair coherence)', () => {
  // The burst arm's own status/action pair: the record's one-line
  // story of the run is what happened (PATROL_STATUS) and what was
  // done about it (PATROL_ACTION), so a detected burst with a
  // did-nothing action is the same invisible-action shape the stuck
  // leg exists to prevent, one arm over. The workflow cannot emit
  // this pair today (the burst steps write issue/comment only on the
  // burst path), so the check holds the pair against binding drift -
  // exactly the way the stuck count check holds its pair.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'burst',
    RUN_COUNT: '3',
    PATROL_ACTION: 'none',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /a burst PATROL_STATUS requires a filing PATROL_ACTION, not 'none'/)
})

test('CLI patrol-summary: a pass PATROL_STATUS cannot carry the filing PATROL_ACTION issue (the burst pair coherence)', () => {
  // The mirror arm: a clean burst window only reaches the arm that
  // filed nothing (or resolved the tracker with clean_window), so a
  // filing action on a pass is a broken binding.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    PATROL_ACTION: 'issue',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /a pass PATROL_STATUS cannot carry the filing PATROL_ACTION 'issue'/)
})

test('CLI patrol-summary: an invalid PATROL_ACTION is rejected, not emitted', () => {
  // The vocabulary validation the burst action leg lacked entirely
  // (every other leg already carries it): a typo in the workflow's
  // env wiring fails the step instead of emitting a record nothing
  // can interpret.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    PATROL_ACTION: 'comented',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /invalid PATROL_ACTION 'comented'/)
})

test('CLI patrol-summary: a pass keeps the tracker-resolution PATROL_ACTION clean_window (the coherent pair)', () => {
  // The clean window's close-on-clean-window step writes
  // clean_window on a pass, so the coherent pair must stay green:
  // pass pairs with none (nothing to resolve), clean_window (the
  // tracker was resolved) or unknown (no action bound).
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    PATROL_ACTION: 'clean_window',
  })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /"action":"clean_window"/)
})

test('CLI patrol-summary: a stuck STUCK_STATUS cannot carry STUCK_ACTION none (the pair coherence)', () => {
  // The status/action pair coherence (the fleet's fourth instance of
  // the class mcp #1573's review caught, kb #4189 flagged and docs
  // #7938 pinned): the stuck arm's action leg records what the arm
  // that measured the window did, so a measured stuck window with a
  // did-nothing action is the invisible-action shape the leg exists
  // to prevent - the pair is incoherent, not merely odd. The same
  // run that fired this check with exit 0 on the pre-check head
  // (stuck + 35 zombies + stuck_action none) was the exact record
  // shape run 48952130560 emitted one layer up.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    STUCK_STATUS: 'stuck',
    STUCK_RUN_COUNT: '35',
    STUCK_ACTION: 'none',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /a stuck STUCK_STATUS requires a filing or sweeping STUCK_ACTION, not none/)
})

test('CLI patrol-summary: a clean STUCK_STATUS cannot carry a filing STUCK_ACTION (the pair coherence)', () => {
  // The mirror arm: a clean window only reaches the arm that filed
  // nothing (or the sweep that cleared it), so a filing action on a
  // clean measurement is a broken binding, not a measurement.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    STUCK_STATUS: 'clean',
    STUCK_RUN_COUNT: '0',
    STUCK_ACTION: 'issue',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /a clean STUCK_STATUS requires STUCK_ACTION none, cancel_clean or unknown/)
})

test('CLI patrol-summary: a clean STUCK_STATUS keeps the sweep word cancel_clean (the coherent sweep shape)', () => {
  // The self-heal sweep's cleared-everything exit (#25765's landing
  // shape): the sweep measured a stuck window, cancelled every
  // zombie, and the re-measure read clean - the pair is coherent
  // because the arm acted and the window resolved.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    STUCK_STATUS: 'clean',
    STUCK_RUN_COUNT: '0',
    STUCK_ACTION: 'cancel_clean',
  })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /"stuck_action":"cancel_clean"/)
})

test('CLI patrol-summary: a query_error STUCK_STATUS requires the STUCK_ACTION literal unknown', () => {
  // A dead stuck query exits the step before any action write, so a
  // bound action beside a query_error status is a broken binding.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    STUCK_STATUS: 'query_error',
    STUCK_RUN_COUNT: 'unknown',
    STUCK_ACTION: 'issue',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /a query_error STUCK_STATUS requires the STUCK_ACTION literal unknown/)
})

test('CLI patrol-summary: an unknown STUCK_STATUS keeps any in-vocabulary STUCK_ACTION (one-sided rule)', () => {
  // The same one-sided rule the count checks carry: an unknown status
  // (no stuck measurement bound) does not constrain the action word,
  // so a by-hand caller binding STUCK_ACTION alone still gets a
  // record.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    STUCK_ACTION: 'issue',
  })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /"stuck_status":"unknown","stuck_run_count":"unknown","lookback_hours":26,"action":"unknown","stuck_action":"issue"/)
})

test('CLI patrol-summary: a bound STUCK_RUN_COUNT with an unknown STUCK_STATUS is rejected (kb #4189 class)', () => {
  // The mirror of the bound-status count check: the count is the
  // measurement the status summarizes, so a numeric count with no
  // status word is a broken binding (the workflow writes both lines
  // from one capture). The unknown/unknown pair stays the absent
  // measurement - that arm is covered by the existing case above.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    STUCK_STATUS: 'unknown',
    STUCK_RUN_COUNT: '3',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /is bound while STUCK_STATUS is 'unknown'/)
})

test('CLI: unknown mode exits 1', () => {
  const r = runCli(['nonsense'], { REPOSITORY: 'kubestellar/console' })
  assert.equal(r.code, 1)
  assert.match(r.out, /unknown mode 'nonsense'/)
})

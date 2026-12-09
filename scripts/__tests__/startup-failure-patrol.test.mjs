/**
 * Unit tests for scripts/lib/startup-failure-patrol.mjs and the thin
 * CLI in scripts/startup-failure-patrol.mjs — the script half of the
 * console-side startup-failure patrol (issue #25210, the workflows-lane
 * detection the maintainer's 2026-12-08 decision routes here).
 *
 * The patrol is the only viable detector for the correlated
 * `pull_request_target` `startup_failure` burst class: a
 * `workflow_run`-triggered arm can never observe a source run that
 * concluded `startup_failure` (GitHub never starts the downstream run
 * — proven in kubestellar/console-kb#3980), so workflow-failure-
 * issue.yml cannot be extended to cover the class. What a regression
 * here would hide: the query shape (status/window/pagination), the
 * event and lookback filters, the clean-window vs failed-query exit
 * contract (a dead patrol must fail the job instead of reporting a
 * false all-clear), and the markdown-escaping of the body's
 * workflow-name and branch cells (`head_branch` for
 * `pull_request_target` is the attacker-chosen source branch of any
 * outside PR).
 *
 * The same patrol shape is already running in four sibling repositories
 * (kubestellar/console-kb, homebrew-tap, console-marketplace,
 * kubestellar-mcp); this suite pins this repository's port.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/startup-failure-patrol.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, readFileSync, chmodSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildRunsUrl,
  lookbackCutoff,
  filterRunsToWindow,
  stripPageMarkers,
  renderRunTsv,
  parseRunTsv,
  mdEscapeField,
  renderPatrolBody,
  renderCleanWindowBody,
  buildPatrolSummaryRecord,
  patrolStatus,
  hasMorePages,
  pageRunCount,
  RUNS_JQ,
  MAX_BUFFER_BYTES,
  MAX_PAGES,
  PER_PAGE,
  DEFAULT_LOOKBACK_HOURS,
  PAGE_RUNS_PREFIX,
} from '../lib/startup-failure-patrol.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(__dirname, '..', '..')
const CLI = join(REPO_ROOT, 'scripts', 'startup-failure-patrol.mjs')

const NOW = new Date('2026-12-08T12:00:00Z')

function runCli(args, env, stdin = '') {
  const res = spawnSync('node', [CLI, ...args], {
    encoding: 'utf8',
    input: stdin,
    env: { ...process.env, ...env },
  })
  return { code: res.status, out: (res.stdout || '') + (res.stderr || '') }
}

// ── 1. Query shape: URL, window, projection ─────────────────────────────────

test('buildRunsUrl applies the status, server-side window, page size and page', () => {
  assert.equal(
    buildRunsUrl('kubestellar/console', '2026-12-07T10:00:00Z'),
    'repos/kubestellar/console/actions/runs?status=startup_failure&created=2026-12-07T10:00:00Z..*&per_page=100',
  )
  assert.equal(
    buildRunsUrl('kubestellar/console', '2026-12-07T10:00:00Z', 3),
    'repos/kubestellar/console/actions/runs?status=startup_failure&created=2026-12-07T10:00:00Z..*&per_page=100&page=3',
  )
})

test('lookbackCutoff is an exact instant with a trailing Z', () => {
  assert.equal(lookbackCutoff(26, NOW), '2026-12-07T10:00:00Z')
  assert.equal(lookbackCutoff(1, NOW), '2026-12-08T11:00:00Z')
})

test('RUNS_JQ projects to the marker line plus pull_request_target TSV rows only', () => {
  assert.ok(RUNS_JQ.includes('"# page_runs "'))
  assert.ok(RUNS_JQ.includes('select(.event == "pull_request_target")'))
  assert.ok(RUNS_JQ.includes('@tsv'))
  // the window-total marker rides the same projection (tap #905's
  // shape): emitted only when the response carries total_count
  assert.ok(RUNS_JQ.includes('"# window_total "'))
  assert.ok(RUNS_JQ.includes('if .total_count then'))
})

test('constants: PER_PAGE 100, default lookback 26h, page-run marker prefix', () => {
  assert.equal(PER_PAGE, 100)
  assert.equal(DEFAULT_LOOKBACK_HOURS, 26)
  assert.equal(PAGE_RUNS_PREFIX, '# page_runs ')
  assert.ok(MAX_BUFFER_BYTES > 1024 * 1024)
})

test('RUNS_JQ is a valid jq program with the marker semantics the walk depends on', () => {
  // The CLI stubs never run jq (the fake gh serves pre-projected
  // TSV), so a jq-precedence break in RUNS_JQ - e.g. the comma in a
  // multi-arm projection binding looser than a `|`, which makes the
  // window-total string feed the runs pipeline and fails with
  // "Cannot iterate over string" - would otherwise pass every stubbed
  // test and die only inside the real patrol run. Execute the program
  // with the real jq when the binary is present (CI images carry it;
  // a local checkout without jq skips this arm rather than failing).
  const jqPath = '/usr/bin/jq'
  let jqBin
  try {
    jqBin = realpathSync(jqPath)
  } catch {
    return
  }
  const sample = JSON.stringify({
    total_count: 1247,
    workflow_runs: [
      { id: 1, event: 'pull_request_target', name: 'Hold Issue Guard', created_at: '2026-12-08T11:00:00Z', head_branch: 'br-a' },
      { id: 2, event: 'push', name: 'Other', created_at: '2026-12-08T11:00:00Z', head_branch: 'br-b' },
    ],
  })
  const res = spawnSync(jqBin, ['-r', '-c', RUNS_JQ], { encoding: 'utf8', input: sample })
  if (res.error) {
    // jq present in path resolution but not executable here: skip
    return
  }
  assert.equal(res.status, 0, `jq rejected RUNS_JQ: ${res.stderr}`)
  const lines = (res.stdout || '').split('\n').filter((l) => l !== '')
  assert.deepEqual(lines, [
    '# window_total 1247',
    '# page_runs 2',
    '1\tHold Issue Guard\t2026-12-08T11:00:00Z\tbr-a',
  ])
  // a response without total_count emits no window-total marker
  const noTotal = JSON.stringify({ workflow_runs: [] })
  const res2 = spawnSync(jqBin, ['-r', '-c', RUNS_JQ], { encoding: 'utf8', input: noTotal })
  assert.equal(res2.status, 0, `jq rejected RUNS_JQ: ${res2.stderr}`)
  assert.deepEqual((res2.stdout || '').split('\n').filter((l) => l !== ''), ['# page_runs 0'])
})

// ── 2. Window filter and pagination markers ─────────────────────────────────

test('filterRunsToWindow keeps in-window runs, drops old ones, passes markers', () => {
  const inWindow = `111\tHold Issue Guard\t${NOW.toISOString()}\tscanner/fix-x`
  const older = `222\tGreetings\t${new Date(NOW.getTime() - 30 * 3600 * 1000).toISOString()}\told/branch`
  const marker = '# page_runs 2'
  const tsv = [marker, inWindow, older].join('\n') + '\n'
  const out = filterRunsToWindow(tsv, 26, NOW)
  assert.ok(out.includes(inWindow))
  assert.ok(!out.includes('222'))
  // marker lines pass through: the CLI strips them separately
  assert.ok(out.includes(marker))
})

test('filterRunsToWindow: malformed created_at is skipped, not fatal', () => {
  const tsv = '333\tWeird\t\tnot-a-date\n'
  assert.equal(filterRunsToWindow(tsv, 26, NOW), '')
})

test('stripPageMarkers removes marker lines and keeps the TSV contract', () => {
  const tsv = '# page_runs 2\n111\tHIG\t2026-12-08T01:00:00Z\tb1\n222\tHIG\t2026-12-08T02:00:00Z\tb2\n'
  assert.equal(stripPageMarkers(tsv), '111\tHIG\t2026-12-08T01:00:00Z\tb1\n222\tHIG\t2026-12-08T02:00:00Z\tb2\n')
  assert.equal(stripPageMarkers('# page_runs 0\n'), '')
  assert.equal(stripPageMarkers(''), '')
})

test('pageRunCount reads the raw page count; hasMorePages compares raw count to PER_PAGE', () => {
  assert.equal(pageRunCount('# page_runs 100\n111\tHIG\tx\tb\n'), 100)
  assert.equal(pageRunCount('no marker'), 0)
  assert.equal(pageRunCount('# page_runs not-a-number'), 0)
  assert.equal(hasMorePages(100), true)
  assert.equal(hasMorePages(37), false)
})

// ── 3. TSV round-trip ───────────────────────────────────────────────────────

test('renderRunTsv/parseRunTsv round-trip; null name and branch render empty', () => {
  const runs = [
    { id: 48018929376, name: 'Hold Issue Guard', created_at: '2026-12-08T01:00:00Z', head_branch: 'scanner/fix-25210' },
    { id: 48018929377, name: null, created_at: '2026-12-08T01:01:00Z', head_branch: null },
  ]
  const tsv = renderRunTsv(runs)
  assert.equal(tsv, '48018929376\tHold Issue Guard\t2026-12-08T01:00:00Z\tscanner/fix-25210\n48018929377\t\t2026-12-08T01:01:00Z\t\n')
  const back = parseRunTsv(tsv)
  assert.equal(back.length, 2)
  assert.equal(back[0].name, 'Hold Issue Guard')
  assert.equal(back[1].name, '')
  assert.equal(back[1].head_branch, '')
})

// ── 4. Markdown escaping (attacker-chosen branch names) ─────────────────────

test('mdEscapeField neutralizes markdown metacharacters in table cells', () => {
  assert.equal(
    mdEscapeField('ev`il|[b](https://evil.example/x)<b>&'),
    'ev&#96;il\\|&#91;b&#93;(https://evil.example/x)&lt;b&gt;&amp;',
  )
  assert.equal(mdEscapeField('plain-branch_name'), 'plain-branch_name')
  assert.equal(mdEscapeField(undefined), '')
})

// ── 5. patrol-body rendering ────────────────────────────────────────────────

test('renderPatrolBody: header table, run table with escaped cells, runbook link', () => {
  const tsv = renderRunTsv([
    { id: 47946926805, name: 'Hold Issue Guard', created_at: '2026-12-08T04:53:36Z', head_branch: 'ev`il|[b](https://evil.example/x)' },
    { id: 47946926806, name: 'Greetings', created_at: '2026-12-08T04:53:37Z', head_branch: 'other' },
  ])
  const body = renderPatrolBody({
    repository: 'kubestellar/console',
    tsv,
    lookbackHours: 26,
    now: '2026-12-08 12:00 UTC',
    patrolRunUrl: 'https://github.com/kubestellar/console/actions/runs/48100000000',
  })
  assert.match(body, /## pull_request_target startup_failure burst/)
  assert.match(body, /in the last 26 hours/)
  assert.match(body, /\| \*\*Repository\*\* \| `kubestellar\/console` \|/)
  assert.match(body, /\| \*\*Patrol run\*\* \| https:\/\/github.com\/kubestellar\/console\/actions\/runs\/48100000000 \|/)
  assert.match(body, /\| Run \| Workflow \| Created \| Branch \|/)
  // the attacker-chosen branch is escaped, and the link is dead
  assert.ok(body.includes('`ev&#96;il\\|&#91;b&#93;(https://evil.example/x)`'))
  assert.ok(!body.includes('[b](https://evil.example/x)'))
  assert.match(body, /\*\*2 run\(s\) across 2 branch\(es\).\*\*/)
  assert.match(body, /pr-target-startup-failure/)
  // two runs on one branch collapse to one branch in the summary
  const one = renderPatrolBody({
    repository: 'kubestellar/console',
    tsv: renderRunTsv([
      { id: 1, name: 'A', created_at: '2026-12-08T01:00:00Z', head_branch: 'same' },
      { id: 2, name: 'B', created_at: '2026-12-08T02:00:00Z', head_branch: 'same' },
    ]),
  })
  assert.match(one, /\*\*2 run\(s\) across 1 branch\(es\).\*\*/)
})

test('renderPatrolBody: empty TSV still renders the header (no run table)', () => {
  const body = renderPatrolBody({ repository: 'kubestellar/console', tsv: '' })
  assert.match(body, /## pull_request_target startup_failure burst/)
  assert.ok(!body.includes('| Run | Workflow |'))
})

// ── 6. clean-window-body rendering ──────────────────────────────────────────

test('renderCleanWindowBody names the close condition and the runbook', () => {
  const body = renderCleanWindowBody({
    repository: 'kubestellar/console',
    lookbackHours: 26,
    now: '2026-12-08 12:00 UTC',
    patrolRunUrl: 'https://github.com/kubestellar/console/actions/runs/48100000001',
  })
  assert.match(body, /## Clean window: pull_request_target startup_failure burst/)
  assert.match(body, /\*\*zero\*\* `pull_request_target` workflow runs/)
  assert.match(body, /close condition this issue was waiting on/)
  assert.match(body, /deliberately does not close it itself/)
  assert.match(body, /26-hour lookback/)
})

// ── 7. patrol-summary vocabulary and record ─────────────────────────────────

test('patrolStatus: only a well-formed 0 reads as pass; unknown never does', () => {
  assert.equal(patrolStatus(0), 'pass')
  assert.equal(patrolStatus('0'), 'pass')
  assert.equal(patrolStatus(87), 'burst')
  assert.equal(patrolStatus('87'), 'burst')
  assert.equal(patrolStatus('unknown'), 'query_error')
  assert.equal(patrolStatus(''), 'query_error')
  assert.equal(patrolStatus(undefined), 'query_error')
})

test('buildPatrolSummaryRecord: bounded keys, run_count stays a string', () => {
  const r = buildPatrolSummaryRecord({ status: 'burst', runCount: '87', lookbackHours: 26, action: 'comment' })
  assert.deepEqual(r, {
    level: 'info',
    status: 'burst',
    run_count: '87',
    lookback_hours: 26,
    action: 'comment',
  })
  const e = buildPatrolSummaryRecord({ status: 'query_error', runCount: 'unknown' })
  assert.equal(e.level, 'error')
  assert.equal(e.run_count, 'unknown')
})

// ── 8. CLI modes (stubbed gh, fixed clock) ──────────────────────────────────

function makeFakeGh(dir, pages) {
  const gh = join(dir, 'gh')
  // The fake gh answers one URL per call, choosing the scripted page
  // from the URL's own &page=N parameter (each execFileSync call is a
  // fresh process, so an in-script counter cannot persist across
  // calls). A request beyond the scripted pages fails so a
  // query-shape change in the CLI is caught as a failed query, not
  // silently satisfied.
  for (let i = 0; i < pages.length; i++) {
    writeFileSync(join(dir, 'page-' + i), pages[i])
  }
  const arms = pages
    .map((_, i) => '        ' + (i + 1) + ') cat "' + join(dir, 'page-' + i) + '"; exit 0;;')
    .join('\n')
  writeFileSync(
    gh,
    [
      '#!/bin/bash',
      'set -u',
      'for arg in "$@"; do',
      '  case "$arg" in',
      '    repos/*/actions/runs*)',
      '      page=1',
      '      case "$arg" in',
      '        *"&page="*) page="${arg##*&page=}"; page="${page%%&*}";;',
      '      esac',
      '      case "$page" in',
      arms,
      '      esac',
      '      echo "fake gh: unexpected page request (page=$page)" >&2',
      '      exit 1',
      '      ;;',
      '  esac',
      'done',
      'echo "fake gh: unexpected invocation: $*" >&2',
      'exit 1',
      '',
    ].join('\n'),
  )
  chmodSync(gh, 0o755)
  return { gh }
}

test('CLI list-runs: two mixed-event pages walk to the partial page and filter', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-'))
  try {
    const page1 = [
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

function capFullPages(windowTotal) {
  return Array.from({ length: MAX_PAGES }, (_, i) =>
    fullPage(i, i === 0 ? windowTotal : undefined),
  )
}

test('CLI list-runs: a cap-exhausted walk with a larger window total exits 1 naming both numbers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-cap-'))
  try {
    // MAX_PAGES full pages fetched (MAX_PAGES x PER_PAGE runs) but the
    // API's total_count for the same window query is larger: the cap
    // truncated the window and the mode must fail loudly with both
    // totals instead of reporting the newest MAX_PAGES x PER_PAGE runs
    // as the whole burst (tap #905's capped-and-truncated arm; the
    // #846 page-ceiling class one tier up). The pristine mode exits 0
    // with the full run count - verified by running this fixture
    // against the pre-fix script.
    const { gh } = makeFakeGh(dir, capFullPages(MAX_PAGES * PER_PAGE + 247))
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: NOW.toISOString(),
    })
    assert.equal(r.code, 1)
    assert.match(r.out, /page cap truncated the window/)
    assert.match(r.out, new RegExp(`the API reports ${MAX_PAGES * PER_PAGE + 247}`))
    assert.match(r.out, new RegExp(`fetched only ${MAX_PAGES * PER_PAGE}`))
    assert.match(r.out, /raise MAX_PAGES/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI list-runs: the exact boundary (window total == cap) reports in full and exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-boundary-'))
  try {
    // The cap-exhausted walk fetched exactly the whole window:
    // MAX_PAGES full pages and total_count MAX_PAGES x PER_PAGE. The
    // guard must not false-alarm on the boundary - the patrol reports
    // the full window and exits 0 (tap #905's capped-and-complete
    // arm). The 2026-12-09 08:27Z live run hit this boundary class in
    // reverse: 1092 in-window runs against the then-10-page cap, the
    // red that raised MAX_PAGES to 30 in the first place.
    const { gh } = makeFakeGh(dir, capFullPages(MAX_PAGES * PER_PAGE))
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: NOW.toISOString(),
    })
    assert.equal(r.code, 0)
    const lines = r.out.trim().split('\n')
    assert.equal(lines.length, MAX_PAGES * PER_PAGE)
    // the OLDEST run of the LAST fetched page survives: it is exactly
    // the run a silent cap would drop first (fixture line must match
    // fullPage's construction: last run of page MAX_PAGES-1)
    const oldestId = 100000 + (MAX_PAGES - 1) * PER_PAGE + PER_PAGE - 1
    const oldestCreated = new Date(
      NOW.getTime() - (PER_PAGE - 1) * 1000 - (MAX_PAGES - 1) * 1000,
    ).toISOString()
    assert.ok(
      lines.includes(
        `${oldestId}\tHold Issue Guard\t${oldestCreated}\tbr-${MAX_PAGES - 1}-${PER_PAGE - 1}`,
      ),
    )
    assert.ok(!/# window_total|# page_runs/.test(r.out))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI list-runs: a capped walk with no total_count to verify against fails as unverified', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-unverified-'))
  try {
    // A stub or API variant that omits total_count cannot be checked
    // against the fetched total: the walk is reported unverified rather
    // than assumed complete, so no silent path remains either way (tap
    // #905's unverified-capped arm).
    const { gh } = makeFakeGh(dir, capFullPages(undefined))
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: NOW.toISOString(),
    })
    assert.equal(r.code, 1)
    assert.match(r.out, /page cap reached/)
    assert.match(r.out, /no window total to verify against/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI list-runs: the 2026-12-09 live window (1092 runs, old cap 1000) reports in full and exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-live-window-'))
  try {
    // Red-first for the cap raise itself: the window that reddened the
    // 2026-12-09 08:27Z patrol run was 1092 startup_failure runs (the
    // API's total_count for the 26h lookback), 92 past the old 10-page
    // cap of 1000. The window is 10 full pages + one 92-run partial
    // page (11 pages total, well under the raised 30-page cap), with
    // the API's total_count riding page 1. Against MAX_PAGES = 10 the
    // walk stops at the 10th full page with fetched 1000 < total 1092
    // and exits 1 on the truncation arm; against the raised cap it
    // walks to the partial page and reports all 1092 runs. This test
    // also pins the write-side truncation fix: a ~66 KiB report (the
    // old cap's own output size) is under the 64 KiB pipe buffer and
    // hid the process.exit() flush race, so the live window's larger
    // report is the first fixture to exercise it.
    const FULL_PAGES_FOR_WINDOW = 10
    const PARTIAL_RUNS = 92
    const pages = Array.from({ length: FULL_PAGES_FOR_WINDOW }, (_, i) =>
      fullPage(i, i === 0 ? 1092 : undefined),
    )
    // the partial 11th page: 92 runs, no window-total marker (only
    // page 1 carries it), raw page count 92 < PER_PAGE so the walk
    // terminates on the partial page.
    const partial = []
    for (let i = 0; i < PARTIAL_RUNS; i++) {
      const runId = 100000 + FULL_PAGES_FOR_WINDOW * PER_PAGE + i
      const created = new Date(
        NOW.getTime() - i * 1000 - FULL_PAGES_FOR_WINDOW * 1000,
      ).toISOString()
      partial.push(
        [runId, 'Hold Issue Guard', created, `br-${FULL_PAGES_FOR_WINDOW}-${i}`].join('\t'),
      )
    }
    pages.push('# page_runs 92\n' + partial.join('\n') + '\n')
    const { gh } = makeFakeGh(dir, pages)
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: NOW.toISOString(),
    })
    assert.equal(r.code, 0)
    const lines = r.out.trim().split('\n')
    assert.equal(lines.length, 1092)
    // the oldest run of the partial 11th page survives: it is the run
    // the old cap dropped (the burst-duration evidence the patrol
    // exists to keep).
    const oldestId = 100000 + FULL_PAGES_FOR_WINDOW * PER_PAGE + 91
    const oldestCreated = new Date(
      NOW.getTime() - 91 * 1000 - FULL_PAGES_FOR_WINDOW * 1000,
    ).toISOString()
    assert.ok(
      lines.includes(
        `${oldestId}\tHold Issue Guard\t${oldestCreated}\tbr-${FULL_PAGES_FOR_WINDOW}-91`,
      ),
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI list-runs: a report larger than the pipe buffer is not truncated by the process exit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-pipe-flush-'))
  try {
    // The write-side truncation the 2026-12-09 fix found: main() wrote
    // the report with stdout.write and the CLI entry called
    // process.exit() the moment main() returned. A pipe write past the
    // 64 KiB OS buffer is asynchronous in Node, so the exit killed the
    // queued remainder and the report arrived truncated (2542 of 3000
    // lines in the first red run of the boundary fixture above) with
    // exit code 0 - a silent truncation on exactly the write path the
    // walk's cap contract protects on the fetch path. The entry now
    // sets process.exitCode instead, letting the event loop drain
    // stdout before exit. This fixture sizes the report at MAX_PAGES
    // full pages (~160 KiB, 2.5x the pipe buffer) so the race is
    // deterministic: with process.exit() the tail is lost, with the
    // drain the full MAX_PAGES x PER_PAGE lines arrive.
    const { gh } = makeFakeGh(dir, capFullPages(MAX_PAGES * PER_PAGE))
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: NOW.toISOString(),
    })
    assert.equal(r.code, 0)
    const lines = r.out.trim().split('\n')
    assert.equal(lines.length, MAX_PAGES * PER_PAGE)
    // the LAST line of the report survives: the tail is what the exit
    // race cut (the head always flushes; only the queued remainder is
    // at risk).
    const lastId = 100000 + (MAX_PAGES - 1) * PER_PAGE + (PER_PAGE - 1)
    const lastCreated = new Date(NOW.getTime() - 99 * 1000 - (MAX_PAGES - 1) * 1000).toISOString()
    const lastLine = `${lastId}\tHold Issue Guard\t${lastCreated}\tbr-${MAX_PAGES - 1}-99`
    assert.equal(lines[lines.length - 1], lastLine)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI list-runs: a clean window (empty pages) prints nothing and exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cli-'))
  try {
    const { gh } = makeFakeGh(dir, ['# page_runs 0\n'])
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
  assert.match(ok.out, /PATROL_SUMMARY: \{"level":"info","status":"pass","run_count":"0","lookback_hours":26,"action":"unknown"\}/)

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

test('CLI: unknown mode exits 1', () => {
  const r = runCli(['nonsense'], { REPOSITORY: 'kubestellar/console' })
  assert.equal(r.code, 1)
  assert.match(r.out, /unknown mode 'nonsense'/)
})

// ── 9. Workflow wiring (drift pins) ─────────────────────────────────────────

test('the workflow half exists and wires the tested modes', () => {
  const wf = readFileSync(join(REPO_ROOT, '.github/workflows/startup-failure-patrol.yml'), 'utf8')
  assert.match(wf, /startup-failure-patrol\.mjs list-runs/)
  assert.match(wf, /startup-failure-patrol\.mjs patrol-body/)
  assert.match(wf, /startup-failure-patrol\.mjs clean-window-body/)
  assert.match(wf, /startup-failure-patrol\.mjs patrol-summary/)
  // the burst-class scope: no if: gate on a failure conclusion (the
  // comment block explains the deliberate absence; a gate would
  // reintroduce the blindness the patrol exists to fix)
  assert.ok(!/if:[^\n]*conclusion == 'failure'/.test(wf))
  // dedup searches the stable title
  assert.match(wf, /Workflow failure: pull_request_target startup_failure burst/)
  // the clean-window step is gated on run_count == '0' so the
  // tracker's close condition gets its all-clear
  assert.match(wf, /steps\.list\.outputs\.run_count == '0'/)
})

test('the watch table carries the patrol (the liveness inversion: a patrol that stops triggering pages)', () => {
  const liveness = readFileSync(join(REPO_ROOT, 'scripts/scheduled_workflow_liveness.sh'), 'utf8')
  assert.match(liveness, /startup-failure-patrol\.yml:Startup Failure Patrol:24:36/)
})

test('the runbook Detection section names the landed patrol', () => {
  const runbook = readFileSync(join(REPO_ROOT, 'docs/runbooks/pr-target-startup-failure.md'), 'utf8')
  assert.match(runbook, /startup-failure-patrol\.yml/)
  assert.match(runbook, /startup-failure-patrol\.mjs/)
})

test('the runbook Detection section teaches the cap-exhaustion contract (a capped window is fatal, never silent)', () => {
  const runbook = readFileSync(join(REPO_ROOT, 'docs/runbooks/pr-target-startup-failure.md'), 'utf8')
  // tap #905's contract, ported: the triage paragraph must tell a
  // responder what a cap-exhausted patrol run means and what to do
  // about it, so the red run is actionable rather than mysterious
  assert.match(runbook, /cap-exhausted walk.*also fatal,\s*never silent/s)
  assert.match(runbook, /compares the fetched total against the API's\s*own `total_count`/s)
  assert.match(runbook, /narrower `LOOKBACK_HOURS` or raise\s*`MAX_PAGES`/s)
})

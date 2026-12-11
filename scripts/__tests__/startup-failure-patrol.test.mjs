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
import { mkdtempSync, writeFileSync, rmSync, readFileSync, chmodSync, realpathSync, existsSync } from 'node:fs'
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
  newestFirstRuns,
  mdEscapeField,
  renderPatrolBody,
  renderCleanWindowBody,
  buildPatrolSummaryRecord,
  patrolStatus,
  hasMorePages,
  pageRunCount,
  RUNS_JQ,
  MAX_BUFFER_BYTES,
  PER_PAGE,
  DEFAULT_LOOKBACK_HOURS,
  PAGE_RUNS_PREFIX,
  MAX_PAGES,
  MAX_SLICES,
  ENUMERATION_ITEM_LIMIT,
  windowSlices,
  BODY_BYTE_BUDGET,
  buildPoliciesUrl,
  parsePolicyList,
  policyAllowsEvent,
  resolvePolicyCutoffMs,
  filterRunsAfterCutoff,
  DEFAULT_POLICY_CUTOFF_ISO,
} from '../lib/startup-failure-patrol.mjs'

// ── 11. stuck-queued-count (issue #25720, the
// run-that-never-starts class, the port of kubestellar-mcp's
// stuck-queued-count #1552 and docs' #7905) ─────────────────────────
//
// The section-11 symbols are imported dynamically (the same
// red-first discipline loadSelectExports established for section 10):
// a static import of a missing export is a module-level SyntaxError
// that fails the whole suite before ANY test runs, which would take
// the pre-existing green cases down with them and hide which contract
// arms fail. Each case imports through this helper and fails
// individually when the pristine lib lacks the export.
async function loadStuckQueuedExports() {
  const mod = await import('../lib/startup-failure-patrol.mjs')
  return {
    buildStuckQueuedUrl: mod.buildStuckQueuedUrl,
    stuckQueuedStatus: mod.stuckQueuedStatus,
    DEFAULT_STUCK_THRESHOLD_HOURS: mod.DEFAULT_STUCK_THRESHOLD_HOURS,
  }
}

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

test('constants: PER_PAGE 100, default lookback 26h, page-run marker prefix, slice-walk bounds', () => {
  assert.equal(PER_PAGE, 100)
  assert.equal(DEFAULT_LOOKBACK_HOURS, 26)
  assert.equal(PAGE_RUNS_PREFIX, '# page_runs ')
  assert.ok(MAX_BUFFER_BYTES > 1024 * 1024)
  // The slice-walk constants (the 2026-12-09 capped-run follow-up):
  // MAX_PAGES 30 x PER_PAGE 100 x MAX_SLICES 24 covers 72,000
  // in-window runs, three orders of magnitude above the largest
  // burst on record (1082); the enumeration ceiling is the API's
  // own filtered-query limit, verified live 2026-12-09.
  assert.equal(ENUMERATION_ITEM_LIMIT, 1000)
  assert.ok(MAX_PAGES * PER_PAGE > ENUMERATION_ITEM_LIMIT, 'one slice must be able to cover a full enumeration')
  assert.ok(MAX_SLICES >= 4, 'the slice walk must at least halve the window twice')
  // The body budget must leave room under GitHub's 65536-char limit
  // for the fixed sections and the truncation notice.
  assert.ok(BODY_BYTE_BUDGET < 65536 && BODY_BYTE_BUDGET > 50000)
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
  // Recovery closes the tracker (the recurring-report convention), with
  // this comment as the recorded evidence.
  assert.match(body, /closes the issue with this comment as the recorded evidence/)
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

/**
 * The fake gh: one scripted page per call, keyed by the URL's own
 * `&page=N` parameter AND (when an entry pins one) its `created=`
 * range (each execFileSync call is a fresh process, so an in-script
 * counter cannot persist across calls).
 *
 * Why key on the created range as well as the page number: the slice
 * walk issues the SAME page numbers against DIFFERENT created ranges
 * (every slice has a page 1), so a page-number-only key cannot give
 * two slices different fixtures, and a regression in the slice ranges
 * themselves (overlapping or dropped seconds, a slice count that no
 * longer covers the window) still passes - the fixture cannot
 * falsify the walk's slicing. Keying on both makes a wrong range an
 * unserved request (a failed query), which the CLI turns into a red
 * test instead of a silent pass.
 *
 * `pages` entries are either a string (served at the NEXT page
 * number - 1, 2, 3, ... in list order, any range: the whole-window
 * probe and the page-walk cases, whose ranges the test does not need
 * to distinguish) or a `{page, range, body}` object pinning its own
 * page number and a `range` substring the requested URL must carry
 * (the created=A..B slice bounds). The list is scanned in order and
 * the first entry whose page number matches AND whose pinned range
 * (when set) matches serves the request.
 *
 * A request beyond the scripted pages fails so a query-shape change
 * in the CLI is caught as a failed query, not silently satisfied.
 * The Actions-policy endpoints (`.../actions/policies` and
 * `.../actions/policies/<id>`) are served from `policy` so every
 * list-runs case exercises the real cutoff lookup rather than a
 * fallback: the default policy allows pull_request_target from
 * 2026-01-01, older than every run fixture, so untouched cases keep
 * their full windows. A case that pins an activation instant passes its
 * own `policy`; `policy: null` makes the lookup fail so the
 * POLICY_CUTOFF / default fallback is exercised.
 * @param {string} dir
 * @param {Array<string|{page: number, range: string, body: string}>} pages
 * @param {{created_at?: string, allow?: boolean, enforcement?: string}|null} [policy]
 */
function makeFakeGh(dir, pages, policy = undefined) {
  const gh = join(dir, 'gh')
  // Normalize to {page, range, body}: a bare string takes the next
  // sequential page number (the pre-range fixture's shape).
  let seq = 0
  const entries = pages.map((entry) => {
    if (typeof entry === 'string') {
      seq += 1
      return { page: seq, range: null, body: entry }
    }
    return entry
  })
  for (let i = 0; i < entries.length; i++) {
    writeFileSync(join(dir, 'page-' + i), entries[i].body)
  }
  // A flat if-chain, scanned in order: the first entry whose page
  // number matches AND whose pinned created range (when set) is a
  // substring of the requested URL serves the request. bash's `case`
  // cannot sit inside `[ ... ]`, so both the page comparison and the
  // range glob run inside one [[ ... ]] compound. Range-pinned arms are
  // emitted FIRST: the whole-window probe and the slice walk both
  // request page 1, and an unpinned page-1 arm would otherwise shadow
  // every slice's own page 1.
  const ordered = [
    ...entries.filter((entry) => entry.range !== null),
    ...entries.filter((entry) => entry.range === null),
  ]
  const arms = ordered
    .map((entry) => {
      const file = join(dir, 'page-' + entries.indexOf(entry))
      const rangeGuard = entry.range === null ? '' : ` && "$arg" == *"${entry.range}"*`
      return `      if [[ "$page" -eq ${entry.page}${rangeGuard} ]]; then cat "${file}"; exit 0; fi`
    })
    .join('\n')
  // The policy fixtures: a list response pointing at policy id 28092
  // and that policy's detail. `policy` null = the lookup must fail
  // (the fake gh exits 1 on the policies path) so the fallback arms are
  // reachable.
  const policyFixture =
    policy === null
      ? null
      : {
          created_at: (policy && policy.created_at) || '2026-01-01T00:00:00Z',
          allow: policy === undefined || policy.allow !== false,
          enforcement: (policy && policy.enforcement) || 'active',
        }
  const policyArms = policyFixture
    ? [
        '    repos/*/actions/policies/*)',
        `      cat "${join(dir, 'policy-detail')}"; exit 0 ;;`,
        '    repos/*/actions/policies)',
        `      cat "${join(dir, 'policy-list')}"; exit 0 ;;`,
      ]
    : [
        '    repos/*/actions/policies*)',
        '      echo "fake gh: policy lookup unavailable" >&2',
        '      exit 1 ;;',
      ]
  if (policyFixture) {
    writeFileSync(
      join(dir, 'policy-list'),
      JSON.stringify({
        total_count: 1,
        policies: [{ id: 28092, created_at: policyFixture.created_at, enforcement: policyFixture.enforcement }],
      }),
    )
    writeFileSync(
      join(dir, 'policy-detail'),
      JSON.stringify({
        id: 28092,
        created_at: policyFixture.created_at,
        enforcement: policyFixture.enforcement,
        rules: [
          {
            type: 'restrict_action_events',
            parameters: {
              allowed_events: policyFixture.allow
                ? ['issues', 'pull_request_target', 'workflow_dispatch']
                : ['issues', 'workflow_dispatch'],
            },
          },
        ],
      }),
    )
  }
  writeFileSync(
    gh,
    [
      '#!/bin/bash',
      'set -u',
      'for arg in "$@"; do',
      '  case "$arg" in',
      ...policyArms,
      '    repos/*/actions/runs*)',
      '      page=1',
      '      case "$arg" in',
      '        *"&page="*) page="${arg##*&page=}"; page="${page%%&*}";;',
      '      esac',
      arms,
      '      echo "fake gh: unexpected page request (page=$page arg=$arg)" >&2',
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

test('the patrol workflow check step carries the recorded SEARCH_TITLE env state (issue #25697)', () => {
  // The 9bc53c5 rewiring (#25598) replaced the inline dedup search at
  // five sites with the tested select-tracker mode. Four sites carried
  // SEARCH_TITLE into their step env; the patrol workflow's own check
  // step kept only GH_TOKEN and REPOSITORY (the pre-rewiring inline
  // code set the title inside the run block), so the mode exited 1 on
  // every patrol run from 2026-12-11 (run 48744897213, issue #25697).
  // The pin landed first in the recorded-broken state (#25699, constant
  // false) while the one-line workflow fix waited on a workflows-capable
  // lane; this PR is that lane, so the constant flips to true in the
  // same change that lands the env line, exactly as the false-state
  // failure message prescribes. The pin still holds the class in both
  // directions (the mp #1200 warning-first lesson, in assert form):
  // every OTHER select-tracker step must carry the env (those are
  // fixed and must stay fixed), and the check step must match the
  // constant below - true now that the env line is here - so neither
  // state can drift silently. If this test fails with the flip message,
  // the workflow env line was lost again.
  const CHECK_STEP_HAS_SEARCH_TITLE = true
  const wf = readFileSync(join(REPO_ROOT, '.github/workflows/startup-failure-patrol.yml'), 'utf8')
  // walk the workflow's steps the way the engine does: split on the
  // step bullet at 6-space indent
  const steps = wf.split(/^ {6}- /m).slice(1)
  assert.ok(steps.length > 0, 'the patrol workflow has steps to walk')
  const offenders = []
  let checkStepEnvHasTitle = null
  for (const step of steps) {
    if (!/startup-failure-patrol\.mjs select-tracker/.test(step)) continue
    // the step's env block: "env:" at 8-space step-key indent. The
    // block is collected by indent, not by a variables-only regex:
    // the landed fix (#25697 workflow half, PR #25698) binds
    // SEARCH_TITLE below a comment group inside the env block, and a
    // variables-only pattern cannot see past the comment lines - the
    // first cut of this pin read that exact shape as "no title" and
    // would have failed against the fix it was written to guard once
    // its constant flipped. A commented-out `SEARCH_TITLE:` line
    // still reads as absent: the match requires the variable at line
    // start, so a `#` before it cannot satisfy it.
    const envHeader = /\n {8}env:\n/.exec(step)
    let hasTitle = false
    if (envHeader !== null) {
      const envLines = step.slice(envHeader.index + envHeader[0].length).split('\n')
      for (const line of envLines) {
        if (line.trim() === '') continue
        const indent = line.length - line.trimStart().length
        if (indent <= 8) break // the env block ended (run:, the next step, ...)
        if (/^ {10}SEARCH_TITLE:/.test(line)) { hasTitle = true; break }
      }
    }
    const stepName = step.split('\n')[0].replace(/^name:\s*/, '')
    if (stepName === 'Check for existing open issue') {
      checkStepEnvHasTitle = hasTitle
      continue
    }
    if (!hasTitle) offenders.push(stepName)
  }
  // every site except the recorded-broken check step must carry the env
  assert.deepEqual(
    offenders,
    [],
    `select-tracker steps without SEARCH_TITLE in their env block: ${offenders.join(', ')} (the mode requires it; issue #25697)`,
  )
  // the check step's state must match the recorded constant
  assert.equal(
    checkStepEnvHasTitle,
    CHECK_STEP_HAS_SEARCH_TITLE,
    checkStepEnvHasTitle
      ? 'the check step carries SEARCH_TITLE as the constant expects (true since the workflow half landed): if this fails, CHECK_STEP_HAS_SEARCH_TITLE was flipped back to false on a head that still carries the env line (issue #25697)'
      : 'the check step still lacks SEARCH_TITLE (issue #25697, run 48744897213): the env line landed here and must not be dropped again - restore SEARCH_TITLE in the check step env block (the patrol reds daily without it)',
  )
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

// ── 10. select-tracker (issue #25598, the accepted
// console-marketplace#1245 class, console instance) ────────────────────────
//
// The extracted dedup selection: the five alerting workflow sites each
// pasted the same search-then-reduce block inline (the patrol's own
// workflow header named the copy: "the same shape
// workflow-failure-issue.yml's check step uses"), and nothing bound the
// copies together (.jscpd.json covers pkg/cmd Go only). These cases pin
// the mode's contract the way the inline sites' behavior was pinned by
// their own workflows' use, plus the stdout/stderr split and the
// dead-query exit the inline copies could not guarantee uniformly.

// The section-10 symbols are imported dynamically (not added to the
// static import at the top of this file) so the red-first property is
// observable per-case against a pristine lib: a static import of a
// missing export is a module-level SyntaxError that fails the whole
// suite before ANY test runs, which would hide which contract arms
// fail and take the 33 pre-existing green cases down with them. Each
// section-10 case imports through this helper and fails individually
// when the pristine lib lacks the export.
async function loadSelectExports() {
  const mod = await import('../lib/startup-failure-patrol.mjs')
  return {
    parseSelectResult: mod.parseSelectResult,
    buildSelectArgv: mod.buildSelectArgv,
    SELECT_JQ: mod.SELECT_JQ,
    DEFAULT_TRACKER_LABEL: mod.DEFAULT_TRACKER_LABEL,
  }
}

test('SELECT_JQ reduces exact-title matches to the oldest with a multi-match warning', async () => {
  const { SELECT_JQ, DEFAULT_TRACKER_LABEL } = await loadSelectExports()
  assert.ok(DEFAULT_TRACKER_LABEL !== undefined, 'DEFAULT_TRACKER_LABEL must be exported by the lib')
  // The jq program's shape: exact env-compare (the #13720 injection
  // hardening, preserved from the inline form), oldest-only reduce,
  // and the warning naming every match with a runbook citation.
  assert.ok(SELECT_JQ.includes('select(.title == env.SEARCH_TITLE)'))
  assert.ok(SELECT_JQ.includes('sort | .[0]'))
  assert.ok(SELECT_JQ.includes('title dedup matched'))
  assert.ok(SELECT_JQ.includes('acting on the oldest only'))
  assert.ok(SELECT_JQ.includes('env.DEDUP_RUNBOOK_URL'))
})

test('SELECT_JQ is a valid jq program with the reduce semantics the mode depends on', async () => {
  const { SELECT_JQ } = await loadSelectExports()
  // The CLI stubs never run jq (the fake gh serves the jq's OUTPUT, not
  // raw JSON), so a jq syntax error would pass every stubbed case and
  // die only inside a real workflow run - the same lesson the RUNS_JQ
  // validity case above records. Execute with the real jq when present.
  const jqPath = '/usr/bin/jq'
  let jqBin
  try {
    jqBin = realpathSync(jqPath)
  } catch {
    return
  }
  const env = {
    SEARCH_TITLE: 'Workflow failure: pull_request_target startup_failure burst',
    DEDUP_RUNBOOK_URL: 'docs/runbooks/scheduled-workflow-alert-gap-remaining.md',
  }
  const cases = [
    {
      input: JSON.stringify([
        { number: 1192, title: 'Workflow failure: pull_request_target startup_failure burst' },
        { number: 1238, title: 'Workflow failure: pull_request_target startup_failure burst' },
      ]),
      expect: [
        '[1192,"::warning::title dedup matched 2 open issues (1192, 1238); acting on the oldest only - see docs/runbooks/scheduled-workflow-alert-gap-remaining.md on tracker flaps"]',
      ],
    },
    {
      input: JSON.stringify([
        { number: 41, title: 'Workflow failure: pull_request_target startup_failure burst' },
        { number: 90, title: 'A different title that merely contains words' },
      ]),
      expect: ['[41]'],
    },
    {
      input: JSON.stringify([
        { number: 90, title: 'A different title that merely contains words' },
      ]),
      expect: ['[]'],
    },
  ]
  for (const { input, expect } of cases) {
    const res = spawnSync(jqBin, ['-c', SELECT_JQ], { encoding: 'utf8', input, env })
    if (res.error) return
    assert.equal(res.status, 0, `jq rejected SELECT_JQ: ${res.stderr}`)
    assert.deepEqual(
      (res.stdout || '').split('\n').filter((l) => l !== ''),
      expect,
    )
  }
})

test('parseSelectResult: pair, single, empty, and the unparseable shapes', async () => {
  const { parseSelectResult } = await loadSelectExports()
  assert.ok(typeof parseSelectResult === 'function', 'parseSelectResult must be exported by the lib')
  // [number, warning] pair
  assert.deepEqual(parseSelectResult('[1192,"::warning::matched 2"]'), {
    number: '1192',
    warning: '::warning::matched 2',
  })
  // single match: bare number array
  assert.deepEqual(parseSelectResult('[41]'), { number: '41', warning: null })
  // no match: empty array is a KNOWN shape (no open tracker), not an
  // error - empty stdout, exit 0
  assert.deepEqual(parseSelectResult('[]'), { number: '', warning: null })
  // unparseable / wrong-shaped output: nulls so the CLI fails loudly
  assert.deepEqual(parseSelectResult('not json'), { number: null, warning: null })
  assert.deepEqual(parseSelectResult('{"number": 7}'), { number: null, warning: null })
  assert.deepEqual(parseSelectResult('[1,2,3]'), { number: null, warning: null })
  assert.deepEqual(parseSelectResult('["only-a-string"]'), { number: null, warning: null })
})

test('buildSelectArgv: the exact inline-block shape, env-var label default', async () => {
  const { buildSelectArgv, DEFAULT_TRACKER_LABEL, SELECT_JQ } = await loadSelectExports()
  assert.ok(typeof buildSelectArgv === 'function', 'buildSelectArgv must be exported by the lib')
  const argv = buildSelectArgv('kubestellar/console', 'T')
  assert.deepEqual(argv, [
    'issue', 'list',
    '--repo', 'kubestellar/console',
    '--state', 'open',
    '--label', DEFAULT_TRACKER_LABEL,
    '--search', 'in:title "T"',
    '--json', 'number,title',
    '--jq', SELECT_JQ,
  ])
  assert.equal(DEFAULT_TRACKER_LABEL, 'workflow-failure')
  // label override (main-broken's incident label)
  const over = buildSelectArgv('kubestellar/console', 'T', 'incident')
  assert.ok(over.includes('--label'), 'incident')
})

// A fake gh that answers ONLY a `gh issue list` invocation (the jq's
// OUTPUT is what gh prints after applying --jq, so the fixture pins
// the reduce-to-one result rather than re-implementing gh's filter
// application - the same stubbing discipline the marketplace sibling
// used). argv recorded to <dir>/gh.argv so the query shape is
// assertable; anything else fails the stub so a mode regression that
// switches subcommands is caught.
function makeFakeIssueGh(dir, output, exitCode = 0) {
  const gh = join(dir, 'gh')
  writeFileSync(
    gh,
    [
      '#!/bin/bash',
      'printf \'%s\n\' "$*" > "' + join(dir, 'gh.argv') + '"',
      'if [ "$1" != "issue" ] || [ "$2" != "list" ]; then',
      '  echo "unexpected gh invocation: $*" >&2',
      '  exit 99',
      'fi',
      'printf \'%s\' ' + JSON.stringify(output).replaceAll("'", "'\\''"),
      'exit ' + exitCode,
      '',
    ].join('\n'),
  )
  chmodSync(gh, 0o755)
  return gh
}

test('CLI select-tracker: multi-match reduces to the oldest, warning on stderr only', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-select-multi-'))
  try {
    const gh = makeFakeIssueGh(
      dir,
      '[1192,"::warning::title dedup matched 2 open issues (1192, 1238); acting on the oldest only - see docs/runbooks/scheduled-workflow-alert-gap-remaining.md on tracker flaps"]',
    )
    // spawn separated (not runCli, which merges stderr into out) so
    // the stdout/stderr split itself is under assertion: the warning
    // must never ride stdout, because a caller capturing stdout as
    // its issue number would break on it
    const res = spawnSync('node', [CLI, 'select-tracker'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        REPOSITORY: 'kubestellar/console',
        SEARCH_TITLE: 'Workflow failure: pull_request_target startup_failure burst',
        GH: gh,
      },
    })
    assert.equal(res.status, 0)
    assert.equal((res.stdout || '').trim(), '1192')
    assert.match(res.stderr || '', /title dedup matched 2 open issues \(1192, 1238\)/)
    assert.match(res.stderr || '', /acting on the oldest only/)
    // the query shape: the exact inline-block argv
    const argv = readFileSync(join(dir, 'gh.argv'), 'utf8')
    assert.ok(argv.includes('issue list'))
    assert.ok(argv.includes('--repo kubestellar/console'))
    assert.ok(argv.includes('--state open'))
    assert.ok(argv.includes('--label workflow-failure'))
    assert.ok(argv.includes('in:title'))
    assert.ok(argv.includes('--json number,title'))
    assert.ok(argv.includes('select(.title == env.SEARCH_TITLE)'))
    assert.ok(argv.includes('sort | .[0]'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI select-tracker: single match prints the number, no warning anywhere', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-select-single-'))
  try {
    const gh = makeFakeIssueGh(dir, '[41]')
    const res = spawnSync('node', [CLI, 'select-tracker'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        REPOSITORY: 'kubestellar/console',
        SEARCH_TITLE: 'Workflow failure: pull_request_target startup_failure burst',
        GH: gh,
      },
    })
    assert.equal(res.status, 0)
    assert.equal((res.stdout || '').trim(), '41')
    assert.equal(res.stderr || '', '')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI select-tracker: no open tracker prints nothing and exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-select-none-'))
  try {
    const gh = makeFakeIssueGh(dir, '[]')
    const res = spawnSync('node', [CLI, 'select-tracker'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        REPOSITORY: 'kubestellar/console',
        SEARCH_TITLE: 'No such title',
        GH: gh,
      },
    })
    assert.equal(res.status, 0)
    assert.equal((res.stdout || '').trim(), '')
    assert.equal(res.stderr || '', '')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI select-tracker: a failed query exits 1 naming repo and title', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-select-dead-'))
  try {
    const gh = makeFakeIssueGh(dir, 'gh: HTTP 403', 1)
    const res = spawnSync('node', [CLI, 'select-tracker'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        REPOSITORY: 'kubestellar/console',
        SEARCH_TITLE: 'Workflow failure: pull_request_target startup_failure burst',
        GH: gh,
      },
    })
    assert.equal(res.status, 1)
    assert.match(res.stderr || '', /gh issue list failed for repo=kubestellar\/console/)
    assert.match(
      res.stderr || '',
      /title="Workflow failure: pull_request_target startup_failure burst"/,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI select-tracker: an unparseable result exits 1 (a corrupt dedup never reads as no-open-issue)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-select-corrupt-'))
  try {
    const gh = makeFakeIssueGh(dir, 'total nonsense')
    const res = spawnSync('node', [CLI, 'select-tracker'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        REPOSITORY: 'kubestellar/console',
        SEARCH_TITLE: 'T',
        GH: gh,
      },
    })
    assert.equal(res.status, 1)
    assert.match(res.stderr || '', /unparseable gh issue list result/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI select-tracker: missing SEARCH_TITLE exits 1 before any query', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-select-noenv-'))
  try {
    const gh = makeFakeIssueGh(dir, '[1]')
    const res = spawnSync('node', [CLI, 'select-tracker'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        REPOSITORY: 'kubestellar/console',
        // SEARCH_TITLE deliberately absent
        GH: gh,
      },
    })
    assert.equal(res.status, 1)
    assert.match(res.stderr || '', /missing required env var SEARCH_TITLE/)
    // the guard must fire before any gh call: no argv recorded
    assert.ok(!existsSync(join(dir, 'gh.argv')), 'the guard must fire before any gh call')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI select-tracker: LABEL override reaches the query argv', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-select-label-'))
  try {
    const gh = makeFakeIssueGh(dir, '[7]')
    const res = spawnSync('node', [CLI, 'select-tracker'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        REPOSITORY: 'kubestellar/console',
        SEARCH_TITLE: 'T',
        LABEL: 'incident',
        GH: gh,
      },
    })
    assert.equal(res.status, 0)
    assert.equal((res.stdout || '').trim(), '7')
    const argv = readFileSync(join(dir, 'gh.argv'), 'utf8')
    assert.ok(argv.includes('--label incident'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ── 11. Policy-activation cutoff (the 2026-12-10 re-filing fix) ────────────
//
// On 2026-12-10 the patrol re-filed a settled burst in five repos: the
// 26-hour lookback still held runs created 15:01-15:14Z on 2026-12-09,
// before the repository policy that allows pull_request_target was
// created at 15:27Z. The cutoff below drops those runs so the burst
// gate carries "at least one post-policy startup_failure" by
// construction, and the workflow's existing open-tracker dedupe handles
// repeats. These cases pin (a) pre-policy-only windows file nothing,
// (b) an open tracker is commented on/closed rather than duplicated,
// and (c) a genuine post-policy run still files.

const POLICY_NOW = new Date('2026-12-10T08:30:00Z')
const POLICY_ACTIVATED = '2026-12-09T15:27:20Z'

function policyDetail(createdAt, { allow = true, enforcement = 'active' } = {}) {
  return {
    id: 28092,
    created_at: createdAt,
    enforcement,
    rules: [
      {
        type: 'restrict_action_events',
        parameters: {
          allowed_events: allow ? ['issues', 'pull_request_target'] : ['issues'],
        },
      },
    ],
  }
}

test('buildPoliciesUrl/buildPolicyUrl name the policy list and detail endpoints', () => {
  assert.equal(buildPoliciesUrl('kubestellar/console'), 'repos/kubestellar/console/actions/policies')
  assert.equal(
    buildPoliciesUrl('kubestellar/console') + '/28092',
    'repos/kubestellar/console/actions/policies/28092',
  )
})

test('parsePolicyList keeps id/created_at/enforcement and throws on a malformed response', () => {
  const list = parsePolicyList(
    JSON.stringify({
      total_count: 1,
      policies: [{ id: 28092, created_at: POLICY_ACTIVATED, enforcement: 'active' }],
    }),
  )
  assert.deepEqual(list, [{ id: 28092, created_at: POLICY_ACTIVATED, enforcement: 'active' }])
  assert.throws(() => parsePolicyList('not json'))
  assert.throws(() => parsePolicyList(JSON.stringify({ total_count: 0 })))
})

test('policyAllowsEvent: only an allow-list naming the event permits it', () => {
  assert.equal(policyAllowsEvent(policyDetail(POLICY_ACTIVATED)), true)
  assert.equal(policyAllowsEvent(policyDetail(POLICY_ACTIVATED, { allow: false })), false)
  assert.equal(policyAllowsEvent({ rules: [{ type: 'other', parameters: {} }] }), false)
  assert.equal(policyAllowsEvent(null), false)
})

test('resolvePolicyCutoffMs: the EARLIEST active enabling policy sets the cutoff', () => {
  const ms = resolvePolicyCutoffMs([
    policyDetail('2026-12-09T16:00:00Z'),
    policyDetail(POLICY_ACTIVATED),
  ])
  assert.equal(ms, Date.parse(POLICY_ACTIVATED))
  // A disallowing or inactive policy contributes nothing.
  assert.equal(resolvePolicyCutoffMs([policyDetail(POLICY_ACTIVATED, { allow: false })]), null)
  assert.equal(resolvePolicyCutoffMs([policyDetail(POLICY_ACTIVATED, { enforcement: 'disabled' })]), null)
  assert.equal(resolvePolicyCutoffMs([]), null)
  assert.equal(resolvePolicyCutoffMs(null), null)
})

test('filterRunsAfterCutoff drops settled history, keeps post-policy runs and markers', () => {
  const tsv =
    '# window_total 3\n# page_runs 3\n' +
    '1\tHold Issue Guard\t2026-12-09T15:01:24Z\tbr\n' +
    '2\tHold Issue Guard\t2026-12-09T15:27:20Z\tbr\n' +
    '3\tGreetings\t2026-12-09T16:00:00Z\tbr\n' +
    '4\tGreetings\tnot-a-date\tbr\n'
  const out = filterRunsAfterCutoff(tsv, Date.parse(POLICY_ACTIVATED))
  const lines = out.trim().split('\n')
  // Markers pass through; the exact-cutoff run is kept; the malformed
  // timestamp cannot be shown post-policy, so it is dropped.
  assert.ok(lines.includes('# window_total 3'))
  assert.ok(lines.includes('# page_runs 3'))
  assert.ok(!out.includes('\t2026-12-09T15:01:24Z\t'))
  assert.ok(out.includes('\t2026-12-09T15:27:20Z\t'))
  assert.ok(out.includes('\t2026-12-09T16:00:00Z\t'))
  assert.ok(!out.includes('not-a-date'))
})

// A one-page window fixture: the whole-window probe and the page walk
// both read page 1, and the marker counts keep the walk's completeness
// check satisfied.
function onePage(runs) {
  return [`# window_total ${runs.length}`, `# page_runs ${runs.length}`, ...runs].join('\n') + '\n'
}

test('CLI list-runs: runs entirely before the policy activation file no issue (a)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cutoff-'))
  try {
    const page = onePage([
      '48333781976\tHold Issue Guard\t2026-12-09T15:14:28Z\tops/dec9',
      '48331261922\tHold Issue Guard\t2026-12-09T15:02:28Z\tscanner/fix-25602',
    ])
    const { gh } = makeFakeGh(dir, [page], { created_at: POLICY_ACTIVATED })
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: POLICY_NOW.toISOString(),
    })
    assert.equal(r.code, 0, r.out)
    // Empty stdout => run_count 0 => the workflow's clean-window path,
    // never an issue: the settled history must not count toward a burst.
    assert.equal(r.out.trim(), '')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI list-runs: a genuine post-policy startup_failure still files (c)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cutoff-'))
  try {
    const page = onePage([
      '1\tHold Issue Guard\t2026-12-09T15:01:24Z\tbr-old',
      '2\tGreetings\t2026-12-09T16:00:00Z\tbr-new',
    ])
    const { gh } = makeFakeGh(dir, [page], { created_at: POLICY_ACTIVATED })
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: POLICY_NOW.toISOString(),
    })
    assert.equal(r.code, 0, r.out)
    const lines = r.out.trim().split('\n').filter(Boolean)
    assert.equal(lines.length, 1)
    assert.match(lines[0], /^2\tGreetings\t2026-12-09T16:00:00Z\tbr-new$/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI list-runs: an unreadable policy endpoint falls back to POLICY_CUTOFF', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cutoff-'))
  try {
    const page = onePage(['1\tHold Issue Guard\t2026-12-09T15:01:24Z\tbr-old'])
    const { gh } = makeFakeGh(dir, [page], null)
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: POLICY_NOW.toISOString(),
      POLICY_CUTOFF: POLICY_ACTIVATED,
    })
    assert.equal(r.code, 0, r.out)
    // No TSV run line survives the fallback cutoff (runCli concatenates
    // stderr, where the loud fallback warning lives).
    assert.ok(!r.out.includes('\t2026-12-09T15:01:24Z\t'))
    // The fallback is loud: a silent one would hide a token change that
    // pins the cutoff to the built-in default.
    assert.match(r.out, /policy lookup failed/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI list-runs: with no policy and no override, the default cutoff still drops settled history', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cutoff-'))
  try {
    const page = onePage(['1\tHold Issue Guard\t2026-12-09T15:01:24Z\tbr-old'])
    const { gh } = makeFakeGh(dir, [page], null)
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: POLICY_NOW.toISOString(),
    })
    assert.equal(r.code, 0, r.out)
    assert.ok(!r.out.includes('\t2026-12-09T15:01:24Z\t'))
    assert.ok(Number.isFinite(Date.parse(DEFAULT_POLICY_CUTOFF_ISO)))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI list-runs: a malformed POLICY_CUTOFF exits 1 instead of widening the window', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cutoff-'))
  try {
    const page = onePage(['1\tHold Issue Guard\t2026-12-09T15:01:24Z\tbr-old'])
    const { gh } = makeFakeGh(dir, [page], null)
    const r = runCli(['list-runs'], {
      REPOSITORY: 'kubestellar/console',
      GH: gh,
      NOW: POLICY_NOW.toISOString(),
      POLICY_CUTOFF: 'not-a-date',
    })
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /invalid POLICY_CUTOFF 'not-a-date'/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the workflow dedupes an open tracker (comment) instead of filing, and closes it on a clean window (b)', () => {
  const wf = readFileSync(join(REPO_ROOT, '.github/workflows/startup-failure-patrol.yml'), 'utf8')
  // The comment path is gated on an existing open tracker AND a burst;
  // the open path on no tracker AND a burst: they are mutually
  // exclusive, so a second patrol cannot file a duplicate.
  assert.match(wf, /if: steps\.list\.outputs\.run_count != '0' && steps\.check\.outputs\.exists == 'true'/)
  assert.match(wf, /if: steps\.list\.outputs\.run_count != '0' && steps\.check\.outputs\.exists == 'false'/)
  // Recovery closes the tracker only on a clean window, after the
  // evidence comment.
  assert.match(wf, /gh issue close "\$EXISTING" --repo "\$REPOSITORY" --reason completed/)
  assert.match(wf, /if: steps\.list\.outputs\.run_count == '0'/)
})

test('every select-tracker invocation in this workflow sits in a step whose env: block binds SEARCH_TITLE', () => {
  // The #25697 regression: 9bc53c5d8 rewired the check step to the
  // mode and dropped its inline `export SEARCH_TITLE` without
  // re-adding the value in the step's env: map (the clean-window
  // step below it got its copy), so every scheduled run after the
  // merge failed at "missing required env var SEARCH_TITLE" before
  // any query. Nothing existing caught it: the wiring pin above
  // matched on the mode invocation, and the drift gate compares
  // run: blocks only - env: maps are deliberately out of its scope.
  // This pin walks each select-tracker invocation up to its owning
  // step's header and requires the binding in that step's env: map,
  // so the same class of drop fails CI instead of the next
  // scheduled patrol.
  const wf = readFileSync(join(REPO_ROOT, '.github/workflows/startup-failure-patrol.yml'), 'utf8')
  const lines = wf.split('\n')
  const invocationRe = /startup-failure-patrol\.mjs select-tracker/
  const invocationLines = []
  lines.forEach((line, idx) => {
    if (invocationRe.test(line)) invocationLines.push(idx)
  })
  assert.ok(
    invocationLines.length >= 2,
    'expected at least two select-tracker invocations (burst check + clean-window); ' +
      `found ${invocationLines.length} - the rewiring regressed (issue #25598)`,
  )
  for (const idx of invocationLines) {
    // Walk upwards past the run: block header to the step's start
    // (- name:), collecting the env: header between them if one
    // exists (env: sits between the step name and run: in this
    // workflow's steps, but is matched by structure, not position:
    // the first env: line above the run: header belongs to this
    // step because the step header stops the walk).
    let cursor = idx
    let envHeader = null
    while (cursor > 0) {
      cursor -= 1
      const text = lines[cursor]
      if (/^\s*-[ ]name:/.test(text)) break
      if (envHeader === null && /^\s{6,10}env:\s*$/.test(text)) envHeader = cursor
    }
    assert.notEqual(
      envHeader, null,
      `the step owning select-tracker at line ${idx + 1} declares no env: map ` +
        '(issue #25697: select-tracker reads SEARCH_TITLE via requireEnv and exits 1 ' +
        'without it, so the step must bind the value in env:)',
    )
    // Collect the env: block's lines (indent-greater, until dedent).
    const envIndent = lines[envHeader].length - lines[envHeader].trimStart().length
    const envBlock = []
    let scan = envHeader + 1
    while (scan < lines.length) {
      const text = lines[scan]
      if (text.trim() === '') { scan += 1; continue }
      const indent = text.length - text.trimStart().length
      if (indent <= envIndent) break
      envBlock.push(text)
      scan += 1
    }
    assert.ok(
      envBlock.length > 0,
      `the env: block of the step owning select-tracker at line ${idx + 1} is empty`,
    )
    // The stuck-queued step (#25720's workflow half) searches its own
    // stable title, not the burst tracker's: a different class files a
    // different tracker. The #25697 invariant the walk guards is the
    // BINDING itself (select-tracker reads SEARCH_TITLE via requireEnv
    // and exits 1 without it), so the pin accepts either stable title
    // this workflow deduplicates against.
    const STABLE_TRACKER_TITLES = [
      'Workflow failure: pull_request_target startup_failure burst',
      'Workflow failure: run stuck in queued and never started',
    ]
    assert.ok(
      envBlock.some((l) =>
        STABLE_TRACKER_TITLES.some((t) =>
          new RegExp(`^\\s+SEARCH_TITLE:\\s*"?${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(l),
        ),
      ),
      `the env: block of the step owning select-tracker at line ${idx + 1} does not ` +
        'bind SEARCH_TITLE to one of the stable tracker titles (issue #25697)',
    )
  }
})

// ── 11. stuck-queued-count (issue #25720, the
// run-that-never-starts class) ────────────────────────────────────────────
//
// A run that enters `queued` and never starts has no conclusion, no
// jobs and no events, so no other detector in this repository can
// see it: stuck-detection.yml queries runs with status ==
// "in_progress" (a never-started run has no in_progress run either),
// the liveness patrol reads each workflow's newest run created_at (a
// zombie queued run UPDATES that timestamp, so a stuck workflow
// reads as alive), list-runs queries runs that CONCLUDED
// startup_failure, and workflow-failure-issue.yml fires on a
// completed run's failure conclusion. This repository carries 35
// such runs (oldest 2026-03-05, all zero jobs, measured live
// 2026-12-11 on issue #25720). The worst case is a PR-gating
// workflow stuck this way: a pending check no gate can red silently
// blocking the merge. These cases pin the mode's contract: the query
// shape (the repository-wide runs endpoint, status=queued,
// server-side upper-bound window, total_count as the count), the
// exit polarity (a non-zero count is the DETECTED state and still
// exits 0 - the alarm branch is the caller's; a failed or
// unparsable query exits 1 with no count line, so a dead query can
// never read as a clean window), the threshold guard (malformed
// STUCK_THRESHOLD_HOURS fails loudly), and the status vocabulary.

// A fake gh that answers ONLY the stuck-queued `gh api` invocation.
// argv recorded to <dir>/gh.argv so the query shape (the
// repository-wide runs endpoint, status=queued, the server-side
// upper-bound window, per_page=1, the .total_count projection) is
// assertable; anything else fails the stub so a mode regression that
// switches endpoints is caught.
function makeFakeStuckGh(dir, output, exitCode = 0) {
  const gh = join(dir, 'gh')
  writeFileSync(
    gh,
    [
      '#!/bin/bash',
      'printf \'%s\n\' "$*" > "' + join(dir, 'gh.argv') + '"',
      'if [ "$1" != "api" ]; then',
      '  echo "unexpected gh invocation: $*" >&2',
      '  exit 99',
      'fi',
      'printf \'%s\' ' + JSON.stringify(String(output)).replaceAll("'", "'\\''"),
      'exit ' + exitCode,
      '',
    ].join('\n'),
  )
  chmodSync(gh, 0o755)
  return gh
}

// The stuck-queued spawn shape: separated stdout/stderr (not runCli,
// which merges them) so the no-count-line-on-a-dead-query contract is
// under assertion - a caller parsing run_count must break on a dead
// query, never read a partial or stale value as a window.
function runStuckCli(gh, env) {
  return spawnSync('node', [CLI, 'stuck-queued-count'], {
    encoding: 'utf8',
    env: { ...process.env, GH: gh, ...env },
  })
}

test('buildStuckQueuedUrl targets the repository-wide runs endpoint, status=queued, upper-bound window, per_page=1', async () => {
  const { buildStuckQueuedUrl } = await loadStuckQueuedExports()
  assert.equal(
    buildStuckQueuedUrl('kubestellar/console', '2026-12-08T06:00:00Z'),
    'repos/kubestellar/console/actions/runs?status=queued&created=*..2026-12-08T06:00:00Z&per_page=1',
  )
})

test('no workflow filter: the stuck-run class spans every workflow in the repository', async () => {
  const { buildStuckQueuedUrl } = await loadStuckQueuedExports()
  // Pinning one workflow would read as a clean window while a zombie
  // sat on every other workflow: this repository's 35 live instances
  // cover 24 distinct workflows (Hold Issue Guard, Triage Command,
  // Netlify Deploy Failure Reporter, CodeQL, GA4 Error Monitor and
  // more). The URL must carry the repository-wide runs path with no
  // workflow segment and no event filter - unlike buildRunsUrl, whose
  // class is one event.
  const url = buildStuckQueuedUrl('kubestellar/console', '2026-12-08T06:00:00Z')
  assert.ok(url.startsWith('repos/kubestellar/console/actions/runs?'))
  assert.ok(!url.includes('/actions/workflows/'))
  assert.ok(!url.includes('event='))
})

test('the default threshold is 6h, independent of the lookback window', async () => {
  const { DEFAULT_STUCK_THRESHOLD_HOURS } = await loadStuckQueuedExports()
  assert.equal(DEFAULT_STUCK_THRESHOLD_HOURS, 6)
  assert.notEqual(DEFAULT_STUCK_THRESHOLD_HOURS, DEFAULT_LOOKBACK_HOURS)
  assert.notEqual(DEFAULT_STUCK_THRESHOLD_HOURS, 24)
})

test('stuckQueuedStatus: only a well-formed 0 reads as clean; unknown never reads as a window', async () => {
  const { stuckQueuedStatus } = await loadStuckQueuedExports()
  assert.equal(stuckQueuedStatus(0), 'clean')
  assert.equal(stuckQueuedStatus('0'), 'clean')
  assert.equal(stuckQueuedStatus(1), 'stuck')
  assert.equal(stuckQueuedStatus('35'), 'stuck')
  assert.equal(stuckQueuedStatus('unknown'), 'query_error')
  assert.equal(stuckQueuedStatus(''), 'query_error')
  assert.equal(stuckQueuedStatus(undefined), 'query_error')
  assert.equal(stuckQueuedStatus('NaN'), 'query_error')
  assert.equal(stuckQueuedStatus(-1), 'query_error')
})

test('CLI stuck-queued-count: a stuck window prints run_count, status, and exits 0 (the alarm branch is the caller\'s)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-stuck-count-'))
  try {
    const gh = makeFakeStuckGh(dir, '35')
    const res = runStuckCli(gh, { REPOSITORY: 'kubestellar/console' })
    assert.equal(res.status, 0)
    assert.deepEqual((res.stdout || '').trim().split('\n'), [
      'run_count=35',
      'status=stuck',
    ])
    // the query shape: the repository-wide runs endpoint, status=
    // queued, the server-side upper-bound window, per_page=1, and
    // the total_count projection
    const argv = readFileSync(join(dir, 'gh.argv'), 'utf8')
    assert.ok(argv.includes('api'))
    assert.ok(argv.includes('repos/kubestellar/console/actions/runs'))
    assert.match(argv, /status=queued/)
    assert.match(argv, /created=\*\.\.\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/)
    assert.ok(argv.includes('per_page=1'))
    assert.ok(argv.includes('--jq .total_count'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-count: a clean window (zero stuck runs) prints run_count=0, status=clean, exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-stuck-clean-'))
  try {
    const gh = makeFakeStuckGh(dir, '0')
    const res = runStuckCli(gh, { REPOSITORY: 'kubestellar/console' })
    assert.equal(res.status, 0)
    assert.deepEqual((res.stdout || '').trim().split('\n'), [
      'run_count=0',
      'status=clean',
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-count: a failed query exits 1 with NO count line on stdout', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-stuck-dead-'))
  try {
    const gh = makeFakeStuckGh(dir, 'gh: HTTP 403', 1)
    const res = runStuckCli(gh, { REPOSITORY: 'kubestellar/console' })
    assert.equal(res.status, 1)
    // no count line: a caller parsing run_count must break on a dead
    // query, never read a partial or stale value as a window
    assert.doesNotMatch(res.stdout || '', /run_count=/)
    assert.match(res.stderr || '', /stuck-queued-count: gh api failed/)
    assert.match(res.stderr || '', /repo=kubestellar\/console status=queued/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-count: an unparsable response exits 1 rather than printing as a count', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-stuck-bad-'))
  try {
    // total_count is a JSON number; anything non-numeric is a
    // corrupt or stub-drifted response and fails loudly rather than
    // reading as a clean window. The diagnostic must name the mode
    // and its query context (status=queued), so an operator reading
    // the failure knows which detector died.
    const gh = makeFakeStuckGh(dir, 'not-a-number')
    const res = runStuckCli(gh, { REPOSITORY: 'kubestellar/console' })
    assert.equal(res.status, 1)
    assert.doesNotMatch(res.stdout || '', /run_count=/)
    assert.match(res.stderr || '', /stuck-queued-count: gh api failed for repo=kubestellar\/console status=queued/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-count: a missing gh binary exits 1 (the dead-query path a missing binary takes)', () => {
  const res = runStuckCli('/nonexistent/gh', { REPOSITORY: 'kubestellar/console' })
  assert.equal(res.status, 1)
  assert.match(res.stderr || '', /stuck-queued-count: gh api failed for repo=kubestellar\/console status=queued/)
})

test('CLI stuck-queued-count: missing REPOSITORY exits 1', () => {
  const res = runStuckCli('gh', {})
  assert.equal(res.status, 1)
  assert.match(res.stderr || '', /missing required env var REPOSITORY/)
  // the mode-scoped diagnostic must not have been reached: the env
  // guard fires before any query, so the stuck-queued context line
  // cannot appear
  assert.doesNotMatch(res.stderr || '', /status=queued/)
})

test('CLI stuck-queued-count: invalid STUCK_THRESHOLD_HOURS exits 1 rather than widening or narrowing the window', () => {
  const res = runStuckCli('gh', {
    REPOSITORY: 'kubestellar/console',
    STUCK_THRESHOLD_HOURS: 'NaN',
  })
  assert.equal(res.status, 1)
  assert.match(res.stderr || '', /invalid STUCK_THRESHOLD_HOURS 'NaN'/)
})

test('CLI stuck-queued-count: NOW overrides the window clock so the server-side upper bound is testable', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-stuck-now-'))
  try {
    const gh = makeFakeStuckGh(dir, '3')
    const res = runStuckCli(gh, {
      REPOSITORY: 'kubestellar/console',
      NOW: NOW.toISOString(),
    })
    assert.equal(res.status, 0)
    const argv = readFileSync(join(dir, 'gh.argv'), 'utf8')
    // 6h before the pinned clock (2026-12-08T12:00:00Z): the
    // upper-bound window boundary is derived from the same env clock
    // every other mode reads, so the mode cannot drift onto a
    // different clock shape
    assert.ok(argv.includes('created=*..2026-12-08T06:00:00Z'), `window boundary not 6h before NOW: ${argv}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-count: a custom STUCK_THRESHOLD_HOURS moves the window boundary', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-stuck-custom-'))
  try {
    const gh = makeFakeStuckGh(dir, '3')
    const res = runStuckCli(gh, {
      REPOSITORY: 'kubestellar/console',
      NOW: NOW.toISOString(),
      STUCK_THRESHOLD_HOURS: '48',
    })
    assert.equal(res.status, 0)
    const argv = readFileSync(join(dir, 'gh.argv'), 'utf8')
    assert.ok(argv.includes('created=*..2026-12-06T12:00:00Z'), `window boundary not 48h before NOW: ${argv}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI: the unknown-mode message lists stuck-queued-count', () => {
  const r = runCli(['nonsense'], { REPOSITORY: 'kubestellar/console' })
  assert.equal(r.code, 1)
  assert.match(r.out, /stuck-queued-count/)
})

/**
 * Unit tests for scripts/lib/startup-failure-patrol.mjs — part 1 of the
 * console-side startup-failure patrol suite (core: the lib's query,
 * filter, render and summary contracts, plus the workflow wiring pins).
 *
 * Split from the single-file suite by console#25704 (a mechanical
 * split: no behaviour change, tests move with the code they cover).
 * The suite's shared scaffold (CLI path, pinned clock, runCli, the
 * range-keyed fake gh) lives in startup-failure-patrol.helpers.mjs.
 * The other parts:
 *   - startup-failure-patrol.walk.test.mjs (the CLI list-runs walk)
 *   - startup-failure-patrol.select-tracker.test.mjs (section 10)
 *   - startup-failure-patrol.cutoff.test.mjs (sections 11: the
 *     policy-activation cutoff and stuck-queued-count)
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
 *   node --test scripts/__tests__/startup-failure-patrol.core.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { realpathSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from './startup-failure-patrol.helpers.mjs'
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
  PATROL_SUMMARY_ROWS,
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
  BODY_BYTE_BUDGET,
} from '../lib/startup-failure-patrol.mjs'

const NOW = new Date('2026-12-08T12:00:00Z')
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
    stuck_status: 'unknown',
    stuck_run_count: 'unknown',
    lookback_hours: 26,
    action: 'comment',
  })
  const e = buildPatrolSummaryRecord({ status: 'query_error', runCount: 'unknown' })
  assert.equal(e.level, 'error')
  assert.equal(e.run_count, 'unknown')
  // the stuck legs carry the same absent-measurement polarity
  assert.equal(e.stuck_status, 'unknown')
  assert.equal(e.stuck_run_count, 'unknown')
})

// ── 12. stuck-queued leg of the patrol record (the #25720 wiring half's
// blind spot: the canary step landed via #25732/#25734 but the summary
// record records only the burst leg) ────────────────────────────────────────

test('buildPatrolSummaryRecord: the stuck-queued leg is part of the record, not a separate one', () => {
  // A patrol run measures TWO windows: the startup_failure burst window
  // (list-runs) and the run-that-never-starts window
  // (stuck-queued-count, the "Check for stuck queued runs" step
  // #25732). The record must carry both, or a detected stuck window
  // reads as a passing patrol in the one grep-able line and the
  // step-summary table the job leaves behind - exactly the #25720
  // class the step exists to end, reintroduced in the record.
  const r = buildPatrolSummaryRecord({
    status: 'pass',
    runCount: '0',
    lookbackHours: 26,
    action: 'clean_window',
    stuckStatus: 'stuck',
    stuckRunCount: '35',
  })
  assert.equal(r.stuck_status, 'stuck')
  assert.equal(r.stuck_run_count, '35')
  // the burst legs stay unchanged (additive, not a rename)
  assert.equal(r.status, 'pass')
  assert.equal(r.run_count, '0')
})

test('buildPatrolSummaryRecord: omitted stuck legs default to unknown, never clean', () => {
  // The polarity rule every count in this record carries: an absent
  // measurement is "unknown", never a zero. A workflow edit that drops
  // the stuck env bindings must produce a record that cannot be read
  // as a clean stuck window - the same reason RUN_COUNT stays the
  // literal string "unknown" after a failed query.
  const r = buildPatrolSummaryRecord({ status: 'pass', runCount: '0' })
  assert.equal(r.stuck_status, 'unknown')
  assert.equal(r.stuck_run_count, 'unknown')
})

test('buildPatrolSummaryRecord: a query_error stuck leg raises the record level', () => {
  // The stuck step reds the job on a dead query (exit 1 under
  // set -euo pipefail), but the record is emitted by the summary step
  // with if: always() - the record's own level line is where a
  // grep-able "error" appears for the dead stuck query, the same
  // encoding PATROL_STATUS=query_error already carries for the burst
  // leg.
  const r = buildPatrolSummaryRecord({
    status: 'pass',
    runCount: '0',
    stuckStatus: 'query_error',
    stuckRunCount: 'unknown',
  })
  assert.equal(r.level, 'error')
  // and a stuck detection is an incident marker, not a patrol failure
  // (the same level rule the burst leg carries)
  const s = buildPatrolSummaryRecord({
    status: 'pass',
    runCount: '0',
    stuckStatus: 'stuck',
    stuckRunCount: '35',
  })
  assert.equal(s.level, 'info')
})

test('PATROL_SUMMARY_ROWS renders the stuck legs beside the burst legs', () => {
  // The rows list is what the $GITHUB_STEP_SUMMARY table renders; a
  // record field without a row is invisible in the summary tab (the
  // one surface a green run leaves behind).
  const keys = PATROL_SUMMARY_ROWS.map(([key]) => key)
  assert.ok(keys.includes('stuck_status'), 'stuck_status has no summary-table row')
  assert.ok(keys.includes('stuck_run_count'), 'stuck_run_count has no summary-table row')
  // order: the stuck legs follow the burst legs they shadow
  assert.ok(keys.indexOf('stuck_status') > keys.indexOf('status'))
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

// ── 12. The #25677 port: the two nightly dedup sites invoke the mode ────────
//
// The accepted console-marketplace#1245 ruling (issue #25598) landed its
// console port in #25601 + #25666 with five sites rewired to the tested
// select-tracker mode — but the ruling's class statement still had two
// unported instances in the nightly reporting pair, and the pair had
// ALREADY drifted (the llm-d site piped `| head -1`, the test-suite site
// did not), which is the exact failure mode the ruling names and the
// exact shape that made the inline-drift gate blind to them
// (fingerprints no longer collide once the copies differ). This pin
// holds the port in both directions, the same class of pin the five
// founding sites got: each nightly site must invoke the mode, and the
// step's env: map must bind REPOSITORY, SEARCH_TITLE and LABEL — the
// mode reads all three via requireEnv and exits 1 without them (the
// #25697 lesson: a rewired site that drops the env binding fails every
// scheduled run before any query, and nothing existing caught it).
const NIGHTLY_DEDUP_SITES = [
  {
    file: '.github/workflows/nightly-llmd-guides.yml',
    job: 'report',
    step: 'Find or create tracking issue',
    title: 'Nightly llm-d Guide E2E Results',
    label: 'nightly-llmd-guides',
  },
  {
    file: '.github/workflows/nightly-test-suite.yml',
    job: 'test',
    step: 'Find or create tracking issue',
    title: 'Nightly Test Suite Results',
    label: 'nightly-tests',
  },
]

test('both nightly dedup sites invoke the tested select-tracker mode with their env bindings (issue #25677)', () => {
  for (const site of NIGHTLY_DEDUP_SITES) {
    const wf = readFileSync(join(REPO_ROOT, site.file), 'utf8')
    const lines = wf.split('\n')
    // Locate the step's run block: the step header, then the invocation.
    const invocationRe = /startup-failure-patrol\.mjs select-tracker/
    const invocationIdx = lines.findIndex((l) => invocationRe.test(l))
    assert.ok(
      invocationIdx >= 0,
      `${site.file}: no select-tracker invocation found - the inline search-then-reduce ` +
        'paste is back (issue #25677; the ruling names this exact site)',
    )
    // Walk upwards from the invocation to the owning step header.
    let stepHeaderIdx = -1
    for (let i = invocationIdx; i >= 0; i -= 1) {
      if (/^\s*- name:/.test(lines[i])) { stepHeaderIdx = i; break }
    }
    assert.ok(
      stepHeaderIdx >= 0,
      `${site.file}: the select-tracker invocation has no owning step header`,
    )
    assert.ok(
      lines[stepHeaderIdx].includes(site.step),
      `${site.file}: the select-tracker invocation sits in the "${site.step}" step ` +
        `(found "${lines[stepHeaderIdx].trim()}") - it moved to a different step, ` +
        'whose env: bindings this pin does not verify',
    )
    // Collect the env: block between the step header and the run: header
    // by indent (the #25709 lesson: a variables-only regex cannot see
    // past comment lines inside the env block, and a commented-out
    // binding must still read as absent).
    const envHeaderIdx = lines.findIndex((l, i) => i > stepHeaderIdx && /^\s+env:\s*$/.test(l))
    assert.ok(
      envHeaderIdx >= 0 && envHeaderIdx < invocationIdx,
      `${site.file}: the "${site.step}" step declares no env: map above the run block ` +
        '(select-tracker reads REPOSITORY/SEARCH_TITLE/LABEL via requireEnv and exits 1 ' +
        'without them - the #25697 regression class)',
    )
    const envIndent = lines[envHeaderIdx].length - lines[envHeaderIdx].trimStart().length
    const envBindings = []
    for (let i = envHeaderIdx + 1; i < lines.length; i += 1) {
      const text = lines[i]
      if (text.trim() === '') continue
      const indent = text.length - text.trimStart().length
      if (indent <= envIndent) break
      envBindings.push(text)
    }
    for (const [key, expected] of [
      ['REPOSITORY', null],
      ['SEARCH_TITLE', site.title],
      ['LABEL', site.label],
    ]) {
      const binding = envBindings.find((l) => new RegExp(`^\\s+${key}:`).test(l))
      assert.ok(
        binding !== undefined,
        `${site.file}: the "${site.step}" step's env: map does not bind ${key} ` +
          '(select-tracker exits 1 without it - the #25697 regression class)',
      )
      if (expected !== null) {
        assert.ok(
          binding.includes(expected),
          `${site.file}: ${key} is "${binding.trim()}" but the site's constant is ` +
            `"${expected}" - a wrong binding silently deduplicates against another ` +
            'tracker (the multi-match flap the mode exists to prevent)',
        )
      }
    }
    // The inline shape must not come back beside the mode: the same
    // step's run block must not carry the pasted gh-issue-list dedup.
    const runHeaderIdx = lines.findIndex((l, i) => i > stepHeaderIdx && /^\s+run:\s*\|/.test(l))
    assert.ok(runHeaderIdx >= 0, `${site.file}: the "${site.step}" step has no run block`)
    let runEnd = lines.length
    for (let i = runHeaderIdx + 1; i < lines.length; i += 1) {
      const text = lines[i]
      if (text.trim() === '') continue
      const indent = text.length - text.trimStart().length
      if (indent <= lines[stepHeaderIdx].length - lines[stepHeaderIdx].trimStart().length) {
        runEnd = i
        break
      }
    }
    const runBlock = lines.slice(runHeaderIdx, runEnd).join('\n')
    assert.ok(
      !/gh issue list/.test(runBlock),
      `${site.file}: the "${site.step}" step still carries an inline gh issue list dedup ` +
        'beside the mode - the drifted paste is back (issue #25677)',
    )
  }
})

test('the nightly-llmd-guides report job checks out the repo for the mode (issue #25677)', () => {
  // The report job never had a checkout (the inline block only needed
  // gh); the mode reads scripts/startup-failure-patrol.mjs off the
  // tree, so without a checkout the step fails with ENOENT every
  // night - the same gap the founding site's rewiring closed with a
  // checkout step (workflow-failure-issue.yml, issue #25598).
  const wf = readFileSync(join(REPO_ROOT, '.github/workflows/nightly-llmd-guides.yml'), 'utf8')
  const lines = wf.split('\n')
  const reportJobIdx = lines.findIndex((l) => /^\s{2}report:/.test(l))
  assert.ok(reportJobIdx >= 0, 'nightly-llmd-guides.yml has no report job')
  const invocationIdx = lines.findIndex((l) => /startup-failure-patrol\.mjs select-tracker/.test(l))
  assert.ok(invocationIdx > reportJobIdx, 'the report job carries the select-tracker invocation')
  const jobBlock = lines.slice(reportJobIdx, invocationIdx).join('\n')
  assert.ok(
    /actions\/checkout@/.test(jobBlock),
    'the report job checks out the repo before invoking the mode - without the checkout ' +
      'node cannot read scripts/startup-failure-patrol.mjs (issue #25677)',
  )
})

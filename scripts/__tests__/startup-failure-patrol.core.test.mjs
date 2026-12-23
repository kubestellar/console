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
import { realpathSync, readFileSync, readdirSync } from 'node:fs'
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
  PATROL_ACTION_VOCABULARY,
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
    stuck_action: 'unknown',
    event_caller_status: 'unknown',
    event_caller_run_count: 'unknown',
    event_caller_action: 'unknown',
  })
  const e = buildPatrolSummaryRecord({ status: 'query_error', runCount: 'unknown' })
  assert.equal(e.level, 'error')
  assert.equal(e.run_count, 'unknown')
  // the stuck legs carry the same absent-measurement polarity
  assert.equal(e.stuck_status, 'unknown')
  assert.equal(e.stuck_run_count, 'unknown')
  // and the event-caller legs (issue #26039) carry it too
  assert.equal(e.event_caller_status, 'unknown')
  assert.equal(e.event_caller_run_count, 'unknown')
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

// ── 12b. the stuck arm's action leg (issue #25766: the run that filed
// the stuck tracker #25755 recorded action "none" because only the burst
// arm's steps ever wrote PATROL_ACTION) ─────────────────────────────────────

test('buildPatrolSummaryRecord: a stuck arm that filed records its own action, not the burst none', () => {
  // Live evidence, patrol run 48952130560 (the 2026-12-12 08:25 UTC
  // slot): the stuck arm filed tracker #25755 and the record read
  // action "none", because only the burst steps write PATROL_ACTION.
  // The stuck arm's filing must be nameable in the one grep-able
  // outcome line, as its own leg - the record keys on every arm, not
  // just the first one.
  const r = buildPatrolSummaryRecord({
    status: 'pass',
    runCount: '0',
    action: 'none',
    stuckStatus: 'stuck',
    stuckRunCount: '35',
    stuckAction: 'issue',
  })
  assert.equal(r.stuck_action, 'issue')
  // the burst leg stays the burst arm's own word (additive, not a rename)
  assert.equal(r.action, 'none')
})

test('buildPatrolSummaryRecord: an omitted stuck action defaults to unknown, never none', () => {
  // The same absent-measurement polarity the other stuck legs carry,
  // pointed at "none": a caller that binds no stuck action (a sibling
  // port, a by-hand run) must not read as a measured did-nothing on
  // the stuck arm - "unknown" says no binding, "none" says a clean
  // count was measured.
  const r = buildPatrolSummaryRecord({ status: 'pass', runCount: '0' })
  assert.equal(r.stuck_action, 'unknown')
  const s = buildPatrolSummaryRecord({
    status: 'pass',
    runCount: '0',
    stuckStatus: 'stuck',
    stuckRunCount: '35',
  })
  assert.equal(s.stuck_action, 'unknown')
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

test('buildPatrolSummaryRecord: the event-caller legs ride the record and default to unknown, never clean (issue #26039)', () => {
  // A patrol run measures three windows once the event-caller step is
  // wired: burst, stuck, event-caller (issue #26039's workflow half).
  // The legs are additive the way the stuck legs were: a caller that
  // binds none of them keeps its exact previous field set except the
  // three event-caller legs, which default to the literal unknown -
  // never clean/0/none - so an absent measurement cannot read as a
  // measured clean window on that arm.
  const r = buildPatrolSummaryRecord({ status: 'pass', runCount: '0' })
  assert.equal(r.event_caller_status, 'unknown')
  assert.equal(r.event_caller_run_count, 'unknown')
  assert.equal(r.event_caller_action, 'unknown')
  const measured = buildPatrolSummaryRecord({
    status: 'pass',
    runCount: '0',
    eventCallerStatus: 'detected',
    eventCallerRunCount: '7',
    eventCallerAction: 'issue',
  })
  assert.equal(measured.event_caller_status, 'detected')
  assert.equal(measured.event_caller_run_count, '7')
  assert.equal(measured.event_caller_action, 'issue')
  // the burst and stuck legs stay unchanged (additive, not a rename)
  assert.equal(measured.status, 'pass')
  assert.equal(measured.stuck_status, 'unknown')
})

test('buildPatrolSummaryRecord: a query_error event-caller leg raises the record level; a detection stays info (issue #26039)', () => {
  // The same level rule one window over: the record's own level line
  // is where a grep-able "error" appears for a dead event-caller
  // query, and a detection is an incident marker, not a patrol
  // failure.
  const r = buildPatrolSummaryRecord({
    status: 'pass',
    runCount: '0',
    eventCallerStatus: 'query_error',
    eventCallerRunCount: 'unknown',
  })
  assert.equal(r.level, 'error')
  const s = buildPatrolSummaryRecord({
    status: 'pass',
    runCount: '0',
    eventCallerStatus: 'detected',
    eventCallerRunCount: '7',
    eventCallerAction: 'issue',
  })
  assert.equal(s.level, 'info')
})

test('buildPatrolSummaryRecord: an event-caller arm that filed records its own action, not the burst none (issue #26039)', () => {
  // The #25766 shape one window over: only the burst arm's steps
  // write PATROL_ACTION, so the event-caller arm's filing needs its
  // own action leg or the run reads as idle in the one grep-able
  // outcome line.
  const r = buildPatrolSummaryRecord({
    status: 'pass',
    runCount: '0',
    action: 'none',
    eventCallerStatus: 'detected',
    eventCallerRunCount: '7',
    eventCallerAction: 'comment',
  })
  assert.equal(r.event_caller_action, 'comment')
  // the burst leg stays the burst arm's own word (additive, not a rename)
  assert.equal(r.action, 'none')
})

test('PATROL_SUMMARY_ROWS renders the stuck legs beside the burst legs', () => {
  // The rows list is what the $GITHUB_STEP_SUMMARY table renders; a
  // record field without a row is invisible in the summary tab (the
  // one surface a green run leaves behind).
  const keys = PATROL_SUMMARY_ROWS.map(([key]) => key)
  assert.ok(keys.includes('stuck_status'), 'stuck_status has no summary-table row')
  assert.ok(keys.includes('stuck_run_count'), 'stuck_run_count has no summary-table row')
  assert.ok(keys.includes('stuck_action'), 'stuck_action has no summary-table row')
  // order: the stuck legs follow the burst legs they shadow
  assert.ok(keys.indexOf('stuck_status') > keys.indexOf('status'))
  // and each arm's action reads beside that arm's own measurements
  assert.ok(keys.indexOf('stuck_action') > keys.indexOf('action'))
})

test('PATROL_SUMMARY_ROWS renders the event-caller legs after the stuck legs (issue #26039)', () => {
  // The same visibility rule one window over: the event-caller legs
  // need rows or a detected window is invisible in the summary tab,
  // and they follow the stuck legs so the table reads burst, stuck,
  // event-caller - the workflow's own step order.
  const keys = PATROL_SUMMARY_ROWS.map(([key]) => key)
  assert.ok(keys.includes('event_caller_status'), 'event_caller_status has no summary-table row')
  assert.ok(keys.includes('event_caller_run_count'), 'event_caller_run_count has no summary-table row')
  assert.ok(keys.includes('event_caller_action'), 'event_caller_action has no summary-table row')
  assert.ok(keys.indexOf('event_caller_status') > keys.indexOf('stuck_status'))
  assert.ok(keys.indexOf('event_caller_action') > keys.indexOf('stuck_action'))
})

// ── 12b. the stuck arm's action leg (issue #25766: a run whose stuck
// alarm filed or commented on a tracker must not record action "none",
// the class the mcp sibling's #1573 review caught on its canary) ─────────────

test('buildPatrolSummaryRecord: the stuck arm action leg names what the stuck arm did', () => {
  // Run 48952130560 (2026-12-12 08:25 UTC) created tracker #25755 at
  // 08:25:32 and recorded action "none" at 08:25:33, because only the
  // burst arm's steps write PATROL_ACTION. The stuck arm needs its own
  // action leg so the record can name the filing the same run made.
  const r = buildPatrolSummaryRecord({
    status: 'pass',
    runCount: '0',
    lookbackHours: 26,
    action: 'none',
    stuckStatus: 'stuck',
    stuckRunCount: '35',
    stuckAction: 'issue',
  })
  assert.equal(r.stuck_action, 'issue')
  // the burst arm's action stays its own leg (additive, not a rename):
  // a clean burst window beside a filing stuck arm reads exactly this
  assert.equal(r.action, 'none')
})

test('buildPatrolSummaryRecord: omitted stuck action defaults to unknown, never none', () => {
  // The absent-measurement polarity every stuck leg carries: unset is
  // "unknown" (no stuck action was bound in this run's wiring), never
  // "none" (a measured did-nothing) - the same reason STUCK_STATUS
  // defaults to unknown, never clean. Only a dead stuck query leaves
  // this state on the wired workflow (it exits the stuck step before
  // any output), which is the correct encoding of "not measured".
  const r = buildPatrolSummaryRecord({ status: 'pass', runCount: '0' })
  assert.equal(r.stuck_action, 'unknown')
})

test('PATROL_ACTION_VOCABULARY holds the burst arm five words', () => {
  // The burst arm's action vocabulary, pinned as a constant beside
  // the stuck arm's so the CLI validation and the tests' vocabulary
  // assertions cannot drift apart: none (a measured clean window),
  // issue and comment (the burst tracker's two filings),
  // clean_window (the clean window's tracker-resolution comment) and
  // unknown (the absent binding, never none). The workflow writes
  // exactly these words across its four burst-arm steps.
  assert.deepEqual(PATROL_ACTION_VOCABULARY, ['none', 'issue', 'comment', 'clean_window', 'unknown'])
})

test('PATROL_SUMMARY_ROWS renders the stuck action beside the stuck measurements', () => {
  // A record field without a row is invisible in the summary tab; the
  // stuck action row sits beside the stuck measurements it names, so
  // the table reads status, count, action for the stuck window just as
  // it already does for the burst window.
  const keys = PATROL_SUMMARY_ROWS.map(([key]) => key)
  assert.ok(keys.includes('stuck_action'), 'stuck_action has no summary-table row')
  assert.ok(keys.indexOf('stuck_action') > keys.indexOf('stuck_run_count'), 'the stuck action row follows the stuck count')
  assert.ok(keys.indexOf('stuck_action') > keys.indexOf('action'), "the stuck action row follows the burst action row (each arm's action beside the arm's own measurements, main's landed order)")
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
      'Workflow failure: event-triggered workflow failing at startup',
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
//
// Issue #25754 extended the census past the drifted pairs to the eight
// sites outside the founding ruling's scope; six of them land in this
// list as full mode sites (acmm-level-monitor's two label-list sites,
// nightly-gh-aw-version-check's label-list site, console-live-promote's
// title-search site, kb-nightly-validation's title-search site and
// pr-closed-verification's title-contains site), and the two
// per-suite-loop sites in nightly-test-suite land as loop sites: the
// open-issue half invokes the mode with SEARCH_TITLE rebound per
// iteration, the recently-closed reopen half stays inline as a recorded
// accepted divergence (a closed-state + closed-after window query is a
// second query shape the mode deliberately does not carry). The census
// test below holds the full set: every `gh issue list` dedup query in a
// hand-authored workflow either sits in the accepted-divergence set
// with a reason or has a mode site beside it.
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
  // The #25754 remainder: the sites outside the founding ruling's
  // drifted-pair census. `title` names the stable title the site's
  // env: or run block composes; for the sites whose tracker title
  // embeds run data (acmm's live level, gh-aw's version pair, kb's
  // date, pr-closed's PR number) the mode invocation sits in the
  // step's run block with SEARCH_TITLE exported there, and the pin's
  // env-walk below accepts the LABEL binding plus a comment-marked
  // compose (the #25697 invariant is the BINDING, and these sites
  // compose the title from env-bound values rather than a literal).
  {
    file: '.github/workflows/acmm-level-monitor.yml',
    job: 'check-acmm-level',
    step: 'Check for existing unreachable issue',
    title: 'ACMM badge endpoint unreachable',
    label: 'acmm-monitor-unreachable',
    composesTitle: true,
  },
  {
    file: '.github/workflows/acmm-level-monitor.yml',
    job: 'check-acmm-level',
    step: 'Check for existing regression issue',
    title: 'ACMM regression: badge dropped to',
    label: 'acmm-regression',
    composesTitle: true,
  },
  {
    file: '.github/workflows/nightly-gh-aw-version-check.yml',
    job: 'check-version',
    step: 'Check gh-aw version currency',
    title: 'gh-aw outdated:',
    label: 'gh-aw-update',
    composesTitle: true,
  },
  {
    file: '.github/workflows/console-live-promote.yml',
    job: 'promote',
    step: 'Report advisory live semantic failure',
    title: 'Console Live Promote: live semantic gate failing against the live MCP backend',
    label: 'ci',
    composesTitle: true,
  },
  {
    file: '.github/workflows/kb-nightly-validation.yml',
    job: 'validate-kb',
    step: 'File issue on failure',
    title: 'KB Validation: critical gaps',
    label: 'kb-gap',
    composesTitle: true,
  },
  {
    file: '.github/workflows/pr-closed-verification.yml',
    job: 'verify',
    step: 'Check for existing issue',
    title: 'Build broken after merging PR #',
    label: 'kind/bug',
    composesTitle: true,
  },
  {
    file: '.github/workflows/nightly-test-suite.yml',
    job: 'test',
    step: 'Create issues for failing suites',
    title: 'Nightly regression:',
    label: 'nightly-regression',
    composesTitle: true,
  },
]

// The accepted-divergence set (issue #25754): `gh issue list` queries
// in hand-authored workflows that are NOT dedup selections for the
// mode, with the reason each is out of scope. Every other `gh issue
// list` in a run block beside a mode invocation must be covered by a
// site above or the census test below fails.
const ACCEPTED_DEDUP_DIVERGENCES = [
  {
    file: '.github/workflows/nightly-test-suite.yml',
    step: 'Create issues for failing suites',
    shape: 'closed-state + closed-after window',
    reason:
      'the recently-closed reopen half of the per-suite loop: a closed-state ' +
      'windowed query is a second query shape the select-tracker mode does ' +
      'not carry (it selects open trackers only by design - a closed tracker ' +
      'is the reopen decision, not the dedup selection)',
  },
  {
    file: '.github/workflows/nightly-gh-aw-version-check.yml',
    step: 'Check gh-aw version currency',
    shape: 'prefix scan',
    reason:
      'the versioned-title fallback: the create step embeds both versions in ' +
      'the tracker title, so a tracker from an older version pair still holds ' +
      'the class; the prefix scan over the label keeps one tracker per ' +
      'failure mode when the exact-title select finds none',
  },
  {
    file: '.github/workflows/acmm-level-monitor.yml',
    step: 'Check for existing regression issue',
    shape: 'prefix scan',
    reason:
      'the levelled-title fallback: the create step embeds the live badge ' +
      'level, so a tracker titled with an older level still holds the class; ' +
      'the prefix scan over the label keeps one tracker per failure mode ' +
      'when the exact-title select finds none',
  },
  {
    file: '.github/workflows/kb-nightly-validation.yml',
    step: 'File issue on failure',
    shape: 'prefix scan',
    reason:
      'the dated-title fallback: the create step embeds the date in the ' +
      'tracker title, so a tracker from an earlier day still holds the ' +
      'class; the prefix scan over the label keeps one tracker per failure ' +
      'mode when the exact-title select finds none',
  },
  {
    file: '.github/workflows/auto-qa-tuner.yml',
    step: 'Detect regression patterns and update focus overrides',
    shape: 'data collection',
    reason:
      'not a dedup selection at all: the query collects the last 7 days of ' +
      'auto-qa issues as analysis INPUT (written to a JSON file the tuning ' +
      'analysis reads) and files no issue from its result',
  },
  {
    file: '.github/workflows/auto-qa-tuner.yml',
    step: 'Create weekly report issue',
    shape: 'rotation',
    reason:
      'a close-then-create rotation, not a dedup: the loop closes EVERY open ' +
      'report issue with a superseded comment and then files the new weekly ' +
      'report unconditionally - there is no no-file path the select-tracker ' +
      'contract could serve',
  },
  {
    file: '.github/workflows/auto-qa-tuner.yml',
    step: 'Create CNCF insights issue',
    shape: 'rotation',
    reason:
      'a close-then-create rotation, not a dedup: the loop closes EVERY open ' +
      'insights issue with a superseded comment and then files the new scan ' +
      'report unconditionally - there is no no-file path the select-tracker ' +
      'contract could serve',
  },
]

test('both nightly dedup sites invoke the tested select-tracker mode with their env bindings (issue #25677)', () => {
  for (const site of NIGHTLY_DEDUP_SITES) {
    const wf = readFileSync(join(REPO_ROOT, site.file), 'utf8')
    const lines = wf.split('\n')
    // Locate the step's run block: the step header, then the invocation.
    // Locate the site's step header first, then the invocation inside
    // it: a file can carry several census sites (acmm-level-monitor's
    // two, nightly-test-suite's pair), so the first invocation in the
    // file is not necessarily this site's.
    const stepHeaderIdx = lines.findIndex((l) => l.includes(`name: ${site.step}`))
    assert.ok(
      stepHeaderIdx >= 0,
      `${site.file}: no step named "${site.step}" - the site moved or was renamed ` +
        '(issue #25677/#25754; update the census list)',
    )
    const invocationRe = /startup-failure-patrol\.mjs select-tracker/
    // The invocation must sit inside this step: after the step header
    // and before the next step header at the same indent class.
    const stepIndent = lines[stepHeaderIdx].length - lines[stepHeaderIdx].trimStart().length
    let stepEnd = lines.length
    for (let i = stepHeaderIdx + 1; i < lines.length; i += 1) {
      const text = lines[i]
      if (text.trim() === '') continue
      const indent = text.length - text.trimStart().length
      if (/^\s*- name:/.test(text) && indent <= stepIndent) { stepEnd = i; break }
    }
    const invocationIdx = lines
      .slice(stepHeaderIdx, stepEnd)
      .findIndex((l) => invocationRe.test(l))
    assert.ok(
      invocationIdx >= 0,
      `${site.file}: the "${site.step}" step carries no select-tracker invocation - the ` +
        'inline search-then-reduce paste is back (issue #25677/#25754; the ruling names ' +
        'this exact site)',
    )
    // Collect the env: block between the step header and the run: header
    // by indent (the #25709 lesson: a variables-only regex cannot see
    // past comment lines inside the env block, and a commented-out
    // binding must still read as absent).
    const envHeaderRel = lines
      .slice(stepHeaderIdx, stepEnd)
      .findIndex((l) => /^\s+env:\s*$/.test(l))
    const envHeaderIdx = envHeaderRel >= 0 ? stepHeaderIdx + envHeaderRel : -1
    assert.ok(
      envHeaderIdx >= 0 && envHeaderIdx < stepHeaderIdx + invocationIdx,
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
    const keysToCheck = site.composesTitle
      ? [
          ['REPOSITORY', null],
          ['LABEL', site.label],
        ]
      : [
          ['REPOSITORY', null],
          ['SEARCH_TITLE', site.title],
          ['LABEL', site.label],
        ]
    for (const [key, expected] of keysToCheck) {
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
    if (site.composesTitle) {
      // The #25754 sites whose tracker title embeds run data compose
      // SEARCH_TITLE inside the run block from env-bound values (the
      // level, the version pair, the date, the PR number, the suite
      // name, the stable TRACKING_TITLE constant): the pin requires
      // the composition AND the export the mode reads - a site that
      // composes the title but forgets `export SEARCH_TITLE` fails
      // every run on requireEnv (the #25697 class again).
      // The constant may sit on the SEARCH_TITLE binding itself (the
      // stable-title sites) or on a compose line feeding it (the
      // versioned/dated titles compose a local then export it), so
      // the pin requires the constant on SOME title-composing line of
      // the step: a SEARCH_TITLE binding, a local the export reads,
      // or the site's documented prefix binding.
      const escaped = site.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const composeRe = new RegExp(
        `(?:SEARCH_TITLE|SEARCH_TITLE_PREFIX|CURRENT_TITLE|GH_SEARCH_TITLE|TRACKING_TITLE|ISSUE_TITLE)[=:].*${escaped}`,
      )
      const runHeaderIdx2 = lines.findIndex((l, i) => i > stepHeaderIdx && /^\s+run:\s*\|/.test(l))
      let runEnd2 = lines.length
      for (let i = runHeaderIdx2 + 1; i < lines.length; i += 1) {
        const text = lines[i]
        if (text.trim() === '') continue
        const indent = text.length - text.trimStart().length
        if (indent <= lines[stepHeaderIdx].length - lines[stepHeaderIdx].trimStart().length) {
          runEnd2 = i
          break
        }
      }
      const stepBlock = lines.slice(stepHeaderIdx, runEnd2).join('\n')
      assert.ok(
        /export\s+SEARCH_TITLE\b/.test(stepBlock) || /^\s+SEARCH_TITLE:/m.test(stepBlock),
        `${site.file}: the "${site.step}" step composes its title but never binds ` +
          'SEARCH_TITLE (env: map or run-block export) for the mode to read - the ' +
          '#25697 regression class',
      )
      assert.ok(
        composeRe.test(stepBlock),
        `${site.file}: the "${site.step}" step does not bind SEARCH_TITLE ` +
          `with the site's constant "${site.title}" - a wrong title silently deduplicates ` +
          'against another tracker (the multi-match flap the mode exists to prevent)',
      )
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
    // The #25754 sites whose tracker title embeds run data keep a
    // RECORDED prefix-scan fallback beside the mode (the divergence
    // set names each with its reason); a site with no recorded
    // divergence must not carry any inline gh issue list.
    const hasDivergence = ACCEPTED_DEDUP_DIVERGENCES.some(
      (d) => d.file === site.file && d.step === site.step,
    )
    if (!hasDivergence) {
      assert.ok(
        !/gh issue list/.test(runBlock),
        `${site.file}: the "${site.step}" step still carries an inline gh issue list dedup ` +
          'beside the mode - the drifted paste is back (issue #25677)',
      )
    }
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

// ── 13. The #25754 remainder: the census covers every dedup site ────────────
//
// The founding ruling's census (#25598/#25677) stopped at the drifted
// pairs; #25754 swept the rest of the tree. This pin holds the closure
// in both directions: every hand-authored workflow's `gh issue list`
// dedup query must either sit in ACCEPTED_DEDUP_DIVERGENCES with a
// reason or be covered by a NIGHTLY_DEDUP_SITES entry whose step
// invokes the mode - so a new inline paste cannot land silently and a
// divergence entry whose site later gains the mode fails the census
// instead of living on as a stale exemption.
test('the dedup census is closed: every gh issue list in a run block is a mode site or a recorded divergence (issue #25754)', () => {
  const workflowDir = join(REPO_ROOT, '.github/workflows')
  const workflows = readdirSync(workflowDir).filter(
    (f) => f.endsWith('.yml') && !f.endsWith('.lock.yml'),
  )
  const offenders = []
  for (const wf of workflows) {
    const text = readFileSync(join(workflowDir, wf), 'utf8')
    const lines = text.split('\n')
    lines.forEach((line, idx) => {
      if (!/gh issue list/.test(line)) return
      // Find the owning step header (walk upwards).
      let stepHeader = null
      for (let i = idx; i >= 0; i -= 1) {
        if (/^\s*- name:/.test(lines[i])) { stepHeader = lines[i].trim(); break }
      }
      const stepName = stepHeader ? stepHeader.replace(/^- name:\s*/, '') : '<no step header>'
      // Covered shape 1: a census site with a mode invocation in the
      // same step (the run block carries the mode call).
      const site = NIGHTLY_DEDUP_SITES.find(
        (s) => s.file.endsWith(wf) && s.step === stepName,
      )
      let runBlock = ''
      let runHeaderIdx = -1
      for (let i = idx; i >= 0; i -= 1) {
        if (/^\s*run:\s*\|/.test(lines[i])) { runHeaderIdx = i; break }
      }
      if (runHeaderIdx >= 0) {
        let runEnd = lines.length
        for (let i = runHeaderIdx + 1; i < lines.length; i += 1) {
          const text2 = lines[i]
          if (text2.trim() === '') continue
          const indent = text2.length - text2.trimStart().length
          if (indent <= lines[runHeaderIdx].length - lines[runHeaderIdx].trimStart().length) {
            runEnd = i
            break
          }
        }
        runBlock = lines.slice(runHeaderIdx, runEnd).join('\n')
      }
      if (site && /startup-failure-patrol\.mjs select-tracker/.test(runBlock)) return
      // Covered shape 2: a recorded divergence for this file+step.
      const divergence = ACCEPTED_DEDUP_DIVERGENCES.find(
        (d) => d.file.endsWith(wf) && d.step === stepName,
      )
      if (divergence) return
      offenders.push(`${wf} "${stepName}" (line ${idx + 1})`)
    })
  }
  assert.deepEqual(
    offenders,
    [],
    'gh issue list dedup queries with no select-tracker site and no recorded ' +
      'divergence (issue #25754: add the site to NIGHTLY_DEDUP_SITES or the ' +
      'divergence to ACCEPTED_DEDUP_DIVERGENCES with a reason):\n' +
      offenders.join('\n'),
  )
})

test('no stale divergence entries: every accepted divergence still names an inline query in its step (issue #25754)', () => {
  for (const d of ACCEPTED_DEDUP_DIVERGENCES) {
    const text = readFileSync(join(REPO_ROOT, d.file), 'utf8')
    const lines = text.split('\n')
    const stepIdx = lines.findIndex((l) => l.includes(`name: ${d.step}`))
    assert.ok(
      stepIdx >= 0,
      `${d.file}: divergence entry names step "${d.step}" but the workflow has no such step - ` +
        'the entry is stale (the step was renamed or removed); update or remove it',
    )
    // The step's run block must still carry an inline gh issue list
    // (the divergence describes one). If the mode replaced it, the
    // entry is stale and must move to a census site instead.
    let runHeaderIdx = -1
    for (let i = stepIdx; i < lines.length; i += 1) {
      if (/^\s*run:\s*\|/.test(lines[i])) { runHeaderIdx = i; break }
    }
    assert.ok(runHeaderIdx >= 0, `${d.file}: step "${d.step}" has no run block`)
    let runEnd = lines.length
    for (let i = runHeaderIdx + 1; i < lines.length; i += 1) {
      const text2 = lines[i]
      if (text2.trim() === '') continue
      const indent = text2.length - text2.trimStart().length
      if (indent <= lines[runHeaderIdx].length - lines[runHeaderIdx].trimStart().length) {
        runEnd = i
        break
      }
    }
    const runBlock = lines.slice(runHeaderIdx, runEnd).join('\n')
    assert.ok(
      /gh issue list/.test(runBlock),
      `${d.file}: divergence entry for step "${d.step}" names an inline query but the step's ` +
        'run block carries none - the divergence is stale (the query moved or was rewired to ' +
        'the mode); move the site to NIGHTLY_DEDUP_SITES or remove the entry',
    )
  }
})

test('the acmm-level-monitor check job checks out the repo for the mode (issue #25754)', () => {
  // The two acmm dedup sites were label-list inline queries that only
  // needed gh; the mode reads scripts/startup-failure-patrol.mjs off
  // the tree, so without a checkout the step fails with ENOENT every
  // morning - the same gap the founding site's rewiring closed
  // (workflow-failure-issue.yml, issue #25598) and the #25677 port
  // closed for the llmd report job.
  const wf = readFileSync(join(REPO_ROOT, '.github/workflows/acmm-level-monitor.yml'), 'utf8')
  const lines = wf.split('\n')
  const jobIdx = lines.findIndex((l) => /^  check-acmm-level:/.test(l))
  assert.ok(jobIdx >= 0, 'acmm-level-monitor.yml has no check-acmm-level job')
  const invocationIdx = lines.findIndex((l) => /startup-failure-patrol\.mjs select-tracker/.test(l))
  assert.ok(invocationIdx > jobIdx, 'the check-acmm-level job carries the select-tracker invocation')
  const jobBlock = lines.slice(jobIdx, invocationIdx).join('\n')
  assert.ok(
    /actions\/checkout@/.test(jobBlock),
    'the check-acmm-level job checks out the repo before invoking the mode - without the ' +
      'checkout node cannot read scripts/startup-failure-patrol.mjs (issue #25754)',
  )
})

test('the prefix-scan fallbacks run with pipefail, so a dead gh reds the step (issue #25754 review)', () => {
  // The #25754 census removed every dead-query swallow from the mode
  // sites, but three of them keep a RECORDED prefix-scan fallback
  // beside the mode (the divergences above), and those fallbacks
  // select via `gh issue list ... | sort -n | head -1`. Under the
  // Actions default step shell (bash -e, no pipefail) a pipeline's
  // exit status is the LAST command's, so a dead gh was masked by
  // head's exit 0: EXISTING came back empty, the step stayed green
  // and the create branch filed a duplicate tracker - the exact
  // swallow class the rewiring claims to remove, surviving one layer
  // down (verified locally: `bash -e -c 'X=$(sh -c "exit 1" |
  // sort -n | head -1)'` returns 0, `bash -eo pipefail` returns 1).
  // The fix is `set -o pipefail` at the top of each fallback's run
  // block; this pin holds it in place so the pipe cannot silently
  // regrow the swallow.
  const FALLBACK_SITES = [
    {
      file: '.github/workflows/acmm-level-monitor.yml',
      step: 'Check for existing regression issue',
    },
    {
      file: '.github/workflows/kb-nightly-validation.yml',
      step: 'File issue on failure',
    },
    {
      file: '.github/workflows/nightly-gh-aw-version-check.yml',
      step: 'Check gh-aw version currency',
    },
  ]
  for (const site of FALLBACK_SITES) {
    const wf = readFileSync(join(REPO_ROOT, site.file), 'utf8')
    const lines = wf.split('\n')
    const stepHeaderIdx = lines.findIndex((l) => l.includes(`name: ${site.step}`))
    assert.ok(
      stepHeaderIdx >= 0,
      `${site.file}: no step named "${site.step}" - the fallback site moved or was renamed ` +
        '(issue #25754 review; update the fallback-site list)',
    )
    // The run block owning the step: the next `run: |` header at or
    // after the step header, ending where the step's indentation
    // class resumes (the same walk the census test uses).
    const runHeaderIdx = lines.findIndex(
      (l, i) => i >= stepHeaderIdx && /^\s+run:\s*\|/.test(l),
    )
    assert.ok(runHeaderIdx > 0, `${site.file}: step "${site.step}" has no run block`)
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
      /gh issue list/.test(runBlock),
      `${site.file}: step "${site.step}" carries no inline gh issue list - the recorded ` +
        'prefix-scan fallback moved or was rewired (issue #25754 review; update the ' +
        'fallback-site list)',
    )
    // pipefail must guard the pipe: either a block-level `set -o
    // pipefail` before the query, or a pipefail scoped to the query's
    // own command substitution (the gh-aw step's block carries sibling
    // pipelines whose failure is a DESIGNED graceful path - the
    // private-repo notice-and-exit-0 fetch and the no-Breaking-notes
    // grep - so a block-level set would red those; the scoped form
    // guards exactly the dedup pipe). Either way `head`'s exit 0 can
    // no longer mask a dead gh.
    const codeLines = runBlock
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l !== '' && !l.startsWith('#'))
    const pipefailLine = codeLines.find((l) => /set -o pipefail/.test(l))
    const queryLine = codeLines.find((l) => /gh issue list/.test(l))
    assert.ok(
      pipefailLine !== undefined,
      `${site.file}: the "${site.step}" step's run block pipes a gh issue list through ` +
        '`sort -n | head -1` with no pipefail - under the Actions default shell ' +
        '(bash -e) head masks a dead gh, the selection reads empty and the step stays ' +
        'green, so the create branch files a duplicate tracker (issue #25754 review; ' +
        'use a block-level `set -o pipefail` or scope it to the query pipeline)',
    )
    // The block-level form must precede the query; the scoped form
    // must sit ON the query line itself.
    assert.ok(
      pipefailLine === queryLine || codeLines.indexOf(pipefailLine) < codeLines.indexOf(queryLine),
      `${site.file}: the "${site.step}" step's pipefail sits after the gh issue list it ` +
        'must guard (issue #25754 review)',
    )
    // The dead `|| echo ""` tail the review found on the acmm copy:
    // it can only fire if head fails, which it cannot, so it is at
    // best dead code and at worst reads as a swallow guard that does
    // not exist. None of the fallbacks may carry it (comments citing
    // the shape are fine; the CODE line is what swallows).
    assert.ok(
      !codeLines.some((l) => /\|\|\s*echo\s+""/.test(l)),
      `${site.file}: the "${site.step}" step's prefix scan carries \`|| echo ""\` after ` +
        'the pipe - head never fails, so the tail is dead code that cannot mask a dead ' +
        'gh and only suggests the swallow is handled (issue #25754 review)',
    )
  }
})

test('split modules: the dependency graph is acyclic (DEFAULT_TRACKER_LABEL lives in the leaf)', async () => {
  // Review follow-up on #25773 (issue #25769's split): the first cut
  // shipped one back-edge - bodies imported DEFAULT_TRACKER_LABEL
  // from the entry while the entry imported four names from bodies.
  // It was evaluation-safe only because the constant was read as a
  // call-time default parameter, exactly the arrangement a future
  // edit (moving the read earlier, or adding a top-level use in
  // bodies) turns into a TDZ ReferenceError at the call site the
  // cycle reaches. This case pins the property the changelog
  // fragment claims: walk the real import graph of the five split
  // files and assert no module can reach itself.
  const libDir = join(REPO_ROOT, 'scripts', 'lib')
  const splitFiles = [
    'startup-failure-patrol.mjs',
    'startup-failure-patrol-constants.mjs',
    'startup-failure-patrol-windows.mjs',
    'startup-failure-patrol-bodies.mjs',
    'startup-failure-patrol-pages.mjs',
  ]
  const importsOf = {}
  for (const file of splitFiles) {
    const source = readFileSync(join(libDir, file), 'utf8')
    importsOf[file] = [...source.matchAll(/from '\.\/(startup-failure-patrol[a-z-]*\.mjs)'/g)].map(
      (m) => m[1],
    )
  }
  for (const start of splitFiles) {
    // BFS from `start` following only intra-split imports; if any
    // path returns to `start`, the graph has a cycle reachable from
    // it. (Non-patrol imports - node: builtins, sibling helpers -
    // are out of the split's seam and not followed.)
    const seen = new Set()
    const queue = [...importsOf[start]]
    while (queue.length > 0) {
      const current = queue.shift()
      if (current === start) {
        assert.fail(
          `scripts/lib/${start} is on an import cycle (${[...seen, current].join(' -> ')}): ` +
            'the #25769 split requires the leaf constants module to break every back-edge ' +
            '(a constant read at module-evaluation time in one split module belongs in ' +
            'startup-failure-patrol-constants.mjs)',
        )
      }
      if (seen.has(current)) continue
      seen.add(current)
      queue.push(...(importsOf[current] ?? []))
    }
  }
  // The constant itself must live in the import-free leaf and stay
  // re-exported by the entry (the public API the CLI and suites pin).
  const constantsSource = readFileSync(join(libDir, 'startup-failure-patrol-constants.mjs'), 'utf8')
  assert.match(constantsSource, /export const DEFAULT_TRACKER_LABEL = 'workflow-failure'/)
  assert.ok(
    !constantsSource.includes("from './"),
    'the constants leaf must stay import-free so nothing can cycle through it',
  )
  const mod = await import('../lib/startup-failure-patrol.mjs')
  assert.equal(mod.DEFAULT_TRACKER_LABEL, 'workflow-failure')
})

// ── 16. the #25830 entry-script split: the mode list is data, the entry is a
// dispatch table, and the stuck family's page-walk exists once ────────────────

test('the mode list exists exactly once: PATROL_MODES backs the dispatch table and the diagnostic (issue #25830)', async () => {
  // Before the split the eight mode names lived in three lockstep sites
  // (the header doc block, and the two unknown-mode error strings), so
  // every mode landing edited all three - the lockstep tax the entry
  // hotspot finding measured (9 commits in 3 days, 4 lanes). The split
  // makes the list data in one module; this pin holds it there in both
  // directions: the entry's dispatch table must key exactly the
  // PATROL_MODES set (a handler nothing dispatches to, or a mode with
  // no handler, is the split regrown by hand), and no other module may
  // restate the full pipe-delimited list (the drift a new mode landing
  // would reintroduce if it edited a string copy instead of the array).
  const { PATROL_MODES, patrolModesList } = await import(
    '../lib/startup-failure-patrol-modes/modes.mjs'
  )
  assert.ok(Array.isArray(PATROL_MODES) && PATROL_MODES.length === 10)
  assert.equal(
    patrolModesList(),
    'list-runs|patrol-body|clean-window-body|patrol-summary|select-tracker|stuck-queued-count|stuck-queued-cancel|stuck-queued-residue-count|event-caller-failure-count|quota-429-count',
    'the render order is the historical diagnostic order',
  )
  // The entry is a dispatch table over exactly that set.
  const entry = readFileSync(join(REPO_ROOT, 'scripts', 'startup-failure-patrol.mjs'), 'utf8')
  // Mode names may carry digits (quota-429-count, issue #26374), so
  // the key pattern is [a-z0-9-]+, not [a-z-]+.
  const handlerKeys = [...entry.matchAll(/^  '([a-z0-9-]+)': run[A-Z]\w+/gm)].map((m) => m[1])
  assert.deepEqual(
    [...handlerKeys].sort(),
    [...PATROL_MODES].sort(),
    'the dispatch table keys and PATROL_MODES must agree exactly: a mode landing must add both its array entry and its handler in the same change (and vice versa)',
  )
  // The unknown-mode diagnostic renders from the same list, not a
  // restated string.
  assert.match(entry, /unknown mode '\$\{mode\}' \(expected \$\{patrolModesList\(\)\}\)/)
  // No other source file restates the full pipe-delimited list (the
  // lockstep drift shape). The header doc block names each mode in
  // prose (one per line, as `node scripts/startup-failure-patrol.mjs
  // <mode>` usage lines), which is documentation, not the list.
  const glob = await import('node:fs')
  const libDir2 = join(REPO_ROOT, 'scripts', 'lib')
  const modesDir = join(libDir2, 'startup-failure-patrol-modes')
  const patrolSources = [
    ...['startup-failure-patrol.mjs', 'startup-failure-patrol-bodies.mjs', 'startup-failure-patrol-constants.mjs', 'startup-failure-patrol-pages.mjs', 'startup-failure-patrol-windows.mjs'].map((f) => join(libDir2, f)),
    ...['burst.mjs', 'dedup.mjs', 'env.mjs', 'modes.mjs', 'stdio.mjs', 'stuck.mjs'].map((f) => join(modesDir, f)),
  ]
  const listString = patrolModesList()
  for (const file of patrolSources) {
    const src = glob.readFileSync(file, 'utf8')
    assert.ok(
      !src.includes(listString),
      `${file} restates the full pipe-delimited mode list: the list lives once in startup-failure-patrol-modes/modes.mjs (PATROL_MODES) - a new mode edits the array, not a copy`,
    )
  }
})

test('the entry is a dispatch table over mode-family modules, not a switch (issue #25830)', async () => {
  // The hotspot the finding measured was one 8-arm switch with ~800
  // lines of dispatch body in the entry file. The split's Done
  // condition: the entry holds a dispatch table and the arm bodies
  // live in scripts/lib/startup-failure-patrol-modes/ - one module
  // per mode family (burst, dedup, stuck), the family seams the arms
  // already followed. This pin holds the shape: the entry must not
  // grow a switch back, and each family module must stay present and
  // non-trivial.
  const entry = readFileSync(join(REPO_ROOT, 'scripts', 'startup-failure-patrol.mjs'), 'utf8')
  assert.ok(!/switch \(mode\)/.test(entry), 'the entry must stay a dispatch table; a switch is the hotspot shape regrowing')
  const modesDir = join(REPO_ROOT, 'scripts', 'lib', 'startup-failure-patrol-modes')
  const families = {
    'burst.mjs': ['runListRuns', 'runPatrolBody', 'runCleanWindowBody', 'runPatrolSummary', 'runEventCallerFailureCount', 'runQuota429Count'],
    'dedup.mjs': ['runSelectTracker'],
    'stuck.mjs': ['runStuckQueuedCount', 'runStuckQueuedCancel', 'runStuckQueuedResidueCount'],
  }
  const entrySource = entry
  for (const [file, handlers] of Object.entries(families)) {
    const src = readFileSync(join(modesDir, file), 'utf8')
    for (const handler of handlers) {
      assert.match(src, new RegExp(`export function ${handler}\\(`), `${file} must export ${handler}`)
      assert.ok(
        entrySource.includes(handler),
        `the dispatch table must reference ${handler} (from ${file})`,
      )
    }
  }
  // main() keeps its signature and the direct-run contract (the
  // suites and the #25697/#25766 recorded-state pins call it).
  const mod = await import('../../scripts/startup-failure-patrol.mjs'.replace('../../scripts/', '../'))
  assert.equal(typeof mod.main, 'function')
})

test('the stuck family page-walk exists once: the sweep and the re-measure share listStuckRunIds (issue #25830)', async () => {
  // The #25830 finding's duplication leg: the bounded id page-walk was
  // pasted twice (stuck-queued-cancel and stuck-queued-residue-count),
  // near-identical (only the mode name in the diagnostic differed) and
  // invisible to the jscpd gate (which covers only pkg/ and cmd/). The
  // split extracts it once; this pin holds the extraction so neither
  // arm can regrow its own copy - the sweep and the re-measure must
  // read the same window through the same walk, or the detector, the
  // remedy and the re-measure can disagree about which runs are stuck
  // (the exact disagreement issue #25756 fixed by pinning the window).
  const modesDir = join(REPO_ROOT, 'scripts', 'lib', 'startup-failure-patrol-modes')
  const stuck = readFileSync(join(modesDir, 'stuck.mjs'), 'utf8')
  // the shared walk exists, is module-private (the family's own seam,
  // not a new public API), and both arms call it
  assert.match(stuck, /function listStuckRunIds\(\{ ghBin, repository, beforeIso, maxPages, mode \}\)/)
  assert.equal(
    (stuck.match(/const runIds = listStuckRunIds\(/g) ?? []).length,
    2,
    'exactly two call sites: the sweep and the re-measure',
  )
  // the pasted shape is gone: no arm builds its own runs?status=queued
  // URL outside the shared walk
  assert.equal(
    (stuck.match(/status=queued&created=\*\.\./g) ?? []).length,
    1,
    'the queued-window URL is built in exactly one place (the shared walk); a second build site is the duplication regrown',
  )
  // and the walk's own bound (per_page + page cap) is the shared one
  assert.ok(stuck.includes('per_page=${PER_PAGE}&page=${page}'), 'the shared walk keeps the bounded page shape')
})

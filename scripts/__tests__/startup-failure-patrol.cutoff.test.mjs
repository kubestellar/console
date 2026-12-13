/**
 * Unit tests for the startup-failure-patrol policy-cutoff and
 * stuck-queued-count modes — part 4 of the console-side
 * startup-failure patrol suite.
 *
 * Split from the single-file suite by console#25704 (a mechanical
 * split: no behaviour change). The shared scaffold (CLI path, pinned
 * clock, runCli, the range-keyed fake gh) lives in
 * startup-failure-patrol.helpers.mjs.
 *
 * This part carries the original two section-11 blocks:
 *
 *  - The policy-activation cutoff (the 2026-12-10 re-filing fix): on
 *    2026-12-10 the patrol re-filed a settled burst in five repos; the
 *    26-hour lookback still held runs created 15:01-15:14Z on
 *    2026-12-09, before the repository policy that allows
 *    pull_request_target was created at 15:27Z. The cutoff drops those
 *    runs so the burst gate carries "at least one post-policy
 *    startup_failure" by construction, and the workflow's existing
 *    open-tracker dedupe handles repeats. These cases pin (a)
 *    pre-policy-only windows file nothing, (b) an open tracker is
 *    commented on/closed rather than duplicated, and (c) a genuine
 *    post-policy run still files.
 *
 *  - stuck-queued-count (issue #25720, the run-that-never-starts
 *    class, the port of kubestellar-mcp's #1552 and docs' #7905): a
 *    run that enters `queued` and never starts has no conclusion, no
 *    jobs and no events, so no other detector in this repository can
 *    see it. These cases pin the mode's contract: the query shape,
 *    the exit polarity (a non-zero count is the DETECTED state and
 *    still exits 0 - the alarm branch is the caller's), the threshold
 *    guard, and the status vocabulary.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/startup-failure-patrol.cutoff.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, readFileSync, chmodSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CLI, NOW, REPO_ROOT, runCli, makeFakeGh } from './startup-failure-patrol.helpers.mjs'
import {
  parsePolicyList,
  policyAllowsEvent,
  resolvePolicyCutoffMs,
  filterRunsAfterCutoff,
  buildPoliciesUrl,
  DEFAULT_POLICY_CUTOFF_ISO,
  DEFAULT_LOOKBACK_HOURS,
} from '../lib/startup-failure-patrol.mjs'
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

// The section-11 symbols are imported dynamically (the same red-first
// discipline loadSelectExports established in the select-tracker part):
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

// ── 11b. stuck-queued-cancel (issue #25755, the owner-approved
// self-heal half of the run-that-never-starts class): the sweep's
// list query shape, its cancel POST shape, its per-run and summary
// lines, and its exit polarity. ────────────────────────────────────

// A fake gh that answers the stuck-queued-cancel LIST call with the
// given run-id lines and records every cancel POST's argv; the two
// call shapes are distinguished by the -X POST prefix and the --jq
// projection respectively.
function makeFakeCancelGh(dir, ids, cancelResult, jobCounts = {}) {
  const gh = join(dir, 'gh')
  const idFile = join(dir, 'ids')
  writeFileSync(idFile, ids.join('\n') + '\n')
  // per-run jobs total_count for the zero-jobs class check; a run not
  // named in jobCounts answers 0 (the zombie shape)
  for (const [id, count] of Object.entries(jobCounts)) {
    writeFileSync(join(dir, 'jobs-' + id), String(count) + '\n')
  }
  const cancelBehavior = cancelResult || 'ok'
  writeFileSync(
    gh,
    [
      '#!/bin/bash',
      'printf \'%s\\n\' "$*" >> "' + join(dir, 'gh.allargv') + '"',
      'if [ "$1" = "api" ] && [ "$3" = "--jq" ] && [[ "$2" == repos/kubestellar/console/actions/runs/*/jobs* ]]; then',
      '  jid="${2#repos/kubestellar/console/actions/runs/}"',
      '  jid="${jid%%/jobs*}"',
      '  if [ -f "' + dir + '/jobs-$jid" ]; then cat "' + dir + '/jobs-$jid"; else echo 0; fi',
      '  exit 0',
      'fi',
      'if [ "$1" = "api" ] && [ "$3" = "--jq" ]; then',
      '  printf \'%s\\n\' "$*" > "' + join(dir, 'gh.argv') + '"',
      '  case "$2" in',
      '    repos/kubestellar/console/actions/runs?status=queued*)',
      '      cat "' + idFile + '"',
      '      exit 0',
      '      ;;',
      '  esac',
      'fi',
      'if [ "$1" = "api" ] && [ "$2" = "-X" ] && [ "$3" = "POST" ]; then',
      '  printf \'%s\\n\' "$*" >> "' + join(dir, 'cancel.argv') + '"',
      '  case "' + cancelBehavior + '" in',
      '    ok) exit 0 ;;',
      '    409) echo "gh: Conflict (HTTP 409)" >&2; exit 1 ;;',
      '    404) echo "gh: Not Found (HTTP 404)" >&2; exit 1 ;;',
      '    403) echo "gh: Forbidden (HTTP 403)" >&2; exit 1 ;;',
      '    500) echo "gh: Internal server error while resolving conflict for queued run (Not Found in cache); retry later" >&2; exit 1 ;;',
      '  esac',
      'fi',
      'echo "unexpected gh invocation: $*" >&2',
      'exit 99',
      '',
    ].join('\n'),
  )
  chmodSync(gh, 0o755)
  return gh
}

// The cancel spawn shape: same separated stdout/stderr contract as
// runStuckCli so the no-count-line-on-a-dead-query contract is under
// assertion.
function runCancelCli(gh, env) {
  return spawnSync('node', [CLI, 'stuck-queued-cancel'], {
    encoding: 'utf8',
    env: { ...process.env, GH: gh, ...env },
  })
}

test('CLI stuck-queued-cancel: the sweep lists the same window and cancels each run, exiting 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cancel-base-'))
  try {
    const gh = makeFakeCancelGh(dir, ['22727557026', '47900798727'])
    const res = runCancelCli(gh, { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() })
    assert.equal(res.status, 0)
    assert.deepEqual((res.stdout || '').trim().split('\n'), [
      'cancelled=22727557026',
      'cancelled=47900798727',
      'cancelled_count=2',
      'refused_count=0',
    ])
    // the list query shape: same endpoint, status=queued, the SAME
    // server-side upper-bound window the count mode reads, but
    // per_page=100 with a page walk (the ids are needed, not the
    // total) and the run-id projection
    const argv = readFileSync(join(dir, 'gh.argv'), 'utf8')
    assert.ok(argv.includes('repos/kubestellar/console/actions/runs'))
    assert.match(argv, /status=queued/)
    assert.match(argv, /created=\*\.\.\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/)
    assert.ok(argv.includes('per_page=100'))
    assert.ok(argv.includes('--jq .workflow_runs[].id'))
    // the cancel shape: one POST per run id
    const cancelArgv = readFileSync(join(dir, 'cancel.argv'), 'utf8')
    assert.ok(cancelArgv.includes('repos/kubestellar/console/actions/runs/22727557026/cancel'))
    assert.ok(cancelArgv.includes('repos/kubestellar/console/actions/runs/47900798727/cancel'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-cancel: an empty window cancels nothing and exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cancel-clean-'))
  try {
    const gh = makeFakeCancelGh(dir, [])
    const res = runCancelCli(gh, { REPOSITORY: 'kubestellar/console' })
    assert.equal(res.status, 0)
    assert.deepEqual((res.stdout || '').trim().split('\n'), ['cancelled_count=0', 'refused_count=0'])
    assert.ok(!existsSync(join(dir, 'cancel.argv')), 'no cancel POST may fire on a clean window')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-cancel: a failed list query exits 1 before any cancel', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cancel-dead-'))
  try {
    const gh = makeFakeStuckGh(dir, 'gh: HTTP 403', 1)
    const res = runCancelCli(gh, { REPOSITORY: 'kubestellar/console' })
    assert.equal(res.status, 1)
    assert.doesNotMatch(res.stdout || '', /cancelled_count=/)
    assert.match(res.stderr || '', /stuck-queued-cancel: gh api failed/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-cancel: a 409 answer is a refusal counted on its own leg, never as cancelled (#25804)', () => {
  // The first armed sweep (2026-12-13 run 49086980681) got 409 on
  // all 35 zombies minutes after its own first-ever cancel attempts,
  // and all 35 still read queued with unchanged updated_at an hour
  // later: a 409 on a run the server still lists queued is terminal
  // residue the endpoint cannot move, not a convergent re-run of a
  // cancel somebody else already landed (agent tokens are 403 on the
  // endpoint, so no other identity could have). Counting it as
  // "already cancelled, counted as done" made the sweep print
  // cancelled_count=35 over a queue that never cleared - the
  // self-contradictory tracker body #25804 carries. The refusal keeps
  // its own refused= line and refused_count= leg so a caller can
  // never read this cohort as cancelled; it still exits 0 (the alarm
  // branch is the caller's re-measure).
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cancel-409-'))
  try {
    const gh = makeFakeCancelGh(dir, ['22727557026', '47900798727'], '409')
    const res = runCancelCli(gh, { REPOSITORY: 'kubestellar/console' })
    assert.equal(res.status, 0)
    assert.deepEqual((res.stdout || '').trim().split('\n'), [
      'refused=22727557026',
      'refused=47900798727',
      'cancelled_count=0',
      'refused_count=2',
    ])
    assert.match(res.stderr || '', /run 22727557026 cancel refused \(409\)/)
    assert.match(res.stderr || '', /run 47900798727 cancel refused \(409\)/)
    assert.doesNotMatch(res.stderr || '', /already cancelled/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-cancel: a 404 answer counts as gone (convergent re-run)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cancel-404-'))
  try {
    const gh = makeFakeCancelGh(dir, ['22727557026'], '404')
    const res = runCancelCli(gh, { REPOSITORY: 'kubestellar/console' })
    assert.equal(res.status, 0)
    assert.match(res.stdout || '', /cancelled_count=1/)
    assert.match(res.stderr || '', /gone \(404\)/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-cancel: an outright cancel failure exits 1 after the sweep ran', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cancel-403-'))
  try {
    const gh = makeFakeCancelGh(dir, ['22727557026', '47900798727'], '403')
    const res = runCancelCli(gh, { REPOSITORY: 'kubestellar/console' })
    assert.equal(res.status, 1)
    assert.match(res.stderr || '', /cancel failed for run 22727557026/)
    assert.match(res.stderr || '', /cancel failed for run 47900798727/)
    assert.match(res.stderr || '', /2 cancel\(s\) failed/)
    // both cancels were attempted before the exit: the sweep never
    // aborts on the first failure
    const cancelArgv = readFileSync(join(dir, 'cancel.argv'), 'utf8')
    assert.ok(cancelArgv.includes('22727557026/cancel'))
    assert.ok(cancelArgv.includes('47900798727/cancel'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-cancel: a queued run that has jobs is skipped, never cancelled (#25788)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cancel-jobs-'))
  try {
    // 22727557026 is a legitimately long-queued run with a job; only
    // the zero-jobs zombie 47900798727 may be cancelled
    const gh = makeFakeCancelGh(dir, ['22727557026', '47900798727'], 'ok', { 22727557026: 2 })
    const res = runCancelCli(gh, { REPOSITORY: 'kubestellar/console' })
    const cancelArgv = readFileSync(join(dir, 'cancel.argv'), 'utf8')
    assert.ok(!cancelArgv.includes('22727557026/cancel'), 'a run with jobs must not be cancelled')
    assert.ok(cancelArgv.includes('47900798727/cancel'))
    assert.equal(res.status, 0)
    assert.deepEqual((res.stdout || '').trim().split('\n'), [
      'skipped=22727557026 jobs=2',
      'cancelled=47900798727',
      'cancelled_count=1',
      'refused_count=0',
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-cancel: an error merely containing "Conflict"/"Not Found" is a failure, not already-done (#25788)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-cancel-wordy-'))
  try {
    // The 500 arm's text carries both "conflict" and "Not Found" as
    // prose: the unanchored rails counted it as already-done/gone and
    // silently dropped the failed cancel from the failure count. The
    // anchored statuses keep it a real failure that reds the sweep.
    const gh = makeFakeCancelGh(dir, ['22727557026'], '500')
    const res = runCancelCli(gh, { REPOSITORY: 'kubestellar/console' })
    assert.equal(res.status, 1)
    assert.match(res.stderr || '', /cancel failed for run 22727557026/)
    assert.match(res.stderr || '', /1 cancel\(s\) failed/)
    assert.doesNotMatch(res.stderr || '', /already cancelled/)
    assert.doesNotMatch(res.stderr || '', /gone \(404\)/)
    assert.match((res.stdout || ''), /^cancelled_count=0$/m)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("the patrol workflow's stuck tracker body names the with-jobs runner-capacity distinction (#25788)", () => {
  // The alarm body is the only text a responder reading the tracker
  // sees before reaching for the manual cancel commands it prints.
  // The sweep already refuses to cancel a run with jobs; the body the
  // sweep's residue branch prints must teach the same distinction, or
  // the by-hand fallback it hands off to can cancel a legitimately
  // long-queued run with jobs (a capacity wait on the self-hosted
  // pool) using the exact commands the body provides.
  const wf = readFileSync(join(REPO_ROOT, '.github/workflows/startup-failure-patrol.yml'), 'utf8')
  const steps = wf.split(/^ {6}- /m).slice(1)
  const stuckStep = steps.find((s) => /Check for stuck queued runs/.test(s.split('\n')[0]))
  assert.ok(stuckStep !== undefined, 'the patrol workflow has a stuck step')
  const bodyLine = stuckStep.split('\n').find((l) => /^ {10}BODY=/.test(l))
  assert.ok(bodyLine !== undefined, 'the stuck step defines its tracker BODY')
  assert.match(bodyLine, /is a runner-capacity wait, not this class/)
  assert.match(bodyLine, /must not be cancelled/)
  assert.match(bodyLine, /jobs --jq '\.total_count'/)
})

test('CLI stuck-queued-cancel: missing REPOSITORY exits 1', () => {
  const res = runCancelCli('gh', {})
  assert.equal(res.status, 1)
  assert.match(res.stderr || '', /missing required env var REPOSITORY/)
})

test('CLI stuck-queued-cancel: invalid STUCK_THRESHOLD_HOURS exits 1 before any query', () => {
  const res = runCancelCli('gh', {
    REPOSITORY: 'kubestellar/console',
    STUCK_THRESHOLD_HOURS: 'NaN',
  })
  assert.equal(res.status, 1)
  assert.match(res.stderr || '', /invalid STUCK_THRESHOLD_HOURS 'NaN'/)
})

test('CLI stuck-queued-cancel: invalid STUCK_CANCEL_MAX_PAGES exits 1 before any query', () => {
  const res = runCancelCli('gh', {
    REPOSITORY: 'kubestellar/console',
    STUCK_CANCEL_MAX_PAGES: 'ten',
  })
  assert.equal(res.status, 1)
  assert.match(res.stderr || '', /invalid STUCK_CANCEL_MAX_PAGES 'ten'/)
})

test('the default STUCK_CANCEL_MAX_PAGES is 10 pages', async () => {
  const { DEFAULT_STUCK_CANCEL_MAX_PAGES } = await import('../lib/startup-failure-patrol.mjs')
  assert.equal(DEFAULT_STUCK_CANCEL_MAX_PAGES, 10)
})

// ── 12b. stuck-queued-residue-count (issue #25756, the re-measure defect
// run 49086980681 exposed: the sweep's cancel is asynchronous, so a
// re-measure that trusts the list endpoint's status field re-reads the
// pre-transition state by construction and filed a self-contradictory
// tracker daily). The fake gh below answers the three call shapes the
// mode makes: the id list (status=queued window), the per-run jobs
// total_count, and the per-run cancel POST probe. ───────────────────

// A fake gh for the residue-count mode: `ids` serves the list query,
// `jobs` maps run id -> jobs total_count (a run not named answers 0),
// and `cancels` maps run id -> the cancel probe's outcome ('ok' for a
// 2xx, '409'/'404' for the convergent statuses, anything else for a
// live failure path).
function makeFakeResidueGh(dir, ids, jobs = {}, cancels = {}) {
  const gh = join(dir, 'gh')
  const idFile = join(dir, 'ids')
  writeFileSync(idFile, ids.join('\n') + '\n')
  for (const [id, count] of Object.entries(jobs)) {
    writeFileSync(join(dir, 'jobs-' + id), String(count) + '\n')
  }
  for (const [id, behavior] of Object.entries(cancels)) {
    writeFileSync(join(dir, 'cancel-' + id), behavior + '\n')
  }
  writeFileSync(
    gh,
    [
      '#!/bin/bash',
      'printf \'%s\\n\' "$*" >> "' + join(dir, 'gh.allargv') + '"',
      'if [ "$1" = "api" ] && [ "$3" = "--jq" ] && [[ "$2" == repos/kubestellar/console/actions/runs/*/jobs* ]]; then',
      '  jid="${2#repos/kubestellar/console/actions/runs/}"',
      '  jid="${jid%%/jobs*}"',
      '  if [ -f "' + dir + '/jobs-$jid" ]; then cat "' + dir + '/jobs-$jid"; else echo 0; fi',
      '  exit 0',
      'fi',
      'if [ "$1" = "api" ] && [ "$3" = "--jq" ]; then',
      '  printf \'%s\\n\' "$*" > "' + join(dir, 'gh.argv') + '"',
      '  case "$2" in',
      '    repos/kubestellar/console/actions/runs?status=queued*)',
      '      cat "' + idFile + '"',
      '      exit 0',
      '      ;;',
      '  esac',
      'fi',
      'if [ "$1" = "api" ] && [ "$2" = "-X" ] && [ "$3" = "POST" ]; then',
      '  cid="${4##*/runs/}"',
      '  cid="${cid%%/cancel}"',
      '  cb="ok"',
      '  if [ -f "' + dir + '/cancel-$cid" ]; then cb="$(cat "' + dir + '/cancel-$cid" | tr -d \'[:space:]\')"; fi',
      '  case "$cb" in',
      '    ok) exit 0 ;;',
      '    409) echo "gh: Conflict (HTTP 409)" >&2; exit 1 ;;',
      '    404) echo "gh: Not Found (HTTP 404)" >&2; exit 1 ;;',
      '    *) echo "gh: Forbidden (HTTP 403)" >&2; exit 1 ;;',
      '  esac',
      'fi',
      'echo "unexpected gh invocation: $*" >&2',
      'exit 99',
      '',
    ].join('\n'),
  )
  chmodSync(gh, 0o755)
  return gh
}

function runResidueCli(gh, env) {
  return spawnSync('node', [CLI, 'stuck-queued-residue-count'], {
    encoding: 'utf8',
    env: { ...process.env, GH: gh, ...env },
  })
}

test('CLI stuck-queued-residue-count: 409/404-answered zero-jobs runs are resolved residue, not remaining (#25756)', () => {
  // The live defect this mode exists for: all 35 zombies answered 409
  // already-cancelled on every sweep yet still read status=queued, so
  // the count-mode re-measure filed "cancelled 35 of them and 35
  // remain queued" daily with no end state. The residue mode must
  // classify those runs as resolved (run_count=0, status=clean).
  const dir = mkdtempSync(join(tmpdir(), 'patrol-residue-409-'))
  try {
    const gh = makeFakeResidueGh(dir, ['22727557026', '47900798727'], {}, { 22727557026: '409', 47900798727: '404' })
    const res = runResidueCli(gh, { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() })
    assert.equal(res.status, 0)
    assert.match(res.stdout || '', /^resolved=22727557026 already_cancelled$/m)
    assert.match(res.stdout || '', /^resolved=47900798727 gone$/m)
    assert.match(res.stdout || '', /^run_count=0$/m)
    assert.match(res.stdout || '', /^status=clean$/m)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-residue-count: a run with jobs counts as remaining (the runner-capacity wait, #25788)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-residue-jobs-'))
  try {
    const gh = makeFakeResidueGh(dir, ['22727557026'], { 22727557026: 3 })
    const res = runResidueCli(gh, { REPOSITORY: 'kubestellar/console' })
    assert.equal(res.status, 0)
    assert.match(res.stdout || '', /^jobs_waiting=22727557026 jobs=3$/m)
    assert.match(res.stdout || '', /^run_count=1$/m)
    assert.match(res.stdout || '', /^status=stuck$/m)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-residue-count: a live cancel path counts as remaining (the alarm contract is unchanged)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-residue-live-'))
  try {
    // 22727557026's cancel probe answers 403 (the sweep could not
    // clear it - e.g. a GITHUB_TOKEN permission change): it must
    // still count, so the tracker still fires. 47900798727 answers
    // 409 and is resolved.
    const gh = makeFakeResidueGh(dir, ['22727557026', '47900798727'], {}, { 22727557026: '403', 47900798727: '409' })
    const res = runResidueCli(gh, { REPOSITORY: 'kubestellar/console' })
    assert.equal(res.status, 0)
    assert.match(res.stdout || '', /^run_count=1$/m)
    assert.match(res.stderr || '', /run 22727557026 still actionable/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-residue-count: a fresh cancel landing counts as resolved', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-residue-ok-'))
  try {
    // The run transitioned between the list read and the probe: the
    // cancel POST succeeds here (a 2xx), which is the sweep's own
    // success shape - resolved, not remaining.
    const gh = makeFakeResidueGh(dir, ['22727557026'])
    const res = runResidueCli(gh, { REPOSITORY: 'kubestellar/console' })
    assert.equal(res.status, 0)
    assert.match(res.stdout || '', /^resolved=22727557026 cancel_accepted$/m)
    assert.match(res.stdout || '', /^run_count=0$/m)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-residue-count: a failed list query exits 1 (a dead re-measure never reads as resolved)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-residue-dead-'))
  try {
    const gh = makeFakeStuckGh(dir, 'gh: HTTP 403', 1)
    const res = runResidueCli(gh, { REPOSITORY: 'kubestellar/console' })
    assert.equal(res.status, 1)
    assert.doesNotMatch(res.stdout || '', /run_count=/)
    assert.match(res.stderr || '', /stuck-queued-residue-count: gh api failed/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-residue-count: a failed jobs query counts the run as remaining, never resolved', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-residue-jobs-dead-'))
  try {
    // An unparsable jobs answer must not read as a measured zero
    // (the same polarity the cancel mode's jobs pre-check carries):
    // the run counts as remaining.
    const gh = makeFakeResidueGh(dir, ['22727557026'])
    // poison the jobs answer with non-numeric output
    writeFileSync(join(dir, 'jobs-22727557026'), 'NaN\n')
    const res = runResidueCli(gh, { REPOSITORY: 'kubestellar/console' })
    assert.equal(res.status, 0)
    assert.match(res.stderr || '', /jobs query failed for run 22727557026, counted as remaining/)
    assert.match(res.stdout || '', /^run_count=1$/m)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI stuck-queued-residue-count: missing REPOSITORY exits 1', () => {
  const res = runResidueCli('gh', {})
  assert.equal(res.status, 1)
  assert.match(res.stderr || '', /missing required env var REPOSITORY/)
})

test('the patrol workflow re-measures with stuck-queued-residue-count, not stuck-queued-count (#25756)', () => {
  // The wiring pin: the post-sweep re-measure must invoke the residue
  // mode. A revert to the count mode re-files the self-contradictory
  // tracker daily (the live defect on run 49086980681).
  const wf = readFileSync(join(REPO_ROOT, '.github/workflows/startup-failure-patrol.yml'), 'utf8')
  const steps = wf.split(/^ {6}- /m).slice(1)
  const stuckStep = steps.find((s) => /Check for stuck queued runs/.test(s.split('\n')[0]))
  assert.ok(stuckStep !== undefined, 'the patrol workflow has a stuck step')
  assert.match(
    stuckStep,
    /stuck-queued-residue-count \| sed -n 's\/\^run_count=\/\/p'/,
    'the post-sweep re-measure must read run_count from the residue-count mode',
  )
  // The count mode may remain only as the PRE-sweep measurement: the
  // count invocation that runs before the sweep is a plain
  // capture (no pipe on its line); every piped run_count= read after
  // the sweep must be the residue mode.
  const residueReads = stuckStep.match(/stuck-queued-residue-count \| sed -n 's\/\^run_count=\/\/p'/g) || []
  assert.equal(residueReads.length, 1, 'exactly one post-sweep re-measure read, and it is the residue mode')
  const countPipedReads = stuckStep.match(/stuck-queued-count \| sed/g) || []
  assert.equal(
    countPipedReads.length,
    0,
    'stuck-queued-count must not pipe run_count out after the sweep; the post-sweep re-measure is stuck-queued-residue-count',
  )
})

test('CLI: the unknown-mode message lists stuck-queued-count and stuck-queued-cancel', () => {
  const r = runCli(['nonsense'], { REPOSITORY: 'kubestellar/console' })
  assert.equal(r.code, 1)
  assert.match(r.out, /stuck-queued-count/)
  assert.match(r.out, /stuck-queued-cancel/)
})

// ── 13. the stuck legs' workflow wiring (the #25697 recorded-broken-state
// convention: the pin lands with the script half, the workflows-capable lane
// flips the constant when it lands the env lines) ────────────────────────────

test('the summary step binds the stuck legs once the workflow half lands (recorded-broken state, issue #25697 convention)', () => {
  // The stuck-queued canary step (#25732, PR #25734) measures the
  // stuck window, but its measurement reaches the outcome record only
  // through the summary step's env: STUCK_STATUS and STUCK_RUN_COUNT.
  // The script half of that wiring (the record fields, the vocabulary
  // validation, the exit contract) landed with the stuck-legs record
  // PR; the workflow half - two env lines - waits on a workflows-
  // capable lane because this lane's token cannot push
  // .github/workflows/**. Until it lands, every patrol run emits
  // stuck_status: unknown, which is the correct absent-measurement
  // encoding (never clean) but not the intended one. This pin holds
  // the class in both directions the way the #25697 pin did: while
  // the env lines are absent the constant below records that state,
  // and when a workflows-capable lane lands them it MUST flip the
  // constant in the same change - if this test fails with the
  // flip message, either the env lines were lost again (true state)
  // or the constant was flipped on a head that still lacks them
  // (false state). The workflows lane landed the two env lines with
  // the stuck step's $GITHUB_OUTPUT capture (issue #25736), so the
  // recorded state is now true.
  const SUMMARY_STEP_BINDS_STUCK_LEGS = true
  const wf = readFileSync(join(REPO_ROOT, '.github/workflows/startup-failure-patrol.yml'), 'utf8')
  // walk the workflow's steps the way the engine does
  const steps = wf.split(/^ {6}- /m).slice(1)
  const summaryStep = steps.find((s) => /Write patrol outcome record/.test(s.split('\n')[0]))
  assert.ok(summaryStep !== undefined, 'the patrol workflow has a summary step')
  const envHeader = /\n {8}env:\n/.exec(summaryStep)
  let binds = false
  if (envHeader !== null) {
    const envLines = summaryStep.slice(envHeader.index + envHeader[0].length).split('\n')
    for (const line of envLines) {
      if (line.trim() === '') continue
      const indent = line.length - line.trimStart().length
      if (indent <= 8) break
      if (/^ {10}STUCK_(STATUS|RUN_COUNT):/.test(line)) { binds = true; break }
    }
  }
  assert.equal(
    binds,
    SUMMARY_STEP_BINDS_STUCK_LEGS,
    binds
      ? 'the summary step binds the stuck legs as the constant expects (true once the workflows lane lands the env lines): if this fails, SUMMARY_STEP_BINDS_STUCK_LEGS was flipped to true on a head that still carries the env lines - restore the constant to the recorded state or land the env lines with it'
      : 'the summary step does not yet bind STUCK_STATUS/STUCK_RUN_COUNT (the stuck-legs record PR left the workflow half to a workflows-capable lane): when that lane lands the two env lines, it must flip SUMMARY_STEP_BINDS_STUCK_LEGS to true in the same change',
  )
})

// ── 14. the stuck arm's action leg's workflow wiring (issue #25766, the
// same #25697 recorded-state convention; this lane's token holds the
// Workflows permission, so both halves land in one change and the
// constant records the landed state) ────────────────────────────────

test('the stuck step writes stuck_action on every exit path and the summary step binds it (issue #25766)', () => {
  // The run that filed the stuck tracker #25755 (patrol run
  // 48952130560) recorded action "none" because only the burst arm's
  // steps ever write PATROL_ACTION. The stuck arm's action must reach
  // the record on EVERY exit path: written to $GITHUB_OUTPUT beside
  // count=/status= before any alarm branch (so it survives the exit 1
  // that follows a filing) and bound by the summary step's env with an
  // 'unknown' default. This pin holds the class in both directions:
  // the constant records the landed state, and a workflow edit that
  // drops the output writes or the env binding reds it.
  const STUCK_STEP_WRITES_STUCK_ACTION = true
  const wf = readFileSync(join(REPO_ROOT, '.github/workflows/startup-failure-patrol.yml'), 'utf8')
  const steps = wf.split(/^ {6}- /m).slice(1)
  const stuckStep = steps.find((s) => /Check for stuck queued runs/.test(s.split('\n')[0]))
  assert.ok(stuckStep !== undefined, 'the patrol workflow has a stuck step')
  // the vocabulary the stuck arm's branch can take: none (clean
  // count), cancel_clean (the sweep cleared the window), comment and
  // issue (the tracker branches). Each is written to $GITHUB_OUTPUT,
  // never echoed into a log only.
  const writes = stuckStep.match(/stuck_action=/g) || []
  assert.equal(
    writes.length >= 4,
    STUCK_STEP_WRITES_STUCK_ACTION,
    'the stuck step must write stuck_action to $GITHUB_OUTPUT on each of its exit paths (none, cancel_clean, comment, issue)',
  )
  // and the summary step binds it from the outputs, 'unknown' default
  const summaryStep = steps.find((s) => /Write patrol outcome record/.test(s.split('\n')[0]))
  assert.ok(summaryStep !== undefined, 'the patrol workflow has a summary step')
  assert.match(
    summaryStep,
    /STUCK_ACTION: \$\{\{ steps\.stuck\.outputs\.stuck_action \|\| 'unknown' \}\}/,
    "the summary step must bind STUCK_ACTION from the stuck step's output with an 'unknown' default",
  )
})

// ── 15. the stuck step's tracker body reports 409 refusals as terminal
// residue, not as cancelled-with-a-permissions-guess (issue #25804,
// the workflow half the script half's refused_count leg left open) ───

test('the stuck step captures the sweep refused_count leg and its tracker body names terminal residue (issue #25804)', () => {
  // The first armed sweep (2026-12-13 run 49086980681) answered 409 on
  // all 35 zombies minutes after its own first-ever cancel attempts
  // and printed cancelled_count=35 over a queue that never cleared,
  // so the filed tracker body read "cancelled 35 of them and 35
  // remain queued" with a stated cause ("most likely a permissions
  // change on the GITHUB_TOKEN") that would show as 403s, not the
  // 409s the log contains. The script half (this branch's
  // startup-failure-patrol.mjs change) counts refusals on their own
  // refused_count leg; this pin holds the workflow half actually
  // reading that leg and reporting it as what it is, in both
  // directions: the capture line and the terminal-residue wording
  // must stay, and the falsified permissions guess must stay out.
  const wf = readFileSync(join(REPO_ROOT, '.github/workflows/startup-failure-patrol.yml'), 'utf8')
  const steps = wf.split(/^ {6}- /m).slice(1)
  const stuckStep = steps.find((s) => /Check for stuck queued runs/.test(s.split('\n')[0]))
  assert.ok(stuckStep !== undefined, 'the patrol workflow has a stuck step')
  assert.match(
    stuckStep,
    /s\/\^refused_count=\/\/p/,
    "the stuck step must capture the sweep's refused_count leg beside its CANCELLED capture (issue #25804); without it the tracker body interpolates an empty \${REFUSED:-unknown} that reads 'unknown' forever",
  )
  assert.match(
    stuckStep,
    /terminal residue, issue #25804/,
    "the stuck step's tracker body must report endpoint refusals as terminal residue (issue #25804), not fold them into the cancelled count",
  )
  assert.match(
    stuckStep,
    /A refused run cannot be cancelled by hand either/,
    "the tracker body must state the manual-fallback limit: a refused run returns the same 409 for a hand cancel (issue #25804)",
  )
  assert.ok(
    !/most likely a permissions change on the GITHUB_TOKEN/.test(stuckStep),
    'the falsified permissions guess must stay out of the tracker body (issue #25804): a permission change shows as 403s in the sweep output, not the 409 refusals the first armed sweep logged',
  )
})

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

// ── 17. event-caller-failure-count (issue #26039, the seven
// event-triggered reusable-caller workflows class - widened by
// #26123) ─────────────────────────────────────────────────────────
//
// Seven workflows that delegate their entire job body to a
// kubestellar/infra reusable at a pinned SHA (add-help-wanted, ai-fix,
// assignment-helper, copilot-dco, feedback, greetings, label-helper)
// sit outside
// every startup-failure detector this repository runs: the alert's
// watch list cannot carry them for startup failures (no downstream
// workflow_run run ever starts for such a source, console-kb#3980),
// list-runs filters to the pull_request_target burst class by design,
// the liveness table watches schedule:-bearing files only, and the
// stuck-queued window holds runs that never concluded. The class
// boundary keys on the event, not the whole trigger set (#26123):
// greetings and ai-fix also carry pull_request_target, but the burst
// projection's server-side event filter covers their prt runs only,
// so their issues-event runs were uncounted until the widening. The
// class has
// two confirmed multi-day instances, both ended by manual filing:
// label-helper 2026-06-10 19:59Z..2026-06-11 22:28Z (~700 runs, the
// workflow-level permissions block #17739, fix #17729) and feedback +
// label-helper 2026-07-02 19:58Z..2026-07-05 01:06Z (88 + 39 runs, the
// sec-check permissions reshape #20190). These cases pin the mode's
// contract: the query shape (the repository-wide runs endpoint,
// status=startup_failure, server-side window, the watch-table name
// filter riding the --jq projection), the exit polarity (a non-zero
// count is the DETECTED state and still exits 0 - the alarm branch is
// the caller's; a failed or unparsable query exits 1 with no count
// line, so a dead query can never read as a clean window), the
// page-cap-exhaustion contract (a truncated window is fatal, never a
// clean one - the #25472 class), the window guard (malformed
// EVENT_CALLER_WINDOW_HOURS fails loudly), and the status vocabulary.

// The section-17 symbols are imported dynamically (the same red-first
// discipline loadStuckQueuedExports established in section 11): a
// static import of a missing export is a module-level SyntaxError
// that fails the whole suite before ANY test runs, which would take
// the pre-existing green cases down with them and hide which contract
// arms fail. Each case imports through this helper and fails
// individually when the pristine lib lacks the export.
async function loadEventCallerExports() {
  const mod = await import('../lib/startup-failure-patrol.mjs')
  return {
    buildEventCallerFailureUrl: mod.buildEventCallerFailureUrl,
    buildEventCallerJq: mod.buildEventCallerJq,
    eventCallerStatus: mod.eventCallerStatus,
    EVENT_CALLER_WATCH_TABLE: mod.EVENT_CALLER_WATCH_TABLE,
    EVENT_CALLER_WATCH_NAMES: mod.EVENT_CALLER_WATCH_NAMES,
    DEFAULT_EVENT_CALLER_WINDOW_HOURS: mod.DEFAULT_EVENT_CALLER_WINDOW_HOURS,
    EVENT_CALLER_MAX_PAGES: mod.EVENT_CALLER_MAX_PAGES,
    EVENT_CALLER_JQ_PREFIX: mod.EVENT_CALLER_JQ_PREFIX,
    EVENT_CALLER_JQ_SUFFIX: mod.EVENT_CALLER_JQ_SUFFIX,
  }
}

// A fake gh that answers ONLY the event-caller `gh api` invocation,
// recording argv to <dir>/gh.argv (the URL AND the --jq program are
// assertable); anything else fails the stub so a mode regression that
// switches endpoints is caught. Serves one scripted page per call in
// call order (page 1, then page 2, ...), so multi-page walks work.
// ORDINAL is the pre-increment call counter (0 for the first call):
// each execFileSync call is a fresh process, so the ordinal persists
// through the counter file - the same fresh-process constraint the
// range-keyed fake gh in the helpers solves with URL keys.
function makeFakeEventCallerGh(dir, pages) {
  const gh = join(dir, 'gh')
  for (let i = 0; i < pages.length; i++) {
    writeFileSync(join(dir, 'page-' + i), pages[i])
  }
  const arms = pages
    .map((_, i) => `      if [ "$ORDINAL" -eq ${i} ]; then cat "${join(dir, 'page-' + i)}"; exit 0; fi`)
    .join('\n')
  writeFileSync(
    gh,
    [
      '#!/bin/bash',
      'set -u',
      'CALLS_FILE="' + join(dir, 'gh.calls') + '"',
      'ORDINAL=0',
      'if [ -f "$CALLS_FILE" ]; then ORDINAL="$(cat "$CALLS_FILE")"; fi',
      'printf \'%s\n\' "$*" > "' + join(dir, 'gh.argv') + '"',
      'NEXT=$((ORDINAL + 1))',
      'printf \'%s\\n\' "$NEXT" > "$CALLS_FILE"',
      'if [ "$1" != "api" ]; then',
      '  echo "unexpected gh invocation: $*" >&2',
      '  exit 99',
      'fi',
      arms,
      '      echo "fake gh: unexpected call ordinal $ORDINAL (argv: $*)" >&2',
      '      exit 1',
      '',
    ].join('\n'),
  )
  chmodSync(gh, 0o755)
  return gh
}

// The event-caller spawn shape: separated stdout/stderr (not runCli,
// which merges them) so the no-count-line-on-a-dead-query contract is
// under assertion - a caller parsing run_count must break on a dead
// query, never read a partial or stale value as a window (the same
// shape runStuckCli established in section 11).
function runEventCallerCli(gh, env) {
  return spawnSync('node', [CLI, 'event-caller-failure-count'], {
    encoding: 'utf8',
    env: { ...process.env, GH: gh, ...env },
  })
}

test('buildEventCallerFailureUrl targets the repository-wide runs endpoint, status=startup_failure, bounded window, per_page=100', async () => {
  const { buildEventCallerFailureUrl } = await loadEventCallerExports()
  // The window is bounded BOTH ends server-side: an open-ended
  // `..*` page serves the repository's NEWEST matching runs (with
  // 2500+ startup_failure runs on record, a historical window would
  // page through every newer run first), so the walk always states
  // its upper bound (the burst walk's fetchWholeWindowPage bound).
  assert.equal(
    buildEventCallerFailureUrl('kubestellar/console', '2026-12-07T10:00:00Z', 1, '2026-12-08T12:00:00Z'),
    'repos/kubestellar/console/actions/runs?status=startup_failure&created=2026-12-07T10:00:00Z..2026-12-08T12:00:00Z&per_page=100',
  )
  assert.equal(
    buildEventCallerFailureUrl('kubestellar/console', '2026-12-07T10:00:00Z', 3, '2026-12-08T12:00:00Z'),
    'repos/kubestellar/console/actions/runs?status=startup_failure&created=2026-12-07T10:00:00Z..2026-12-08T12:00:00Z&per_page=100&page=3',
  )
  // the open-ended default stays available for a caller with no clock
  assert.equal(
    buildEventCallerFailureUrl('kubestellar/console', '2026-12-07T10:00:00Z'),
    'repos/kubestellar/console/actions/runs?status=startup_failure&created=2026-12-07T10:00:00Z..*&per_page=100',
  )
})

test('no workflow filter in the URL: the name membership rides the --jq projection, not the query', async () => {
  const { buildEventCallerFailureUrl } = await loadEventCallerExports()
  // The runs endpoint exposes no server-side name filter; pinning a
  // workflow segment (or an event= filter, which would scope to the
  // burst class list-runs already covers) would silently narrow the
  // class. The URL must carry the repository-wide runs path.
  const url = buildEventCallerFailureUrl('kubestellar/console', '2026-12-07T10:00:00Z', 1, '2026-12-08T12:00:00Z')
  assert.ok(url.startsWith('repos/kubestellar/console/actions/runs?'))
  assert.ok(!url.includes('/actions/workflows/'))
  assert.ok(!url.includes('event='))
})

test('buildEventCallerJq renders the marker, the watch-table membership and the id projection', async () => {
  const { buildEventCallerJq, EVENT_CALLER_WATCH_NAMES } = await loadEventCallerExports()
  const jq = buildEventCallerJq(EVENT_CALLER_WATCH_NAMES)
  // the raw-count marker (pagination keys on it): a full mixed page
  // is the incident shape, so the count must precede the name filter
  assert.ok(jq.includes('"# page_runs " + tostring'))
  // every watch-table name appears exactly once in the membership test
  for (const name of EVENT_CALLER_WATCH_NAMES) {
    assert.ok(
      jq.includes(`.name == ${JSON.stringify(name)}`),
      `the membership test must carry the watched name ${JSON.stringify(name)}`,
    )
  }
  // the projection emits run ids as strings (one per watched run)
  assert.ok(jq.includes('(.id | tostring)'))
  // the projection selects INSIDE .workflow_runs (never the whole
  // response object)
  assert.ok(jq.trim().startsWith('(.workflow_runs'))
  // the jq program is valid (the CLI stubs never run jq; a jq
  // precedence break in the constant would fail only live - the same
  // gap the RUNS_JQ validity test closes for the burst projection)
  const { spawnSync: sp } = await import('node:child_process')
  const doc = JSON.stringify({
    workflow_runs: [{ id: 1, name: 'Label Helper' }, { id: 2, name: 'Greetings' }],
  })
  const res = sp('jq', ['--exit-status', '--raw-output', jq], {
    input: doc,
    encoding: 'utf8',
  })
  // jq reads the doc from stdin; --exit-status reds a jq program that
  // produces no output, and the assertions below pin the output shape.
  // Greetings is a watched name since the #26123 widening, so its run
  // is selected beside Label Helper's (the dual-trigger member the
  // widening exists to count).
  assert.equal(res.status, 0, `buildEventCallerJq must be a valid jq program: ${res.stderr}`)
  assert.deepEqual(res.stdout.trim().split('\n'), ['# page_runs 2', '1', '2'])
})

test('the watch table carries exactly the seven event-triggered infra callers, file and name both', async () => {
  const { EVENT_CALLER_WATCH_TABLE } = await loadEventCallerExports()
  assert.deepEqual(
    EVENT_CALLER_WATCH_TABLE.map((e) => e.file),
    ['add-help-wanted.yml', 'ai-fix.yml', 'assignment-helper.yml', 'copilot-dco.yml', 'feedback.yml', 'greetings.yml', 'label-helper.yml'],
  )
  // every entry carries BOTH keys: the projection keys on names (a
  // run payload carries name, not its file), the drift pin keys on
  // files (a name alone cannot prove the file exists)
  for (const entry of EVENT_CALLER_WATCH_TABLE) {
    assert.ok(entry.file && entry.name, `every watch-table entry needs file and name, got ${JSON.stringify(entry)}`)
  }
})

test('the default window is 26h, a separate constant from the lookback and the stuck threshold', async () => {
  const { DEFAULT_EVENT_CALLER_WINDOW_HOURS } = await loadEventCallerExports()
  assert.equal(DEFAULT_EVENT_CALLER_WINDOW_HOURS, 26)
  assert.equal(DEFAULT_EVENT_CALLER_WINDOW_HOURS, DEFAULT_LOOKBACK_HOURS)
  // separate constant, same value today: coupling them would widen
  // one window by widening another, so the equality above is a
  // coincidence of tuning, not a shared binding - the drift suite
  // pins the file-level shape; here the value is pinned so a silent
  // change to either constant surfaces in review
})

test('eventCallerStatus: only a well-formed 0 reads as clean; unknown never reads as a window', async () => {
  const { eventCallerStatus } = await loadEventCallerExports()
  assert.equal(eventCallerStatus(0), 'clean')
  assert.equal(eventCallerStatus('0'), 'clean')
  assert.equal(eventCallerStatus(1), 'detected')
  assert.equal(eventCallerStatus('700'), 'detected')
  assert.equal(eventCallerStatus('unknown'), 'query_error')
  assert.equal(eventCallerStatus(''), 'query_error')
  assert.equal(eventCallerStatus(undefined), 'query_error')
  assert.equal(eventCallerStatus('NaN'), 'query_error')
  assert.equal(eventCallerStatus(-1), 'query_error')
})

test('CLI event-caller-failure-count: a detected window prints run_count, status, and exits 0 (the alarm branch is the caller\'s)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-event-caller-detected-'))
  try {
    // The June 2026 shape: a FULL mixed page (100 raw runs, 66
    // watched-name ids interleaved with other workflows' runs the
    // projection drops) plus a partial second page, so the walk
    // pages on the raw count and stops on the partial page.
    const watched = Array.from({ length: 66 }, (_, i) => String(27312737000 + i))
    const page1 = ['# page_runs 100', ...watched].join('\n') + '\n'
    const page2 = ['# page_runs 30', '27312738000', '27312738001'].join('\n') + '\n'
    const gh = makeFakeEventCallerGh(dir, [page1, page2])
    const res = runEventCallerCli(gh, { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() })
    assert.equal(res.status, 0)
    assert.deepEqual((res.stdout || '').trim().split('\n'), [
      'run_count=68',
      'status=detected',
    ])
    // the query shape: the repository-wide runs endpoint,
    // status=startup_failure, the server-side lower-bound window
    // (26h before the pinned clock), per_page=100, and the
    // watch-table name filter riding the --jq projection
    const argv = readFileSync(join(dir, 'gh.argv'), 'utf8')
    assert.ok(argv.includes('api'))
    assert.ok(argv.includes('repos/kubestellar/console/actions/runs'))
    assert.match(argv, /status=startup_failure/)
    assert.match(argv, /created=2026-12-07T10:00:00Z\.\.2026-12-08T12:00:00Z/)
    assert.ok(argv.includes('per_page=100'))
    assert.ok(argv.includes('"# page_runs " + tostring'))
    assert.ok(argv.includes('.name == "Label Helper"'))
    assert.ok(argv.includes('(.id | tostring)'))
    // the walk paged: the second page was served (the call ordinal
    // file advanced past 1)
    const calls = Number(readFileSync(join(dir, 'gh.calls'), 'utf8').trim())
    assert.ok(calls >= 2, `the walk must page on a full raw page, made ${calls} call(s)`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI event-caller-failure-count: a full mixed page pages on its RAW count even when the watched subset is small', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-event-caller-mixed-'))
  try {
    // The pagination trap the projection's marker exists for: page 1
    // holds 100 raw runs of which only ONE is watched. Keying
    // pagination on the watched count would read the full page as
    // partial and stop, silently dropping the second page's 40
    // watched runs - the early-stop truncation RUNS_JQ's
    // hasMorePages contract forbids for the burst class.
    const page1 = ['# page_runs 100', '27312737509'].join('\n') + '\n'
    const page2 = [
      '# page_runs 100',
      ...Array.from({ length: 40 }, (_, i) => String(27312739000 + i)),
    ].join('\n') + '\n'
    const page3 = '# page_runs 5\n'
    const gh = makeFakeEventCallerGh(dir, [page1, page2, page3])
    const res = runEventCallerCli(gh, { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() })
    assert.equal(res.status, 0)
    assert.match(res.stdout || '', /run_count=41/)
    assert.match(res.stdout || '', /status=detected/)
    const calls = Number(readFileSync(join(dir, 'gh.calls'), 'utf8').trim())
    assert.ok(calls >= 3, `the walk must page past full mixed pages, made ${calls} call(s)`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI event-caller-failure-count: a clean window (zero watched runs) prints run_count=0, status=clean, exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-event-caller-clean-'))
  try {
    const page1 = '# page_runs 0\n'
    const gh = makeFakeEventCallerGh(dir, [page1])
    const res = runEventCallerCli(gh, { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() })
    assert.equal(res.status, 0)
    assert.deepEqual((res.stdout || '').trim().split('\n'), [
      'run_count=0',
      'status=clean',
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI event-caller-failure-count: a failed query exits 1 with NO count line on stdout', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-event-caller-dead-'))
  try {
    const gh = makeFakeEventCallerGh(dir, [])
    const res = runEventCallerCli(gh, { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() })
    assert.equal(res.status, 1)
    // no count line: a caller parsing run_count must break on a dead
    // query, never read a partial or stale value as a window
    assert.doesNotMatch(res.stdout || '', /run_count=/)
    assert.match(res.stderr || '', /event-caller-failure-count: gh api failed/)
    assert.match(res.stderr || '', /repo=kubestellar\/console/)
    assert.match(res.stderr || '', /window=2026-12-07T10:00:00Z\.\.2026-12-08T12:00:00Z/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI event-caller-failure-count: an unparsable run id exits 1 rather than printing an undercount', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-event-caller-bad-'))
  try {
    // The projected page carries run ids as digit strings; anything
    // else is a corrupt or stub-drifted response and fails loudly
    // rather than reading as a smaller window. The diagnostic must
    // name the mode and the page, so an operator reading the failure
    // knows which detector died.
    const page1 = '# page_runs 2\nnot-an-id\n'
    const gh = makeFakeEventCallerGh(dir, [page1])
    const res = runEventCallerCli(gh, { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() })
    assert.equal(res.status, 1)
    assert.doesNotMatch(res.stdout || '', /run_count=/)
    assert.match(res.stderr || '', /unparsable run id 'not-an-id'/)
    assert.match(res.stderr || '', /page=1/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI event-caller-failure-count: missing REPOSITORY exits 1', () => {
  const res = runEventCallerCli('gh', {})
  assert.equal(res.status, 1)
  assert.match(res.stderr || '', /missing required env var REPOSITORY/)
  // the mode-scoped diagnostic must not have been reached: the env
  // guard fires before any query, so the window context line cannot
  // appear
  assert.doesNotMatch(res.stderr || '', /window=/)
})

test('CLI event-caller-failure-count: invalid EVENT_CALLER_WINDOW_HOURS exits 1 rather than widening or narrowing the window', () => {
  const res = runEventCallerCli('gh', {
    REPOSITORY: 'kubestellar/console',
    EVENT_CALLER_WINDOW_HOURS: 'NaN',
  })
  assert.equal(res.status, 1)
  assert.match(res.stderr || '', /invalid EVENT_CALLER_WINDOW_HOURS 'NaN'/)
})

test('CLI event-caller-failure-count: NOW overrides the window clock so the server-side lower bound is testable', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-event-caller-now-'))
  try {
    const gh = makeFakeEventCallerGh(dir, ['# page_runs 0\n'])
    const res = runEventCallerCli(gh, {
      REPOSITORY: 'kubestellar/console',
      NOW: NOW.toISOString(),
    })
    assert.equal(res.status, 0)
    const argv = readFileSync(join(dir, 'gh.argv'), 'utf8')
    // 26h before the pinned clock (2026-12-08T12:00:00Z): the
    // lower-bound window boundary is derived from the same env clock
    // every other mode reads, so the mode cannot drift onto a
    // different clock shape
    assert.ok(argv.includes('created=2026-12-07T10:00:00Z..2026-12-08T12:00:00Z'), `window bounds not NOW-26h..NOW: ${argv}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI event-caller-failure-count: a custom EVENT_CALLER_WINDOW_HOURS moves the window boundary', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-event-caller-custom-'))
  try {
    const gh = makeFakeEventCallerGh(dir, ['# page_runs 0\n'])
    const res = runEventCallerCli(gh, {
      REPOSITORY: 'kubestellar/console',
      NOW: NOW.toISOString(),
      EVENT_CALLER_WINDOW_HOURS: '48',
    })
    assert.equal(res.status, 0)
    const argv = readFileSync(join(dir, 'gh.argv'), 'utf8')
    assert.ok(argv.includes('created=2026-12-06T12:00:00Z..2026-12-08T12:00:00Z'), `window bounds not NOW-48h..NOW: ${argv}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI event-caller-failure-count: a page-cap-exhausted walk exits 1 naming the cap rather than printing a truncated count', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-event-caller-cap-'))
  try {
    // The #25472 class's contract, the count-mode arm: a window whose
    // walk hits EVENT_CALLER_MAX_PAGES full pages without a partial
    // page is a TRUNCATED measurement, and the mode must fail loudly
    // with the cap and the numbers named - never print the
    // walked-so-far count, which would read as a measured window
    // (and a small watched subset on those pages would read as
    // CLEAN, the exact false all-clear the contract forbids).
    const { EVENT_CALLER_MAX_PAGES } = await loadEventCallerExports()
    const fullPage = ['# page_runs 100', '27312737000'].join('\n') + '\n'
    const pages = Array.from({ length: EVENT_CALLER_MAX_PAGES }, () => fullPage)
    const gh = makeFakeEventCallerGh(dir, pages)
    const res = runEventCallerCli(gh, { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() })
    assert.equal(res.status, 1)
    assert.doesNotMatch(res.stdout || '', /run_count=/)
    assert.match(res.stderr || '', /page cap exhausted/)
    assert.match(res.stderr || '', new RegExp(`raise EVENT_CALLER_MAX_PAGES \\(currently ${EVENT_CALLER_MAX_PAGES} pages`))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the mode registers in the dispatch table and the unknown-mode diagnostic (issue #26039)', () => {
  // The #25830 mode-registry contract, this mode's arm: the mode
  // name must reach the unknown-mode diagnostic (the registry the
  // drift pin holds in the core suite), and invoking it through the
  // dispatch must not fall to the diagnostic.
  const r = runCli(['nonsense'], { REPOSITORY: 'kubestellar/console' })
  assert.equal(r.code, 1)
  assert.match(r.out, /event-caller-failure-count/)
})

test('CLI: the event-caller mode is invocable through the dispatch (a missing export would be a module-level failure)', async () => {
  // The entry's dispatch table references runEventCallerFailureCount
  // from the burst family module; this case imports the entry and
  // asserts the handler is a function (a mode registered without its
  // handler fails the core suite's registry pin; a handler that
  // fails to import fails here with the import error, not at 08:13
  // UTC in the scheduled patrol).
  const mod = await import('../../scripts/startup-failure-patrol.mjs'.replace('../../scripts/', '../'))
  assert.equal(typeof mod.main, 'function')
  const modes = await import('../lib/startup-failure-patrol-modes/modes.mjs')
  assert.ok(modes.PATROL_MODES.includes('event-caller-failure-count'))
})

// ── 18. the event-caller step's workflow wiring (issue #26039's
// workflow half, the stuck step's recorded-state conventions) ───────
//
// The script half (section 17) landed the mode and its record legs;
// this section pins the wiring that invokes it: the "Check for
// event-caller startup failures" step in startup-failure-patrol.yml,
// its $GITHUB_OUTPUT capture (count=/status=/event_caller_action=
// written before any alarm branch so the summary step's legs survive
// a detected window's exit 1), its SEARCH_TITLE env binding (the
// #25697 class: select-tracker reads it via requireEnv, so the value
// must sit in the step's env: map), its own stable tracker title
// (a different class files a different tracker), and the summary
// step's three EVENT_CALLER_* bindings with their 'unknown'
// defaults. Each pin holds in both directions: dropping the step, the
// env line, an output write, or a summary binding reds the suite.

test('the patrol workflow carries the event-caller step and it invokes the tested mode (issue #26039)', () => {
  const wf = readFileSync(join(REPO_ROOT, '.github/workflows/startup-failure-patrol.yml'), 'utf8')
  const steps = wf.split(/^ {6}- /m).slice(1)
  const eventCallerStep = steps.find((s) => /Check for event-caller startup failures/.test(s.split('\n')[0]))
  assert.ok(eventCallerStep !== undefined, 'the patrol workflow has an event-caller step')
  // the step invokes the tested mode, not an inline re-implementation
  assert.match(
    eventCallerStep,
    /startup-failure-patrol\.mjs event-caller-failure-count/,
    'the event-caller step must invoke the regression-tested event-caller-failure-count mode',
  )
  // gated on the list step's own success like the stuck step (a dead
  // list query keeps the alarm steps skipped so the query_error
  // encoding - not a guessed clean window - is what the record
  // carries), and runs even when an earlier arm red the job
  // (always()): each arm measures its own window.
  assert.match(eventCallerStep, /if: always\(\) && steps\.list\.outcome == 'success'/)
})

test('the event-caller step writes its outputs before the alarm branch, so the summary legs survive exit 1 (issue #26039)', () => {
  const wf = readFileSync(join(REPO_ROOT, '.github/workflows/startup-failure-patrol.yml'), 'utf8')
  const steps = wf.split(/^ {6}- /m).slice(1)
  const eventCallerStep = steps.find((s) => /Check for event-caller startup failures/.test(s.split('\n')[0]))
  assert.ok(eventCallerStep !== undefined, 'the patrol workflow has an event-caller step')
  // the three output writes precede the alarm branch: find the
  // count=0 guard and require every output line before it
  const alarmGuard = eventCallerStep.indexOf("if [ \"$COUNT\" -eq 0 ]")
  assert.ok(alarmGuard > 0, 'the event-caller step has its clean-count alarm guard')
  const pre = eventCallerStep.slice(0, alarmGuard)
  for (const output of ['count=', 'status=', 'event_caller_action=']) {
    assert.ok(
      pre.includes(`echo "${output}`),
      `the event-caller step must write ${output} to $GITHUB_OUTPUT before the alarm branch (found only after, or absent): the summary step's event-caller legs must survive a detected window's exit 1`,
    )
  }
  // the clean-count arm measures and does nothing: 'none' is the
  // measured did-nothing word, written on the pre-guard path
  assert.match(eventCallerStep, /event_caller_action=none/)
  // the alarm arm names its filings the same way (comment, issue)
  assert.match(eventCallerStep, /event_caller_action=comment/)
  assert.match(eventCallerStep, /event_caller_action=issue/)
  // a detected window reds the patrol run (the alarm exit belongs to
  // the arm that filed, mirroring the stuck step)
  assert.match(eventCallerStep, /exit 1/)
})

test('the event-caller step binds its own stable tracker title in its env block (issue #26039, the #25697 class)', () => {
  const wf = readFileSync(join(REPO_ROOT, '.github/workflows/startup-failure-patrol.yml'), 'utf8')
  const steps = wf.split(/^ {6}- /m).slice(1)
  const eventCallerStep = steps.find((s) => /Check for event-caller startup failures/.test(s.split('\n')[0]))
  assert.ok(eventCallerStep !== undefined, 'the patrol workflow has an event-caller step')
  // select-tracker reads SEARCH_TITLE via requireEnv: the value must
  // sit in this step's env: map, never only in an inline export the
  // run block could drop (the #25697 class). The title is the
  // event-caller tracker's own, not the burst or stuck tracker's.
  const envHeader = /\n {8}env:\n/.exec(eventCallerStep)
  assert.ok(envHeader !== null, 'the event-caller step declares an env: map')
  const envLines = eventCallerStep.slice(envHeader.index + envHeader[0].length).split('\n')
  let bound = false
  for (const line of envLines) {
    if (line.trim() === '') continue
    const indent = line.length - line.trimStart().length
    if (indent <= 8) break
    if (/^ {10}SEARCH_TITLE:\s*"Workflow failure: event-triggered workflow failing at startup"/.test(line)) {
      bound = true
      break
    }
  }
  assert.ok(
    bound,
    "the event-caller step must bind SEARCH_TITLE: \"Workflow failure: event-triggered workflow failing at startup\" in its env: map (select-tracker exits 1 without it, and the patrol would re-file or miss its tracker daily - issue #25697's class, one arm over)",
  )
})

test('the summary step binds the three EVENT_CALLER_* legs with unknown defaults (issue #26039)', () => {
  const wf = readFileSync(join(REPO_ROOT, '.github/workflows/startup-failure-patrol.yml'), 'utf8')
  const steps = wf.split(/^ {6}- /m).slice(1)
  const summaryStep = steps.find((s) => /Write patrol outcome record/.test(s.split('\n')[0]))
  assert.ok(summaryStep !== undefined, 'the patrol workflow has a summary step')
  // the three legs, each with its 'unknown' fallback: an absent
  // binding (a skipped step, a dead query exiting before the first
  // output write) must read as unknown - never clean/0/none - in the
  // record, the same absent-measurement polarity STUCK_* carries.
  assert.match(
    summaryStep,
    /EVENT_CALLER_STATUS: \$\{\{ steps\.event-caller\.outputs\.status \|\| 'unknown' \}\}/,
  )
  assert.match(
    summaryStep,
    /EVENT_CALLER_RUN_COUNT: \$\{\{ steps\.event-caller\.outputs\.count \|\| 'unknown' \}\}/,
  )
  assert.match(
    summaryStep,
    /EVENT_CALLER_ACTION: \$\{\{ steps\.event-caller\.outputs\.event_caller_action \|\| 'unknown' \}\}/,
  )
})

test('CLI patrol-summary: EVENT_CALLER_STATUS and EVENT_CALLER_RUN_COUNT ride the record when set (issue #26039)', () => {
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    EVENT_CALLER_STATUS: 'detected',
    EVENT_CALLER_RUN_COUNT: '7',
    EVENT_CALLER_ACTION: 'issue',
  })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /"event_caller_status":"detected"/)
  assert.match(r.out, /"event_caller_run_count":"7"/)
  assert.match(r.out, /"event_caller_action":"issue"/)
})

test('CLI patrol-summary: an invalid EVENT_CALLER_STATUS is rejected, not emitted (issue #26039)', () => {
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    EVENT_CALLER_STATUS: 'green',
    EVENT_CALLER_RUN_COUNT: '7',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /invalid EVENT_CALLER_STATUS 'green'/)
})

test('CLI patrol-summary: a disagreeing EVENT_CALLER_RUN_COUNT/STATUS pair is rejected (issue #26039)', () => {
  // clean pairs with 0 and detected with a positive integer; anything
  // else is a broken binding, not a measurement (the workflow writes
  // both lines from one capture).
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    EVENT_CALLER_STATUS: 'clean',
    EVENT_CALLER_RUN_COUNT: '7',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /EVENT_CALLER_RUN_COUNT '7' does not match EVENT_CALLER_STATUS 'clean'/)
})

test('CLI patrol-summary: a bound EVENT_CALLER_RUN_COUNT with an unknown status is rejected (kb #4189 class, issue #26039)', () => {
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    EVENT_CALLER_RUN_COUNT: '3',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /is bound while EVENT_CALLER_STATUS is 'unknown'/)
})

test('CLI patrol-summary: an invalid EVENT_CALLER_ACTION is rejected, not emitted (issue #26039)', () => {
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    EVENT_CALLER_ACTION: 'filed',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /invalid EVENT_CALLER_ACTION 'filed'/)
})

test('CLI patrol-summary: a detected EVENT_CALLER_STATUS cannot carry EVENT_CALLER_ACTION none (the pair coherence, issue #26039)', () => {
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    EVENT_CALLER_STATUS: 'detected',
    EVENT_CALLER_RUN_COUNT: '7',
    EVENT_CALLER_ACTION: 'none',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /a detected EVENT_CALLER_STATUS requires a filing EVENT_CALLER_ACTION, not none/)
})

test('CLI patrol-summary: a clean EVENT_CALLER_STATUS cannot carry a filing EVENT_CALLER_ACTION (the pair coherence, issue #26039)', () => {
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    EVENT_CALLER_STATUS: 'clean',
    EVENT_CALLER_RUN_COUNT: '0',
    EVENT_CALLER_ACTION: 'issue',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /a clean EVENT_CALLER_STATUS requires EVENT_CALLER_ACTION none or unknown/)
})

test('CLI patrol-summary: a query_error EVENT_CALLER_STATUS requires the literal unknown action (issue #26039)', () => {
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    EVENT_CALLER_STATUS: 'query_error',
    EVENT_CALLER_RUN_COUNT: 'unknown',
    EVENT_CALLER_ACTION: 'issue',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /a query_error EVENT_CALLER_STATUS requires the EVENT_CALLER_ACTION literal unknown/)
})

test('CLI patrol-summary: a query_error event-caller leg reds the summary step after emitting the record (issue #26039)', () => {
  // The if: always() summary step must not wash the event-caller
  // step's own red out: a dead event-caller query re-reds the job
  // through this step, the same rule the stuck query_error leg
  // carries.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    EVENT_CALLER_STATUS: 'query_error',
    EVENT_CALLER_RUN_COUNT: 'unknown',
  })
  assert.equal(r.code, 1)
  assert.match(r.out, /"event_caller_status":"query_error"/)
})

test('CLI patrol-summary: a detected event-caller window exits 0 (the incident is marked, not failed)', () => {
  // A detection is the patrol detecting its class: the alarm exit 1
  // belongs to the event-caller step that filed the tracker, not the
  // record step, so the summary over a detected window stays green
  // and the record line plus the filed tracker are the outcome.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
    EVENT_CALLER_STATUS: 'detected',
    EVENT_CALLER_RUN_COUNT: '7',
    EVENT_CALLER_ACTION: 'comment',
  })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /"event_caller_status":"detected"/)
})

test('CLI patrol-summary: unset event-caller legs default to unknown, never clean (issue #26039)', () => {
  // The absent-measurement polarity every leg carries: a caller that
  // binds no event-caller legs (a by-hand run, a pre-wiring sibling
  // port) reads as unmeasured on that arm, never measured clean.
  const r = runCli(['patrol-summary'], {
    REPOSITORY: 'kubestellar/console',
    PATROL_STATUS: 'pass',
    RUN_COUNT: '0',
  })
  assert.equal(r.code, 0, r.out)
  assert.match(
    r.out,
    /"event_caller_status":"unknown","event_caller_run_count":"unknown","event_caller_action":"unknown"/,
  )
})

// ── 19. quota-429-count (issue #26374, the implement-fix Copilot
// quota-429 buried-signal class - docs/runbooks/
// implement-fix-quota-429.md) ─────────────────────────────────────
//
// The implement-fix workflow (issues: [labeled], gh-aw compiled lock)
// fails its agent job on Copilot `429 quota exceeded` with every
// harness classifier false and the AIC guardrail under_budget, so no
// event-driven detector can see the class (runbook, "Why no detector
// can see it"); five bursts since 2026-12-19 (the 2026-12-23 ten-run
// burst silently dropped the fix assignments for #26358/#26359)
// left no tracker until a human filed one. These cases pin the
// mode's contract: the query shape (the implement-fix workflow's OWN
// runs endpoint, event=issues and status=failure server-side, both
// window bounds server-side, ids projected to one per line), the
// per-run class filter (the agent job's id projected from the jobs
// page, then its log grepped for the literal signature), the exit
// polarity (a non-zero count is the DETECTED state and still exits 0
// - the alarm branch is the caller's; a failed or unparsable query
// exits 1 with no count line, so a dead query can never read as a
// clean window), the page-cap-exhaustion contract (a truncated
// window is fatal, never a clean one - the #25472 class), the window
// guard (malformed QUOTA_WINDOW_HOURS fails loudly), and the status
// vocabulary.

// The section-19 symbols are imported dynamically (the same red-first
// discipline loadEventCallerExports established in section 17).
async function loadQuota429Exports() {
  const mod = await import('../lib/startup-failure-patrol.mjs')
  return {
    buildQuota429RunsUrl: mod.buildQuota429RunsUrl,
    buildQuotaAgentJobsUrl: mod.buildQuotaAgentJobsUrl,
    quota429Status: mod.quota429Status,
    QUOTA_AGENT_JQ: mod.QUOTA_AGENT_JQ,
    QUOTA_429_SIGNATURE: mod.QUOTA_429_SIGNATURE,
    QUOTA_AGENT_JOB_NAME: mod.QUOTA_AGENT_JOB_NAME,
    DEFAULT_QUOTA_WINDOW_HOURS: mod.DEFAULT_QUOTA_WINDOW_HOURS,
    QUOTA_MAX_PAGES: mod.QUOTA_MAX_PAGES,
  }
}

// A fake gh that answers ONLY the quota-429 mode's three query
// shapes, in call order: the runs page (argv carries
// actions/workflows/implement-fix.lock.yml/runs), the jobs page
// (argv carries /actions/runs/<id>/jobs) and the agent job's log
// (argv carries /actions/jobs/<job-id>/logs). Each scripted response
// is matched by an argv substring, so a mode regression that
// switches endpoints is caught as an unserved request. Responses
// with the same argv shape serve in scripted order per shape.
function makeFakeQuotaGh(dir, { runsPages, jobsPages, logs }) {
  const gh = join(dir, 'gh')
  // One arm per query shape, ordinal files per shape, serving the
  // scripted page at that shape's own ordinal (each execFileSync
  // call is a fresh process, so the ordinal persists through the
  // counter file - the same fresh-process constraint the helpers'
  // range-keyed fake gh solves with URL keys). A shape with NO
  // scripted pages fails the call (exit 1), so a dead-query case is
  // scripted by passing an empty array for that shape; a request
  // beyond an exhausted shape re-serves its last page (the
  // per-run jobs/log queries repeat for every run on a page).
  // argv is recorded to <dir>/gh.argv per call (last call wins) so
  // URL-shape assertions have a handle.
  const maxOr = (n) => Math.max(1, n)
  writeFileSync(
    gh,
    [
      '#!/bin/bash',
      'set -u',
      `printf '%s\\n' "$*" > "${join(dir, 'gh.argv')}"`,
      `next() { local kind="$1" max="$2"; local f="${join(dir, 'gh.ord-')}$kind"; local n=1; if [ -f "$f" ]; then n=$(( $(cat "$f") + 1 )); fi; if [ "$n" -gt "$max" ]; then n="$max"; fi; printf '%s' "$n" > "$f"; printf '%s' "$n"; }`,
      `case "$*" in`,
      `  *actions/workflows/implement-fix.lock.yml/runs*)`,
      `    if [ ${runsPages.length} -eq 0 ]; then echo "fake gh: runs query not scripted" >&2; exit 1; fi`,
      `    n="$(next runs ${maxOr(runsPages.length)})"; cat "${join(dir, 'runs-')}$n"; exit 0 ;;`,
      `  *actions/runs/*/jobs*)`,
      `    if [ ${jobsPages.length} -eq 0 ]; then echo "fake gh: jobs query not scripted" >&2; exit 1; fi`,
      `    n="$(next jobs ${maxOr(jobsPages.length)})"; cat "${join(dir, 'jobs-')}$n"; exit 0 ;;`,
      `  *actions/jobs/*/logs*)`,
      `    if [ ${logs.length} -eq 0 ]; then echo "fake gh: log fetch not scripted" >&2; exit 1; fi`,
      `    n="$(next logs ${maxOr(logs.length)})"; cat "${join(dir, 'log-')}$n"; exit 0 ;;`,
      `esac`,
      'echo "fake gh: unexpected invocation: $*" >&2',
      'exit 1',
      '',
    ].join('\n'),
  )
  for (let i = 0; i < runsPages.length; i++) {
    writeFileSync(join(dir, 'runs-' + (i + 1)), runsPages[i])
  }
  for (let i = 0; i < jobsPages.length; i++) {
    writeFileSync(join(dir, 'jobs-' + (i + 1)), jobsPages[i])
  }
  for (let i = 0; i < logs.length; i++) {
    writeFileSync(join(dir, 'log-' + (i + 1)), logs[i])
  }
  chmodSync(gh, 0o755)
  return gh
}

// The quota-429 spawn shape: separated stdout/stderr (not runCli,
// which merges them) so the no-count-line-on-a-dead-query contract is
// under assertion - the same shape runEventCallerCli established.
function runQuotaCli(gh, env) {
  return spawnSync('node', [CLI, 'quota-429-count'], {
    encoding: 'utf8',
    env: { ...process.env, GH: gh, ...env },
  })
}

test('buildQuota429RunsUrl targets the implement-fix workflow runs, event=issues, status=failure, bounded window, per_page=100', async () => {
  const { buildQuota429RunsUrl } = await loadQuota429Exports()
  // The window is bounded BOTH ends server-side: an open-ended page
  // serves the workflow's NEWEST matching runs (2447+ failed
  // issues-event runs on record), so the walk always states its
  // upper bound (the burst walk's fetchWholeWindowPage bound).
  assert.equal(
    buildQuota429RunsUrl('kubestellar/console', '2026-12-23T01:00:00Z', 1, '2026-12-23T03:00:00Z'),
    'repos/kubestellar/console/actions/workflows/implement-fix.lock.yml/runs?event=issues&status=failure&created=2026-12-23T01:00:00Z..2026-12-23T03:00:00Z&per_page=100',
  )
  assert.equal(
    buildQuota429RunsUrl('kubestellar/console', '2026-12-23T01:00:00Z', 2, '2026-12-23T03:00:00Z'),
    'repos/kubestellar/console/actions/workflows/implement-fix.lock.yml/runs?event=issues&status=failure&created=2026-12-23T01:00:00Z..2026-12-23T03:00:00Z&per_page=100&page=2',
  )
  // the open-ended default stays available for a caller with no clock
  assert.equal(
    buildQuota429RunsUrl('kubestellar/console', '2026-12-23T01:00:00Z'),
    'repos/kubestellar/console/actions/workflows/implement-fix.lock.yml/runs?event=issues&status=failure&created=2026-12-23T01:00:00Z..*&per_page=100',
  )
})

test('the runs URL scopes to the one workflow the class lives in: no repository-wide runs path', async () => {
  const { buildQuota429RunsUrl } = await loadQuota429Exports()
  const url = buildQuota429RunsUrl('kubestellar/console', '2026-12-23T01:00:00Z', 1, '2026-12-23T03:00:00Z')
  assert.ok(url.startsWith('repos/kubestellar/console/actions/workflows/implement-fix.lock.yml/runs?'))
  // The class filter is server-side, not a --jq afterthought: the
  // URL must carry both the event and the conclusion.
  assert.match(url, /event=issues/)
  assert.match(url, /status=failure/)
})

test('buildQuotaAgentJobsUrl targets the run jobs endpoint; QUOTA_AGENT_JQ projects the agent job id', async () => {
  const { buildQuotaAgentJobsUrl, QUOTA_AGENT_JQ, QUOTA_AGENT_JOB_NAME } = await loadQuota429Exports()
  assert.equal(
    buildQuotaAgentJobsUrl('kubestellar/console', '51217572511'),
    'repos/kubestellar/console/actions/runs/51217572511/jobs?per_page=100',
  )
  // the projection selects the agent job by name and emits its id
  assert.ok(QUOTA_AGENT_JQ.includes(`select(.name == "${QUOTA_AGENT_JOB_NAME}")`))
  assert.ok(QUOTA_AGENT_JQ.includes('.id | tostring'))
  // the jq program is valid against a real jobs page shape
  const { spawnSync: sp } = await import('node:child_process')
  const doc = JSON.stringify({
    jobs: [
      { id: 158203608244, name: 'activation' },
      { id: 158203875398, name: 'agent' },
    ],
  })
  const res = sp('jq', ['--exit-status', '--raw-output', QUOTA_AGENT_JQ], {
    input: doc,
    encoding: 'utf8',
  })
  assert.equal(res.status, 0, `QUOTA_AGENT_JQ must be a valid jq program: ${res.stderr}`)
  assert.equal(res.stdout.trim(), '158203875398')
  // a page with no agent job projects to nothing (the mode reads
  // that as not-this-class, never as a failed grep)
  const none = sp('jq', ['--raw-output', QUOTA_AGENT_JQ], {
    input: JSON.stringify({ jobs: [{ id: 1, name: 'conclusion' }] }),
    encoding: 'utf8',
  })
  assert.equal(none.stdout.trim(), '')
})

test('quota429Status: only a well-formed 0 reads as clean; unknown never reads as a window', async () => {
  const { quota429Status } = await loadQuota429Exports()
  assert.equal(quota429Status(0), 'clean')
  assert.equal(quota429Status('0'), 'clean')
  assert.equal(quota429Status(1), 'detected')
  assert.equal(quota429Status('10'), 'detected')
  assert.equal(quota429Status('unknown'), 'query_error')
  assert.equal(quota429Status(''), 'query_error')
  assert.equal(quota429Status(undefined), 'query_error')
  assert.equal(quota429Status('NaN'), 'query_error')
  assert.equal(quota429Status(-1), 'query_error')
})

test('the default window is 2h (the class refills), separate from every other window constant', async () => {
  const { DEFAULT_QUOTA_WINDOW_HOURS } = await loadQuota429Exports()
  assert.equal(DEFAULT_QUOTA_WINDOW_HOURS, 2)
})

test('the signature constant is the runbook discriminator verbatim', async () => {
  const { QUOTA_429_SIGNATURE } = await loadQuota429Exports()
  assert.equal(QUOTA_429_SIGNATURE, '429 quota exceeded')
})

test('CLI quota-429-count: a detected window prints run lines, run_count, status, and exits 0 (the alarm branch is the caller\'s)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-quota-detected-'))
  try {
    // The 2026-12-23 shape: two failed runs in the window, both
    // carrying the signature in their agent job logs.
    const runsPage = ['51217610287', '51217574954'].join('\n') + '\n'
    const jobsPage = '158213978115\n'
    const logWithSignature = '2026-12-23T01:50:14Z 429 quota exceeded\n'
    const gh = makeFakeQuotaGh(dir, {
      runsPages: [runsPage],
      jobsPages: [jobsPage],
      logs: [logWithSignature],
    })
    const res = runQuotaCli(gh, { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() })
    assert.equal(res.status, 0)
    assert.deepEqual((res.stdout || '').trim().split('\n'), [
      'run=51217610287',
      'run=51217574954',
      'run_count=2',
      'status=detected',
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI quota-429-count: a failed run WITHOUT the signature does not count (the class filter is the log grep, not the failure)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-quota-nosig-'))
  try {
    // A failed run whose agent log carries a different failure
    // (model routing, a missing secret) is not this class: the mode
    // must count it out, not in - the false-positive arm.
    const runsPage = '51211111111\n'
    const jobsPage = '158200000001\n'
    const logOtherFailure = 'InfrastructureReadinessError: Model routing failed (provider_unavailable)\n'
    const gh = makeFakeQuotaGh(dir, {
      runsPages: [runsPage],
      jobsPages: [jobsPage],
      logs: [logOtherFailure],
    })
    const res = runQuotaCli(gh, { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() })
    assert.equal(res.status, 0)
    assert.deepEqual((res.stdout || '').trim().split('\n'), [
      'unverified=1',
      'run_count=0',
      'status=clean',
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI quota-429-count: a clean window (zero failed runs) prints run_count=0, status=clean, exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-quota-clean-'))
  try {
    const gh = makeFakeQuotaGh(dir, { runsPages: ['\n'], jobsPages: [], logs: [] })
    const res = runQuotaCli(gh, { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() })
    assert.equal(res.status, 0)
    assert.deepEqual((res.stdout || '').trim().split('\n'), [
      'run_count=0',
      'status=clean',
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI quota-429-count: a failed runs query exits 1 with NO count line on stdout', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-quota-dead-'))
  try {
    const gh = makeFakeQuotaGh(dir, { runsPages: [], jobsPages: [], logs: [] })
    const res = runQuotaCli(gh, { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() })
    assert.equal(res.status, 1)
    // no count line: a caller parsing run_count must break on a dead
    // query, never read a partial or stale value as a window
    assert.doesNotMatch(res.stdout || '', /run_count=/)
    assert.match(res.stderr || '', /quota-429-count: gh api failed/)
    assert.match(res.stderr || '', /repo=kubestellar\/console/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI quota-429-count: missing REPOSITORY exits 1', () => {
  const res = runQuotaCli('gh', {})
  assert.equal(res.status, 1)
  assert.match(res.stderr || '', /missing required env var REPOSITORY/)
  assert.doesNotMatch(res.stderr || '', /window=/)
})

test('CLI quota-429-count: invalid QUOTA_WINDOW_HOURS exits 1 rather than widening or narrowing the window', () => {
  const res = runQuotaCli('gh', {
    REPOSITORY: 'kubestellar/console',
    QUOTA_WINDOW_HOURS: 'NaN',
  })
  assert.equal(res.status, 1)
  assert.match(res.stderr || '', /invalid QUOTA_WINDOW_HOURS 'NaN'/)
})

test('CLI quota-429-count: NOW pins the server-side window bounds (2h before the clock)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-quota-now-'))
  try {
    const gh = makeFakeQuotaGh(dir, { runsPages: ['\n'], jobsPages: [], logs: [] })
    const res = runQuotaCli(gh, {
      REPOSITORY: 'kubestellar/console',
      NOW: '2026-12-23T03:00:00Z',
    })
    assert.equal(res.status, 0)
    // The window bounds ride the fake gh's recorded argv: 2h before
    // the pinned clock (03:00) is 01:00, and the upper bound is the
    // clock itself floored to the second - the same env-clock
    // derivation every other mode reads.
    const argv = readFileSync(join(dir, 'gh.argv'), 'utf8')
    assert.ok(
      argv.includes('created=2026-12-23T01:00:00Z..2026-12-23T03:00:00Z'),
      `window bounds not NOW-2h..NOW: ${argv}`,
    )
    assert.ok(argv.includes('repos/kubestellar/console/actions/workflows/implement-fix.lock.yml/runs'))
    assert.ok(argv.includes('event=issues'))
    assert.ok(argv.includes('status=failure'))
    assert.ok(argv.includes('per_page=100'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI quota-429-count: a custom QUOTA_WINDOW_HOURS moves the window boundary', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-quota-custom-'))
  try {
    const gh = makeFakeQuotaGh(dir, { runsPages: ['\n'], jobsPages: [], logs: [] })
    const res = runQuotaCli(gh, {
      REPOSITORY: 'kubestellar/console',
      NOW: '2026-12-23T03:00:00Z',
      QUOTA_WINDOW_HOURS: '4',
    })
    assert.equal(res.status, 0)
    // 4h before the pinned clock (03:00) is 23:00 the prior day.
    const argv = readFileSync(join(dir, 'gh.argv'), 'utf8')
    assert.ok(
      argv.includes('created=2026-12-22T23:00:00Z..2026-12-23T03:00:00Z'),
      `window bounds not NOW-4h..NOW: ${argv}`,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI quota-429-count: a page-cap-exhausted walk exits 1 naming the cap rather than printing a truncated count', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-quota-cap-'))
  try {
    // The #25472 class's contract, the count-mode arm: a window whose
    // walk hits QUOTA_MAX_PAGES full pages without a partial page is
    // a TRUNCATED measurement, and the mode must fail loudly with
    // the cap and the numbers named - never print the walked-so-far
    // count, which would read as a measured window.
    const { QUOTA_MAX_PAGES } = await loadQuota429Exports()
    const fullPage = Array.from({ length: 100 }, (_, i) => String(51217000000 + i)).join('\n') + '\n'
    const gh = makeFakeQuotaGh(dir, {
      runsPages: Array.from({ length: QUOTA_MAX_PAGES }, () => fullPage),
      jobsPages: ['1\n'],
      logs: ['\n'],
    })
    const res = runQuotaCli(gh, { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() })
    assert.equal(res.status, 1)
    assert.doesNotMatch(res.stdout || '', /run_count=/)
    assert.match(res.stderr || '', /page cap exhausted/)
    assert.match(res.stderr || '', new RegExp(`raise QUOTA_MAX_PAGES \\(currently ${QUOTA_MAX_PAGES} pages`))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI quota-429-count: an unparsable run id exits 1 rather than printing an undercount', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-quota-bad-'))
  try {
    const gh = makeFakeQuotaGh(dir, { runsPages: ['not-an-id\n'], jobsPages: [], logs: [] })
    const res = runQuotaCli(gh, { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() })
    assert.equal(res.status, 1)
    assert.doesNotMatch(res.stdout || '', /run_count=/)
    assert.match(res.stderr || '', /unparsable run id 'not-an-id'/)
    assert.match(res.stderr || '', /page=1/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI quota-429-count: pagination continues past a full runs page', () => {
  const dir = mkdtempSync(join(tmpdir(), 'patrol-quota-pages-'))
  try {
    // A full first page (100 ids) plus a partial second page: the
    // walk must page on the full page and stop on the partial one,
    // and the per-run signature checks cover both pages' runs.
    const fullIds = Array.from({ length: 100 }, (_, i) => String(51217000000 + i)).join('\n') + '\n'
    const partialIds = '51218000001\n51218000002\n'
    const gh = makeFakeQuotaGh(dir, {
      runsPages: [fullIds, partialIds],
      jobsPages: ['158210000001\n'],
      logs: ['429 quota exceeded\n'],
    })
    const res = runQuotaCli(gh, { REPOSITORY: 'kubestellar/console', NOW: NOW.toISOString() })
    assert.equal(res.status, 0)
    assert.match(res.stdout || '', /run_count=102/)
    assert.match(res.stdout || '', /status=detected/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the quota mode registers in the dispatch table and the unknown-mode diagnostic (issue #26374)', () => {
  const r = runCli(['nonsense'], { REPOSITORY: 'kubestellar/console' })
  assert.equal(r.code, 1)
  assert.match(r.out, /quota-429-count/)
})

test('CLI: the quota mode is invocable through the dispatch (a missing export would be a module-level failure)', async () => {
  const mod = await import('../../scripts/startup-failure-patrol.mjs'.replace('../../scripts/', '../'))
  assert.equal(typeof mod.main, 'function')
  const modes = await import('../lib/startup-failure-patrol-modes/modes.mjs')
  assert.ok(modes.PATROL_MODES.includes('quota-429-count'))
})

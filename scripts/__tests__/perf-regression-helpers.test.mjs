/**
 * Unit tests for scripts/lib/perf-regression-helpers.mjs
 *
 * Covers the two pure helpers extracted from
 * scripts/perf-regression-issue.mjs so that the notifier's
 * externally-visible contract — the Markdown body layout and the
 * merge-window truncation math — is regression-tested. Before this
 * file, scripts/perf-regression-issue.mjs had zero tests.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/perf-regression-helpers.test.mjs
 * The root scripts/ tree is outside web/vite.config.ts's vitest include,
 * so vitest cannot collect it (see pre-merge-gate.yml "Repo scripts unit
 * tests"); node --test needs no web/ install, matching how auto-qa.yml
 * runs the other repo-script suites.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildBody,
  buildMergeLog,
  MAX_MERGE_LOG_LINES,
} from '../lib/perf-regression-helpers.mjs'

// A stub gitLog runner: returns whatever the caller has scripted for
// the (single) range it expects. Also records invocations for assertion.
function scriptedGit(response) {
  const calls = []
  const fn = (range) => {
    calls.push(range)
    return response
  }
  fn.calls = calls
  return fn
}

// ── buildMergeLog ───────────────────────────────────────────────────────────

test('buildMergeLog returns null when lastSuccessfulSha is missing', () => {
  const git = scriptedGit({ stdout: 'unused', code: 0 })
  assert.equal(buildMergeLog(null, 'deadbeef', git), null)
  assert.deepEqual(git.calls, [])
})

test('buildMergeLog returns null when headSha is missing', () => {
  const git = scriptedGit({ stdout: 'unused', code: 0 })
  assert.equal(buildMergeLog('cafebabe', undefined, git), null)
  assert.deepEqual(git.calls, [])
})

test('buildMergeLog returns null when gitLog exits non-zero', () => {
  const git = scriptedGit({ stdout: '', code: 128 })
  assert.equal(buildMergeLog('a', 'b', git), null)
  assert.deepEqual(git.calls, ['a..b'])
})

test('buildMergeLog returns null on empty stdout even when exit code is 0', () => {
  const git = scriptedGit({ stdout: '', code: 0 })
  assert.equal(buildMergeLog('a', 'b', git), null)
})

test('buildMergeLog returns null when the stdout is only blank lines (no useful window)', () => {
  // "\n\n" splits to ['', '', ''], all falsy after filter → 0 lines → null.
  const git = scriptedGit({ stdout: '\n\n', code: 0 })
  assert.equal(buildMergeLog('a', 'b', git), null)
})

test('buildMergeLog joins non-empty lines verbatim when within MAX_MERGE_LOG_LINES', () => {
  const stdout = ['- abc1 first', '- def2 second', '- ghi3 third'].join('\n')
  const git = scriptedGit({ stdout, code: 0 })
  assert.equal(buildMergeLog('a', 'b', git), stdout)
})

test('buildMergeLog truncates when the merge count exceeds MAX_MERGE_LOG_LINES', () => {
  const overshoot = 7 // arbitrary; assertion computes the "N more" tail.
  const total = MAX_MERGE_LOG_LINES + overshoot
  const stdoutLines = Array.from({ length: total }, (_, i) => `- sha${i} msg${i}`)
  const git = scriptedGit({ stdout: stdoutLines.join('\n'), code: 0 })
  const out = buildMergeLog('a', 'b', git)
  // Kept lines: exactly MAX_MERGE_LOG_LINES of them.
  const kept = out.split('\n').filter(l => l.startsWith('- sha'))
  assert.equal(kept.length, MAX_MERGE_LOG_LINES)
  // Truncation tail must name the exact overshoot count.
  assert.ok(out.includes(`- ... (${overshoot} more commits truncated)`))
})

test('buildMergeLog does NOT append the truncation tail at exactly MAX_MERGE_LOG_LINES (boundary)', () => {
  const stdoutLines = Array.from(
    { length: MAX_MERGE_LOG_LINES },
    (_, i) => `- sha${i} msg${i}`
  )
  const git = scriptedGit({ stdout: stdoutLines.join('\n'), code: 0 })
  const out = buildMergeLog('a', 'b', git)
  assert.equal(out, stdoutLines.join('\n'))
  assert.ok(!out.includes('more commits truncated'))
})

// ── buildBody ───────────────────────────────────────────────────────────────

const RESULT_BASE = {
  signal: 'lcp-p95',
  displayName: 'LCP p95',
  value: 4200,
  budget: 3000,
  unit: 'ms',
  context: {
    runUrl: 'https://github.com/kubestellar/console/actions/runs/1',
    headSha: 'deadbeefcafebabe1234567890abcdef00000000',
    navigatedTo: '/wds',
    lastSuccessfulSha: '1234567890abcdef1234567890abcdef11111111',
  },
}

test('buildBody emits header, signal, delta computation, and standard anchors', () => {
  const git = scriptedGit({ stdout: '', code: 0 }) // no merges → no window section
  const body = buildBody({ ...RESULT_BASE, context: {} }, git)
  assert.ok(body.includes('## LCP p95 regressed'))
  assert.ok(body.includes('**Signal:** `lcp-p95`'))
  assert.ok(body.includes('**Measured:** 4200 ms'))
  assert.ok(body.includes('**Budget:** 3000 ms'))
  // Delta = value - budget, matching the on-call ergonomics of the script.
  assert.ok(body.includes('**Delta:** 1200 ms over budget'))
  assert.ok(body.includes(
    '_Auto-filed by `scripts/perf-regression-issue.mjs`. Dedupes on title prefix._'
  ))
})

test('buildBody prefers runUrl over runId when both are present', () => {
  const git = scriptedGit({ stdout: '', code: 0 })
  const body = buildBody(
    { ...RESULT_BASE, context: { runUrl: 'https://ex.example/1', runId: 'X' } },
    git
  )
  assert.ok(body.includes('**Run:** https://ex.example/1'))
  assert.ok(!body.includes('**Run ID:**'))
})

test('buildBody falls back to runId when runUrl is absent', () => {
  const git = scriptedGit({ stdout: '', code: 0 })
  const body = buildBody(
    { ...RESULT_BASE, context: { runId: 'run-9' } },
    git
  )
  assert.ok(body.includes('**Run ID:** run-9'))
  assert.ok(!body.includes('**Run:**'))
})

test('buildBody omits headSha / navigatedTo lines when their context fields are missing', () => {
  const git = scriptedGit({ stdout: '', code: 0 })
  const body = buildBody(
    { ...RESULT_BASE, context: {} },
    git
  )
  assert.ok(!body.includes('**Head SHA:**'))
  assert.ok(!body.includes('**Navigated to:**'))
})

test('buildBody appends the "Merges since last successful run" section only when the git window is non-empty', () => {
  const git = scriptedGit({
    stdout: ['- abcdef1 M1', '- fedcba2 M2'].join('\n'),
    code: 0,
  })
  const body = buildBody(RESULT_BASE, git)
  // Header slices both SHAs to 7 chars.
  assert.ok(body.includes(
    '### Merges since last successful run (`1234567..deadbee`)'
  ))
  assert.ok(body.includes('- abcdef1 M1'))
  assert.ok(body.includes('- fedcba2 M2'))
})

test('buildBody omits the window section when gitLog reports no merges', () => {
  const git = scriptedGit({ stdout: '', code: 0 })
  const body = buildBody(RESULT_BASE, git)
  assert.ok(!body.includes('Merges since last successful run'))
})

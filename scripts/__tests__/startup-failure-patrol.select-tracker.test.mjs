/**
 * Unit tests for the startup-failure-patrol select-tracker mode — part
 * 3 of the console-side startup-failure patrol suite.
 *
 * Split from the single-file suite by console#25704 (a mechanical
 * split: no behaviour change). The shared scaffold (CLI path, pinned
 * clock, runCli, the range-keyed fake gh) lives in
 * startup-failure-patrol.helpers.mjs.
 *
 * This part carries the original section 10 (issue #25598, the
 * accepted console-marketplace#1245 class, console instance): the
 * extracted dedup selection. The five alerting workflow sites each
 * pasted the same search-then-reduce block inline (the patrol's own
 * workflow header named the copy: "the same shape
 * workflow-failure-issue.yml's check step uses"), and nothing bound
 * the copies together (.jscpd.json covers pkg/cmd Go only). These
 * cases pin the mode's contract the way the inline sites' behavior
 * was pinned by their own workflows' use, plus the stdout/stderr
 * split and the dead-query exit the inline copies could not
 * guarantee uniformly.
 *
 * The section's symbols are imported dynamically (not added to a
 * static import) so the red-first property is observable per-case
 * against a pristine lib: a static import of a missing export is a
 * module-level SyntaxError that fails the whole suite before ANY test
 * runs, which would hide which contract arms fail and take the
 * pre-existing green cases down with them. Each case imports through
 * this helper and fails individually when the pristine lib lacks the
 * export.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/startup-failure-patrol.select-tracker.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, readFileSync, chmodSync, realpathSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CLI } from './startup-failure-patrol.helpers.mjs'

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


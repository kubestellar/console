import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.join(__dirname, '..', '..')
const WEB_ROOT = path.join(REPO_ROOT, 'web')

// knip v6 moved unused-file findings out of the top-level `files` array and
// into per-file `issues[].files[]` as { name } objects (#25581). The gate's
// flattener must read both shapes, or a knip major bump silently empties the
// gate (every baseline row reads STALE and the gate fails with nothing new).
// This suite feeds both reporter shapes through the real gate script by
// wrapping node_modules/.bin/knip with a stub that replays a recorded report,
// so the assertion covers the gate's own flattening, not a copy of it.

const V5_REPORT = {
  files: ['src/lib/orphan-v5.ts'],
  issues: [],
}
const V6_REPORT = {
  issues: [
    {
      file: 'src/lib/orphan-v5.ts',
      files: [{ name: 'src/lib/orphan-v5.ts' }],
      dependencies: [],
      devDependencies: [],
      optionalPeerDependencies: [],
    },
    {
      file: 'src/lib/dep-holder.ts',
      files: [],
      dependencies: [{ name: 'left-pad' }],
      devDependencies: [],
      optionalPeerDependencies: [],
    },
  ],
}

function runGateWithReport(report) {
  const sandbox = fs.mkdtempSync(path.join('/tmp', 'knip-gate-v6-'))
  const web = path.join(sandbox, 'web')
  fs.cpSync(WEB_ROOT, web, { recursive: true })
  fs.rmSync(path.join(web, 'node_modules'), { recursive: true, force: true })
  fs.mkdirSync(path.join(web, 'node_modules', '.bin'), { recursive: true })
  const reportFile = path.join(sandbox, 'report.json')
  fs.writeFileSync(reportFile, JSON.stringify(report))
  // Stub the knip binary the gate execs, replaying the recorded report.
  // The gate runs `node node_modules/.bin/knip ...` (execFileSync with node),
  // so the stub must be a node script, not a shell script.
  fs.writeFileSync(
    path.join(web, 'node_modules', '.bin', 'knip'),
    `#!/usr/bin/env node\nprocess.stdout.write(require('fs').readFileSync(${JSON.stringify(reportFile)}, 'utf8'))\n`,
    { mode: 0o755 },
  )
  try {
    const stdout = execFileSync('node', ['scripts/knip-gate.mjs'], {
      cwd: web,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { code: 0, stdout }
  } catch (err) {
    return { code: err.status ?? 1, stdout: `${err.stdout ?? ''}\n${err.stderr ?? ''}` }
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true })
  }
}

test('gate collects the file finding from a knip v5 top-level files array', () => {
  const { code, stdout } = runGateWithReport(V5_REPORT)
  assert.equal(code, 1, `expected gate failure naming the file, got exit ${code}: ${stdout}`)
  assert.match(stdout, /NEW dead-code findings/)
  assert.match(stdout, /file:src\/lib\/orphan-v5\.ts/)
})

test('gate collects the same file finding from a knip v6 issues[].files[] array', () => {
  const { code, stdout } = runGateWithReport(V6_REPORT)
  assert.equal(code, 1, `expected gate failure naming the file, got exit ${code}: ${stdout}`)
  assert.match(stdout, /NEW dead-code findings/)
  assert.match(stdout, /file:src\/lib\/orphan-v5\.ts/)
})

test('gate collects dependency findings from a knip v6 per-file issue', () => {
  const { code, stdout } = runGateWithReport(V6_REPORT)
  assert.equal(code, 1)
  assert.match(stdout, /dependency:left-pad/)
})

test('a knip v6 report with no findings reads as empty, not as all-stale rows', () => {
  const { code, stdout } = runGateWithReport({ issues: [] })
  // The real baseline has 37 rows, so an empty findings set must fail as
  // STALE-with-a-reason (the rows), never as a silent pass; the point under
  // test is that an empty v6 report is not misread as 37 findings.
  assert.equal(code, 1)
  assert.match(stdout, /STALE baseline entries/)
  assert.doesNotMatch(stdout, /all match the named baseline/)
})

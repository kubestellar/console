#!/usr/bin/env node
/**
 * knip-gate.mjs — dead-code ratchet for the web/ tree (issue #25539).
 *
 * Runs knip with the repository's adjudicated config (knip.json) and fails
 * when the CURRENT findings do not exactly match the named baseline in
 * scripts/knip-baseline.json. The baseline is a list of
 *   { finding: "<file or dependency name>", reason: "<why it is tolerated>" }
 * entries — never a count — so one fix and one new instance can never cancel
 * out silently, and every tolerated finding names its disposition.
 *
 * Why advisory-first: every prior instance of the dead-code class (see the
 * issue) survived because a superseded file stays type-checked, lint-clean,
 * and green under its own passing tests — invisible to every existing gate.
 * knip.json scopes the advisory phase to UNUSED FILES + UNUSED DEPENDENCIES
 * (export-level findings stay scan-time), with test trees, .pw.ts specs,
 * e2e/, and harness/ out of scope.
 *
 * Exit codes:
 *   0  current findings match the baseline exactly (or are a subset)
 *   1  NEW findings not in the baseline, or stale baseline entries
 *   2  tool/config failure (knip missing, bad JSON, knip crash)
 *
 * Usage:
 *   node scripts/knip-gate.mjs            # gate mode (CI + pre-merge)
 *   node scripts/knip-gate.mjs --update   # rewrite the baseline
 *   node scripts/knip-gate.mjs --report   # print findings, never fail
 *
 * Ratchet direction: removing a finding without removing its baseline entry
 * fails (stale entry); adding a finding without a baseline entry fails (new
 * instance). The ratchet only tightens.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.join(__dirname, '..')
const BASELINE_FILE = path.join(__dirname, 'knip-baseline.json')
const CONFIG_FILE = path.join(WEB_ROOT, 'knip.json')

const mode = process.argv.includes('--update')
  ? 'update'
  : process.argv.includes('--report')
    ? 'report'
    : 'gate'

// ── Config sanity: the gate is meaningless if knip.json drifts ──────────────
// Read the config directly rather than probing it with existsSync first: a
// check followed by a path-based access is a check-then-use race (CodeQL
// js/file-system-race). The read's own ENOENT is the existence test and maps
// to the same loud exit-2 message; the baseline is read (and its ENOENT
// handled) where it is needed, below.
function readConfigOrExit(file, notFoundMessage) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (err) {
    if (err.code === 'ENOENT') {
      console.error(notFoundMessage)
      process.exit(2)
    }
    throw err
  }
}

// Every ignoreDependencies entry must name a dependency that package.json
// still declares: a stale entry silently widens the gate's blind spot (an
// entry for a removed dep invites the next reader to assume it is load-bearing).
const knipConfig = readConfigOrExit(
  CONFIG_FILE,
  '✗ knip.json not found — the gate requires the adjudicated knip config',
)
const pkg = JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'package.json'), 'utf8'))
const declared = new Set([
  ...Object.keys(pkg.dependencies ?? {}),
  ...Object.keys(pkg.devDependencies ?? {}),
  ...Object.keys(pkg.optionalDependencies ?? {}),
  ...Object.keys(pkg.peerDependencies ?? {}),
])
const staleIgnores = (knipConfig.ignoreDependencies ?? []).filter(d => !declared.has(d))
if (staleIgnores.length > 0 && mode === 'gate') {
  console.error(`✗ knip.json ignoreDependencies names dependencies package.json no longer declares:`)
  for (const d of staleIgnores) console.error(`  - ${d}`)
  console.error('  Remove the stale entries: an ignore list that grows phantom rows widens the gate\'s blind spot.')
  process.exit(1)
}

// ── Run knip with the JSON reporter ─────────────────────────────────────────
let raw
try {
  raw = execFileSync(
    process.platform === 'win32' ? 'node' : 'node',
    [
      process.platform === 'win32' ? 'node_modules/knip/dist/knip.js' : 'node_modules/.bin/knip',
      ...(process.platform === 'win32' ? [] : []),
      '--config', CONFIG_FILE,
      '--reporter', 'json',
      '--no-progress',
    ],
    { cwd: WEB_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] },
  )
} catch (err) {
  console.error('✗ knip failed to run:', err.message)
  if (err.stdout) console.error(err.stdout.slice(0, 2000))
  process.exit(2)
}

// The JSON reporter prints exactly one JSON object on stdout (knip's own
// JSON.stringify of the report). Configuration hints go to stderr, so a plain
// JSON.parse is correct; anything unparsable is a tool failure, exit 2.
let report
try {
  report = JSON.parse(raw)
} catch {
  console.error('✗ could not parse knip JSON output (first 300 chars):')
  console.error(raw.slice(0, 300))
  process.exit(2)
}

// ── Flatten findings: unused files + unused dependencies only ───────────────
// The advisory scope (knip.json rules) keeps every other rule off, but the
// flattener stays explicit so a future rule flip cannot silently add a
// finding kind the baseline does not carry.
//
// The reporter schema moved unused files between knip majors (#25581):
// v5 emits them as a top-level `files` array of paths, v6 dropped that key
// and nests them in per-file `issues[].files[]` as `{ name }` objects. Both
// shapes are read so a knip bump cannot silently empty the gate (under v6
// alone, every baseline row would read as STALE and the gate would fail).
const findings = new Set()
for (const f of report.files ?? []) findings.add(`file:${f}`)
for (const issue of report.issues ?? []) {
  for (const f of issue.files ?? []) findings.add(`file:${f.name}`)
  for (const d of issue.dependencies ?? []) findings.add(`dependency:${d.name}`)
  for (const d of issue.devDependencies ?? []) findings.add(`dependency:${d.name}`)
  for (const d of issue.optionalPeerDependencies ?? []) findings.add(`dependency:${d.name}`)
}

// ── Load the named baseline ─────────────────────────────────────────────────
let baselineRaw
try {
  baselineRaw = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'))
} catch (err) {
  if (err.code === 'ENOENT') {
    console.error('✗ scripts/knip-baseline.json not found — generate it with: node scripts/knip-gate.mjs --update')
  } else {
    console.error('✗ could not parse scripts/knip-baseline.json:', err.message)
  }
  process.exit(2)
}
const baseline = Array.isArray(baselineRaw) ? baselineRaw : baselineRaw.findings ?? []

const baselineKeys = new Set(baseline.map(e => e.finding))
const current = [...findings].sort()

// ── Update mode ─────────────────────────────────────────────────────────────
if (mode === 'update') {
  // Preserve reasons already recorded for findings that still exist.
  const reasonFor = new Map(baseline.map(e => [e.finding, e.reason]))
  const updated = current.map(finding => ({
    finding,
    reason: reasonFor.get(finding) ?? 'TODO: record why this finding is tolerated (or remove the dead code)',
  }))
  // Write through a single opened descriptor rather than re-resolving the
  // path by name. The baseline file was existence-checked and read earlier in
  // this process, so a path-based write is a check-then-use pattern (CodeQL
  // js/file-system-race: "the file may have changed since it was checked").
  // Opening once and writing the descriptor acts on the same file the gate
  // validated, with no second path lookup to race.
  const baselineFd = fs.openSync(BASELINE_FILE, 'w')
  try {
    fs.writeFileSync(
      baselineFd,
      JSON.stringify({ count: updated.length, findings: updated }, null, 2) + '\n',
    )
  } finally {
    fs.closeSync(baselineFd)
  }
  console.log(`Baseline updated: ${updated.length} findings recorded (${current.length} current)`)
  process.exit(0)
}

// ── Report mode ─────────────────────────────────────────────────────────────
if (mode === 'report') {
  console.log(`knip findings: ${current.length}`)
  for (const f of current) console.log(`  ${f}`)
  process.exit(0)
}

// ── Gate mode ───────────────────────────────────────────────────────────────
const newFindings = current.filter(f => !baselineKeys.has(f))
const staleEntries = [...baselineKeys].filter(k => !findings.has(k)).sort()

let failed = false

if (newFindings.length > 0) {
  failed = true
  console.error(`\n✗ NEW dead-code findings not in the baseline (${newFindings.length}):`)
  for (const f of newFindings) console.error(`  + ${f}`)
  console.error('\n  A new unused file or dependency landed. Either:')
  console.error('   1. remove the dead code, or')
  console.error('   2. add a { finding, reason } entry to web/scripts/knip-baseline.json')
  console.error('      naming WHY it is tolerated, then re-run.')
}

if (staleEntries.length > 0) {
  failed = true
  console.error(`\n✗ STALE baseline entries — the finding is gone, remove its row (${staleEntries.length}):`)
  for (const k of staleEntries) console.error(`  - ${k}`)
  console.error('\n  The ratchet only tightens: a resolved finding must drop its baseline entry')
  console.error('  in the same change, or a future instance could hide behind the stale row.')
}

if (!failed) {
  console.log(`✓ knip dead-code gate: ${current.length} findings, all match the named baseline`)
}

process.exit(failed ? 1 : 0)

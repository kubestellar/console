#!/usr/bin/env node
/**
 * theme-swatch-ratchet.mjs — theme-aware inline-color ratchet for the
 * web/ tree (issue #26533, owner-approved option A).
 *
 * Runs the repository's own tag-aware scanner
 * (scripts/theme-swatch-scan.mjs, the same detector Auto-QA's Wednesday
 * ui-design focus runs post-merge) over web/src and fails when the
 * CURRENT findings are not covered by the named baseline in
 * web/scripts/theme-swatch-baseline.json. The baseline is a list of
 *   { finding: "file:line:kind", reason: "<why it is tolerated>" }
 * entries — never a count — so one fix and one new instance can never
 * cancel out silently, and every tolerated finding names its
 * disposition.
 *
 * Why this gate: inline `style` colour properties that will not adapt
 * to dark mode (`style={{ backgroundColor: COLORS.prefill }}`, SVG
 * <text> fills, chart legend swatches) shipped in 30-instance batches
 * since mid-2026 (the #26533 cadence table), each caught by the
 * Wednesday post-merge scan — after the instance had already landed.
 * The repo's lint rules gate sibling classes (raw <input>/<textarea>
 * via no-restricted-syntax) but none covers an inline colour style on
 * a non-theme-aware tag; the scanner the repo already owns and tests
 * (30 unit tests in scripts/__tests__/theme-swatch-scan.test.mjs) is
 * the precise detector. This ratchet moves it to review time: a PR
 * that introduces a new non-theme-aware inline colour fails CI in the
 * same change.
 *
 * Exit codes:
 *   0  current findings match the baseline exactly (or are a subset)
 *   1  NEW findings not in the baseline, or stale baseline entries
 *   2  tool/config failure (scanner missing, bad JSON, scan crash)
 *
 * Usage:
 *   node web/scripts/theme-swatch-ratchet.mjs            # gate mode (CI)
 *   node web/scripts/theme-swatch-ratchet.mjs --update   # rewrite the baseline
 *   node web/scripts/theme-swatch-ratchet.mjs --report   # print findings, never fail
 *
 * Ratchet direction: removing a finding without removing its baseline
 * entry fails (stale entry); adding a finding without a baseline entry
 * fails (new instance). The ratchet only tightens.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { scanDirectory } from '../../scripts/theme-swatch-scan.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.join(__dirname, '..')
const BASELINE_FILE = path.join(__dirname, 'theme-swatch-baseline.json')
const SRC_DIR = path.join(WEB_ROOT, 'src')

const mode = process.argv.includes('--update')
  ? 'update'
  : process.argv.includes('--report')
    ? 'report'
    : 'gate'

/** One finding's stable key: file:line:kind (line, not snippet, so a
 *  reformat that does not move the element keeps the entry valid). */
function findingKey(f) {
  return `${f.file}:${f.line}:${f.kind}`
}

// Read the baseline directly: the read's own ENOENT is the existence
// test and maps to the same loud exit-2 message (avoids the
// check-then-use race shape CodeQL flags).
function readBaseline() {
  try {
    const parsed = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'))
    if (!Array.isArray(parsed.findings)) {
      console.error(`theme-swatch-ratchet: ${BASELINE_FILE} has no findings array`)
      process.exit(2)
    }
    return parsed
  } catch (err) {
    if (err.code === 'ENOENT') {
      console.error(
        `theme-swatch-ratchet: baseline not found at ${BASELINE_FILE}; ` +
          'generate it with `node web/scripts/theme-swatch-ratchet.mjs --update`',
      )
      process.exit(2)
    }
    console.error(`theme-swatch-ratchet: cannot parse ${BASELINE_FILE}: ${err.message}`)
    process.exit(2)
  }
}

let findings
try {
  findings = scanDirectory(SRC_DIR, WEB_ROOT)
} catch (err) {
  console.error(`theme-swatch-ratchet: scanner failed: ${err.message}`)
  process.exit(2)
}

// --report prints the current findings and never fails (the docstring
// contract the aria suite pins): a report read over a partial tree
// must not read as a gate verdict.
if (mode === 'report') {
  if (findings.length === 0) {
    console.log('theme-swatch-ratchet: 0 finding(s)')
  } else {
    console.log(
      findings.map(f => `  ${findingKey(f)}`).join('\n'),
    )
  }
  process.exit(0)
}

const current = findings.map(findingKey).sort()
const baseline = readBaseline()
const tolerated = baseline.findings.map(e => e.finding).sort()

if (mode === 'update') {
  const next = findings
    .map(f => ({
      finding: findingKey(f),
      reason: 'grandfathered by the #26533 ratchet; remove this row when fixed',
      snippet: f.snippet.slice(0, 120),
    }))
    .sort((a, b) => a.finding.localeCompare(b.finding))
  fs.writeFileSync(
    BASELINE_FILE,
    `${JSON.stringify({ count: next.length, findings: next }, null, 2)}\n`,
  )
  console.log(`theme-swatch-ratchet: baseline rewritten with ${next.length} finding(s)`)
  process.exit(0)
}

const newFindings = current.filter(k => !tolerated.includes(k))
const staleEntries = tolerated.filter(k => !current.includes(k))

if (newFindings.length > 0) {
  console.error(
    'theme-swatch-ratchet: NEW inline-color findings not in the baseline:\n' +
      newFindings.map(k => `  ${k}`).join('\n') +
      '\nUse a theme-aware form (className with bg-current / bg-(--...) or a ' +
      'var(--...) style value), or — only for a deliberate data color — add ' +
      'an ai-quality-ignore comment on the element\'s line, or add it to ' +
      'web/scripts/theme-swatch-baseline.json with a reason.',
  )
}
if (staleEntries.length > 0) {
  console.error(
    'theme-swatch-ratchet: STALE baseline entries (fixed or moved findings; ' +
      'remove them so the ratchet keeps tightening):\n' +
      staleEntries.map(k => `  ${k}`).join('\n'),
  )
}
if (newFindings.length === 0 && staleEntries.length === 0) {
  console.log(
    `theme-swatch-ratchet: ${current.length} finding(s), all in the baseline (ratchet holds)`,
  )
  process.exit(0)
}
process.exit(1)

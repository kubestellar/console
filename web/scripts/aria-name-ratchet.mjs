#!/usr/bin/env node
/**
 * aria-name-ratchet.mjs — accessible-name ratchet for the web/ tree
 * (issue #25695, owner-approved option A).
 *
 * Runs the repository's own tag-aware scanner
 * (scripts/aria-a11y-scan.mjs, the same detector the Auto-QA Wednesday
 * a11y focus runs post-merge) over web/src and fails when the CURRENT
 * findings are not covered by the named baseline in
 * scripts/aria-name-baseline.json. The baseline is a list of
 *   { finding: "file:line:kind", reason: "<why it is tolerated>" }
 * entries — never a count — so one fix and one new instance can never
 * cancel out silently, and every tolerated finding names its
 * disposition.
 *
 * Why this gate: icon-only <button> elements with no accessible name
 * (no text, no expression, no aria-label/aria-labelledby/title) and
 * <img> elements without alt shipped in 30+ instances per batch since
 * August (see the issue's cadence table), each caught by the Wednesday
 * post-merge scan — after the instance had already landed. eslint's
 * jsx-a11y plugin gates sibling classes at warn but has no single
 * "button must have a name" rule; the scanner the repo already owns
 * and tests is the precise detector. This ratchet moves it to review
 * time: a PR that introduces a new un-named control fails CI in the
 * same change.
 *
 * Exit codes:
 *   0  current findings match the baseline exactly (or are a subset)
 *   1  NEW findings not in the baseline, or stale baseline entries
 *   2  tool/config failure (scanner missing, bad JSON, scan crash)
 *
 * Usage:
 *   node scripts/aria-name-ratchet.mjs            # gate mode (CI)
 *   node scripts/aria-name-ratchet.mjs --update   # rewrite the baseline
 *   node scripts/aria-name-ratchet.mjs --report   # print findings, never fail
 *
 * Ratchet direction: removing a finding without removing its baseline
 * entry fails (stale entry); adding a finding without a baseline entry
 * fails (new instance). The ratchet only tightens.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { scanDirectory } from '../../scripts/aria-a11y-scan.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.join(__dirname, '..')
const BASELINE_FILE = path.join(__dirname, 'aria-name-baseline.json')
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
      console.error(`aria-name-ratchet: ${BASELINE_FILE} has no findings array`)
      process.exit(2)
    }
    return parsed
  } catch (err) {
    if (err.code === 'ENOENT') {
      console.error(
        `aria-name-ratchet: baseline not found at ${BASELINE_FILE}; ` +
          'generate it with `node scripts/aria-name-ratchet.mjs --update`',
      )
      process.exit(2)
    }
    console.error(`aria-name-ratchet: cannot parse ${BASELINE_FILE}: ${err.message}`)
    process.exit(2)
  }
}

let findings
try {
  findings = scanDirectory(SRC_DIR, WEB_ROOT)
} catch (err) {
  console.error(`aria-name-ratchet: scanner failed: ${err.message}`)
  process.exit(2)
}

const current = findings.map(findingKey).sort()
const baseline = mode === 'update' ? { findings: [] } : readBaseline()
const tolerated = baseline.findings.map(e => e.finding).sort()

if (mode === 'update') {
  const next = findings
    .map(f => ({
      finding: findingKey(f),
      reason: 'grandfathered by the #25695 ratchet; remove this row when fixed',
      snippet: f.snippet.slice(0, 120),
    }))
    .sort((a, b) => a.finding.localeCompare(b.finding))
  fs.writeFileSync(
    BASELINE_FILE,
    `${JSON.stringify({ count: next.length, findings: next }, null, 2)}\n`,
  )
  console.log(`aria-name-ratchet: baseline rewritten with ${next.length} finding(s)`)
  process.exit(0)
}

const newFindings = current.filter(k => !tolerated.includes(k))
const staleEntries = tolerated.filter(k => !current.includes(k))

if (newFindings.length > 0) {
  console.error(
    'aria-name-ratchet: NEW accessible-name findings not in the baseline:\n' +
      newFindings.map(k => `  ${k}`).join('\n') +
      '\nName the control (aria-label / aria-labelledby / title / visible ' +
      'text, or alt for images), or — only for a deliberate finding — add ' +
      'it to web/scripts/aria-name-baseline.json with a reason.',
  )
}
if (staleEntries.length > 0) {
  console.error(
    'aria-name-ratchet: STALE baseline entries (fixed or moved findings; ' +
      'remove them so the ratchet keeps tightening):\n' +
      staleEntries.map(k => `  ${k}`).join('\n'),
  )
}
if (newFindings.length === 0 && staleEntries.length === 0) {
  console.log(
    `aria-name-ratchet: ${current.length} finding(s), all in the baseline (ratchet holds)`,
  )
  process.exit(0)
}
process.exit(1)

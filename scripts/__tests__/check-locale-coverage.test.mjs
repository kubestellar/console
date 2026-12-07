/**
 * Unit tests for scripts/check-locale-coverage.mjs
 *
 * Issue #25400: all eight non-English locales carry identical key sets
 * at 56% of English (4109 of 9375 keys missing, including core UI
 * strings), the renderer falls back silently, and no existing check
 * measures the gap. These tests pin the coverage check's contract
 * against synthetic locale trees (sandbox copies; no repo file is
 * written):
 *
 *   1. Per-locale counts: present/missing/percent against the
 *      reference, with extra keys (present in a locale but not the
 *      reference) counted separately.
 *   2. Identical locales group into one row; a differing locale gets
 *      its own row.
 *   3. --check passes at the floor (green landing) and fails below it.
 *   4. --verbose lists missing keys, capped.
 *   5. --markdown emits the table shape.
 *   6. A malformed locale JSON fails the run naming the file.
 *   7. Usage errors (unknown argument) exit 2.
 *   8. The real repo runs and reports the eight-locale group.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/check-locale-coverage.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(SCRIPT_DIR, '..', '..')
const SCRIPT_PATH = join(REPO_ROOT, 'scripts', 'check-locale-coverage.mjs')

function sandbox() {
  return mkdtempSync(join(tmpdir(), 'locale-coverage-'))
}

function makeTree(dir) {
  mkdirSync(join(dir, 'web/src/locales/en'), { recursive: true })
  writeFileSync(
    join(dir, 'web/src/locales/en/common.json'),
    JSON.stringify({ actions: { logout: 'Log out', save: 'Save' }, nav: { home: 'Home' } })
  )
}

function run(dir, args = []) {
  // The script resolves the repo root from its own location, so the
  // sandbox gets a copy of the script under <sandbox>/scripts/.
  mkdirSync(join(dir, 'scripts'), { recursive: true })
  writeFileSync(join(dir, 'scripts/check-locale-coverage.mjs'), readFileSync(SCRIPT_PATH, 'utf8'))
  const res = spawnSync('node', [join(dir, 'scripts/check-locale-coverage.mjs'), ...args], {
    encoding: 'utf8',
    cwd: dir,
  })
  return { code: res.status, out: (res.stdout || '') + (res.stderr || '') }
}

// ── 1. Per-locale counts ─────────────────────────────────────────────────────

test('per-locale counts: present, missing, extra against the reference', () => {
  const dir = sandbox()
  try {
    makeTree(dir)
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    writeFileSync(
      join(dir, 'web/src/locales/de/common.json'),
      JSON.stringify({ actions: { logout: 'Abmelden' }, stale: { gone: 'x' } })
    )
    const r = run(dir)
    assert.equal(r.code, 0)
    assert.match(r.out, /reference en carries 3 keys/)
    assert.match(r.out, /de: 1\/3 present \(33\.3%\), 2 missing, 1 extra/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ── 2. Identical locales group ──────────────────────────────────────────────

test('identical locales group into one row; a differing locale is separate', () => {
  const dir = sandbox()
  try {
    makeTree(dir)
    for (const loc of ['de', 'es']) {
      mkdirSync(join(dir, `web/src/locales/${loc}`), { recursive: true })
      writeFileSync(
        join(dir, `web/src/locales/${loc}/common.json`),
        JSON.stringify({ actions: { logout: 'x', save: 'y' }, nav: { home: 'z' } })
      )
    }
    mkdirSync(join(dir, 'web/src/locales/fr'), { recursive: true })
    writeFileSync(
      join(dir, 'web/src/locales/fr/common.json'),
      JSON.stringify({ actions: { logout: 'x' }, nav: { home: 'z' } })
    )
    const r = run(dir)
    assert.match(r.out, /de, es: 3\/3 present/)
    assert.match(r.out, /\n  fr: 2\/3 present/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ── 3. --check floor behavior ────────────────────────────────────────────────

test('--check fails when a locale is below the floor', () => {
  const dir = sandbox()
  try {
    // The floor is LOCALE_COVERAGE_FLOOR (4109 at landing). "Below the
    // floor" means missing MORE keys than the floor allows. Build a
    // reference with floor+3 keys and a locale carrying only 2, so
    // missing = floor+1 > floor and --check fails.
    const FLOOR = 4109
    const reference = {}
    for (let i = 0; i < FLOOR + 3; i++) reference[`k${i}`] = `v${i}`
    mkdirSync(join(dir, 'web/src/locales/en'), { recursive: true })
    writeFileSync(join(dir, 'web/src/locales/en/common.json'), JSON.stringify(reference))
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    writeFileSync(
      join(dir, 'web/src/locales/de/common.json'),
      JSON.stringify({ k0: 'a', k1: 'b' })
    )
    const r = run(dir, ['--check'])
    assert.equal(r.code, 1, `expected exit 1, got ${r.code}; output: ${r.out}`)
    assert.match(r.out, /below the coverage floor/)
    assert.match(r.out, /de: 4110 missing/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('--check passes when every locale is at or above the floor', () => {
  const dir = sandbox()
  try {
    makeTree(dir)
    // A fully-complete locale: 0 missing, above the floor trivially.
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    writeFileSync(
      join(dir, 'web/src/locales/de/common.json'),
      JSON.stringify({ actions: { logout: 'Abmelden', save: 'Speichern' }, nav: { home: 'Start' } })
    )
    const r = run(dir, ['--check'])
    assert.equal(r.code, 0)
    assert.match(r.out, /OK - every locale group is at or above the floor/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ── 4. --verbose lists missing keys ─────────────────────────────────────────

test('--verbose lists missing keys capped at the cap', () => {
  const dir = sandbox()
  try {
    makeTree(dir)
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    writeFileSync(join(dir, 'web/src/locales/de/common.json'), JSON.stringify({ actions: { logout: 'Abmelden' } }))
    const r = run(dir, ['--verbose'])
    assert.match(r.out, /missing \(first 2 of 2\): common\.actions\.save, common\.nav\.home/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ── 5. --markdown table shape ────────────────────────────────────────────────

test('--markdown emits the table shape', () => {
  const dir = sandbox()
  try {
    makeTree(dir)
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    writeFileSync(join(dir, 'web/src/locales/de/common.json'), JSON.stringify({ actions: { logout: 'Abmelden' } }))
    const r = run(dir, ['--markdown'])
    assert.match(r.out, /\| Locale group \| Locales \| Keys present \| Missing \| Coverage \|/)
    assert.match(r.out, /\| en \(reference\) \| - \| 3 \| 0 \| 100% \|/)
    assert.match(r.out, /\| de \| 1 \| 1 \| 2 \| 33\.3% \|/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ── 6. Malformed locale JSON fails naming the file ───────────────────────────

test('a malformed locale file fails the run naming the file', () => {
  const dir = sandbox()
  try {
    makeTree(dir)
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    writeFileSync(join(dir, 'web/src/locales/de/common.json'), '{not json')
    const r = run(dir)
    assert.equal(r.code, 1)
    assert.match(r.out, /malformed locale file web\/src\/locales\/de\/common\.json/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ── 7. Usage errors exit 2 ───────────────────────────────────────────────────

test('an unknown argument exits 2', () => {
  const dir = sandbox()
  try {
    makeTree(dir)
    const r = run(dir, ['--bogus'])
    assert.equal(r.code, 2)
    assert.match(r.out, /unknown argument '--bogus'/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ── 8. The real repo runs and groups the eight locales ──────────────────────

test('the real repo reports the eight-locale identical group', () => {
  const res = spawnSync('node', [SCRIPT_PATH], { encoding: 'utf8', cwd: REPO_ROOT })
  assert.equal(res.status, 0)
  const out = res.stdout + res.stderr
  assert.match(out, /reference en carries \d+ keys/)
  // The eight non-English locales share one key set; the check groups
  // them rather than repeating a row eight times. The exact missing
  // count changes as translations land, so assert the grouping shape,
  // not the number.
  assert.match(out, /de, es, fr, hi, it, ja, pt, zh: \d+\/\d+ present \(\d+\.\d+%\), \d+ missing/)
})

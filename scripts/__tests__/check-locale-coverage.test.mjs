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
 *   3b. #25406: the floor is a PRESENT-count ratchet, not a missing-count
 *       one — English-side growth stays green, locale-side loss goes red,
 *       English-side shrink cannot loosen the floor.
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

// #25406 arms: run the sandbox script with its floor constant
// re-pointed to the synthetic tree's scale. run() re-installs the
// repo script on every call (the sandbox must always test the real
// one), so the floor override is applied AFTER the install and the
// process is spawned directly here.
function runWithFloor(dir, floor, args = []) {
  mkdirSync(join(dir, 'scripts'), { recursive: true })
  const patched = readFileSync(SCRIPT_PATH, 'utf8').replace(
    /const LOCALE_COVERAGE_FLOOR = \d+/,
    `const LOCALE_COVERAGE_FLOOR = ${floor}`
  )
  writeFileSync(join(dir, 'scripts/check-locale-coverage.mjs'), patched)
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
    // The floor is LOCALE_COVERAGE_FLOOR (present-count; #25406).
    // "Below the floor" means carrying FEWER keys than the floor
    // requires. Build a reference with floor+3 keys and a locale
    // carrying only 2, so present = 2 < floor and --check fails.
    const FLOOR = 5266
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
    // The floor value lives in the script; read it so this suite does not
    // drift when the floor is deliberately re-based (dead-key removals).
    const scriptSource = readFileSync(
      join(REPO_ROOT, 'scripts', 'check-locale-coverage.mjs'), 'utf8')
    const floor = scriptSource.match(/LOCALE_COVERAGE_FLOOR = (\d+)/)?.[1]
    assert.ok(floor, 'floor constant not found in the script')
    assert.match(r.out, new RegExp(`present < ${floor}`))
    assert.match(r.out, /de: 2 present/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('--check passes when every locale is at or above the floor', () => {
  const dir = sandbox()
  try {
    makeTree(dir)
    // A fully-complete locale: 0 missing, above the floor trivially
    // (floor re-pointed to the tree's 3-key scale).
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    writeFileSync(
      join(dir, 'web/src/locales/de/common.json'),
      JSON.stringify({ actions: { logout: 'Abmelden', save: 'Speichern' }, nav: { home: 'Start' } })
    )
    const r = runWithFloor(dir, 3, ['--check'])
    assert.equal(r.code, 0)
    assert.match(r.out, /OK - every locale group is at or above the floor/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ── 3b. #25406: the floor is a present-count ratchet ────────────────────────

// The four arms below pin the floor's DENOMINATOR. The landing
// implementation floored the absolute missing count, which is
// len(en keys) - len(locale keys): a number driven by the ENGLISH
// reference, not by the locale. All four arms construct small
// synthetic trees and then move only one side, so each isolates one
// direction of the coupling. Against the missing-count floor (the
// bug), arms 1 and 3 fail the assertion; against the present-count
// floor (the fix), all four pass.

test('#25406 arm 1: an English-only key addition stays green (no locale regressed)', () => {
  const dir = sandbox()
  try {
    // A tree sitting EXACTLY at the landing floor, the shape of the
    // real repo at 7e68f49: reference of floor+1 keys, locale
    // carrying 1, so missing == floor and the landing check is green
    // with zero headroom.
    const FLOOR = 4109
    const reference = {}
    for (let i = 0; i < FLOOR + 1; i++) reference[`k${i}`] = `v${i}`
    mkdirSync(join(dir, 'web/src/locales/en'), { recursive: true })
    writeFileSync(join(dir, 'web/src/locales/en/common.json'), JSON.stringify(reference))
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    writeFileSync(join(dir, 'web/src/locales/de/common.json'), JSON.stringify({ k0: 'a' }))
    // Re-point the floor to the tree's scale: present floor 1, the
    // baseline state (the ratchet's green landing).
    let r = runWithFloor(dir, 1, ['--check'])
    assert.equal(r.code, 0, `baseline at the floor should be green; output: ${r.out}`)

    // The documented English-first workflow (CONTRIBUTING.md
    // Translations: source strings land in en/, translators follow):
    // add one key ONLY to the reference. No locale lost anything, so
    // the gate must stay green — this is the fdbf893 (kagent.overview)
    // class, which under a missing-count floor pushes missing to
    // floor+1 and breaks main.
    reference.extra = 'added by an English-first PR'
    writeFileSync(join(dir, 'web/src/locales/en/common.json'), JSON.stringify(reference))
    r = runWithFloor(dir, 1, ['--check'])
    assert.equal(r.code, 0, `English-only key growth must stay green (the fdbf893 class); output: ${r.out}`)
    // The report still shows the honest gap...
    assert.match(r.out, /de: 1\/4111 present/)
    // ...and --verbose still reports the honest, grown gap (4110
    // missing — the new key is untranslated, visible as a count).
    r = runWithFloor(dir, 1, ['--check', '--verbose'])
    assert.match(r.out, /first 12 of 4110/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('#25406 arm 2: a locale losing a key goes red (the real regression class)', () => {
  const dir = sandbox()
  try {
    // BELOW the missing floor with slack: reference 4109 keys, de
    // carrying 2 (missing 4107). The landing (missing-count) floor
    // is green here AND stays green after the loss below — that is
    // its blind spot: a locale that drops a key it had while the
    // English reference is larger than the locale's total key set
    // regresses silently. The present-count floor the fix installs
    // (floored at the baseline's 2) goes red on exactly that loss.
    const FLOOR = 4109
    const reference = {}
    for (let i = 0; i < FLOOR; i++) reference[`k${i}`] = `v${i}`
    mkdirSync(join(dir, 'web/src/locales/en'), { recursive: true })
    writeFileSync(join(dir, 'web/src/locales/en/common.json'), JSON.stringify(reference))
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    writeFileSync(join(dir, 'web/src/locales/de/common.json'), JSON.stringify({ k0: 'a', k1: 'b' }))
    // Point the floor at the baseline present count (2): the
    // ratchet's green landing state.
    let r = runWithFloor(dir, 2, ['--check'])
    assert.equal(r.code, 0, `floor at the baseline present count (2) should be green; output: ${r.out}`)

    // de drops k0 — a key it HAD. Present falls to 1; the gate must
    // go red naming the locale. (Under the landing missing-count
    // floor this state is still green: missing 4108 <= 4109.)
    writeFileSync(join(dir, 'web/src/locales/de/common.json'), JSON.stringify({ k1: 'b' }))
    r = runWithFloor(dir, 2, ['--check'])
    assert.equal(r.code, 1, `locale key loss must fail --check; output: ${r.out}`)
    assert.match(r.out, /below the coverage floor/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('#25406 arm 3: an English key removal cannot loosen the floor', () => {
  const dir = sandbox()
  try {
    // At the floor: reference floor+1 keys, de carries 1.
    const FLOOR = 4109
    const reference = {}
    for (let i = 0; i < FLOOR + 1; i++) reference[`k${i}`] = `v${i}`
    mkdirSync(join(dir, 'web/src/locales/en'), { recursive: true })
    writeFileSync(join(dir, 'web/src/locales/en/common.json'), JSON.stringify(reference))
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    writeFileSync(join(dir, 'web/src/locales/de/common.json'), JSON.stringify({ k0: 'a' }))
    let r = runWithFloor(dir, 1, ['--check'])
    assert.equal(r.code, 0, `baseline at the floor should be green; output: ${r.out}`)

    // The reference LOSES a key de does NOT carry (k1; de carries
    // only k0). de's present count is untouched, so the verdict must
    // stay green — under a missing-count floor this same shrink
    // silently drops the missing count to floor-1 and a future locale
    // regression hides behind the slack.
    delete reference.k1
    writeFileSync(join(dir, 'web/src/locales/en/common.json'), JSON.stringify(reference))
    r = runWithFloor(dir, 1, ['--check'])
    assert.equal(r.code, 0, `English-side shrink outside the locale's set must not change the verdict; output: ${r.out}`)
    // The floor has not loosened: de dropping the key it carries
    // still goes red.
    writeFileSync(join(dir, 'web/src/locales/de/common.json'), JSON.stringify({}))
    r = runWithFloor(dir, 1, ['--check'])
    assert.equal(r.code, 1, `the floor must not have loosened; output: ${r.out}`)
    assert.match(r.out, /below the coverage floor/)
    // And the loud arm: the reference losing a key de DOES carry
    // surfaces as a present drop (extra key), forcing a conscious
    // floor decision instead of silently loosening — never green
    // behind a lower effective bar.
    writeFileSync(join(dir, 'web/src/locales/de/common.json'), JSON.stringify({ k0: 'a' }))
    delete reference.k0
    writeFileSync(join(dir, 'web/src/locales/en/common.json'), JSON.stringify(reference))
    r = runWithFloor(dir, 1, ['--check'])
    assert.equal(r.code, 1, `reference shrink onto a carried key must be loud, not silently green; output: ${r.out}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('#25406 arm 4: translations landing allow the floor to be tightened', () => {
  const dir = sandbox()
  try {
    // Small tree with the floor re-pointed to its scale via
    // runWithFloor (which patches the SANDBOX copy, never the repo's).
    makeTree(dir)
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    writeFileSync(join(dir, 'web/src/locales/de/common.json'), JSON.stringify({ actions: { logout: 'Abmelden' } }))
    let r = runWithFloor(dir, 1, ['--check'])
    assert.equal(r.code, 0, `floor 1 with de carrying 1 should be green; output: ${r.out}`)

    // Translations land (de gains a key): present count rises to 2,
    // still green under floor 1...
    writeFileSync(
      join(dir, 'web/src/locales/de/common.json'),
      JSON.stringify({ actions: { logout: 'Abmelden', save: 'Speichern' } })
    )
    r = runWithFloor(dir, 1, ['--check'])
    assert.equal(r.code, 0, `translation growth must stay green; output: ${r.out}`)
    // ...and a maintainer can RAISE the floor to the new present
    // count in the same PR: green AT the floor, red one above it.
    r = runWithFloor(dir, 2, ['--check'])
    assert.equal(r.code, 0, `floor tightened to the new present count must be green AT the floor; output: ${r.out}`)
    r = runWithFloor(dir, 3, ['--check'])
    assert.equal(r.code, 1, `floor above present count must be red; output: ${r.out}`)
    assert.match(r.out, /below the coverage floor/)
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

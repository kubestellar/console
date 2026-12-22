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
 *   3c. #26044: the value-identity ratchet — a locale whose
 *       identical-to-English VALUE count rises above its ratchet fails
 *       --check (the #26029 regression class: a key-swap edit copying
 *       English placeholders into a translated locale), at the ratchet
 *       passes, translations landing lower the count.
 *   4. --verbose lists missing keys, capped.
 *   5. --markdown emits the table shape.
 *   6. A malformed locale JSON fails the run naming the file.
 *   7. Usage errors (unknown argument) exit 2.
 *   8. The real repo runs and reports the eight-locale group.
 *   9. #26145: --json emits one parseable object per locale with the
 *      authenticity split (present, missing, extra, identical,
 *      translated), stdout stays a single JSON document under
 *      --check and --verbose, and --json is mutually exclusive with
 *      --markdown.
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

// #26044 arms: same sandbox shape for the per-locale value ratchet.
// The ratchet constant is a map keyed by locale code; the override
// replaces the whole map with one entry for the named locale, and
// (like runWithFloor) re-points the present-count floor to the
// synthetic tree's scale so the value arm is the only red surface.
function runWithRatchet(dir, locale, ratchet, args = []) {
  mkdirSync(join(dir, 'scripts'), { recursive: true })
  const source = readFileSync(SCRIPT_PATH, 'utf8')
  const patched = source
    .replace(
      /const LOCALE_COVERAGE_FLOOR = \d+/,
      `const LOCALE_COVERAGE_FLOOR = 1`
    )
    .replace(
      /const LOCALE_VALUE_RATCHET = \{[\s\S]*?\}/,
      `const LOCALE_VALUE_RATCHET = { ${locale}: ${ratchet} }`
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
    assert.match(r.out, /de: 1\/3 present \(33\.3%\), 2 missing, 0 identical to en, 1 extra/)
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

// ── 3c. #26044: the value-identity ratchet ─────────────────────────────────

// #26029's regression class: PR #26019 swapped the Resource Usage
// card to its own keys and synced the zh values of the new pair to
// the English strings - the key-presence gate stayed green while a
// previously-translated value regressed to an English placeholder.
// The three arms below pin the value ratchet that closes it: the
// failure mode goes red, the at-ratchet state is green, and a
// translation landing (the count falling) stays green.

test('#26044 arm 1: copying the English value into a translated key fails --check', () => {
  const dir = sandbox()
  try {
    // 3-key reference; de carries all 3: one translated, two
    // byte-identical to the English values (placeholders). The
    // ratchet is seeded at the measured count (2): green at rest.
    makeTree(dir)
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    let deTree = { actions: { logout: 'Abmelden', save: 'Save' }, nav: { home: 'Home' } }
    writeFileSync(join(dir, 'web/src/locales/de/common.json'), JSON.stringify(deTree))
    let r = runWithRatchet(dir, 'de', 2, ['--check'])
    assert.equal(r.code, 0, `at-ratchet state must be green; output: ${r.out}`)

    // The #26019 failure mode: an edit re-copies the English value
    // into the one translated key. Identical count rises to 3, the
    // ratchet (2) is exceeded, and --check goes red naming the
    // locale - the exact edit the key-presence gate could not see.
    deTree = { actions: { logout: 'Log out', save: 'Save' }, nav: { home: 'Home' } }
    writeFileSync(join(dir, 'web/src/locales/de/common.json'), JSON.stringify(deTree))
    r = runWithRatchet(dir, 'de', 2, ['--check'])
    assert.equal(r.code, 1, `a value regressing to the English placeholder must fail --check; output: ${r.out}`)
    assert.match(r.out, /above the value-identity ratchet/)
    assert.match(r.out, /de: 3 identical to en \(ratchet 2\)/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('#26044 arm 2: a translation landing lowers the count and stays green', () => {
  const dir = sandbox()
  try {
    makeTree(dir)
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    let deTree = { actions: { logout: 'Abmelden', save: 'Save' }, nav: { home: 'Home' } }
    writeFileSync(join(dir, 'web/src/locales/de/common.json'), JSON.stringify(deTree))
    let r = runWithRatchet(dir, 'de', 2, ['--check'])
    assert.equal(r.code, 0, `at-ratchet baseline must be green; output: ${r.out}`)

    // One placeholder gets translated: the count falls to 1, still
    // green under ratchet 2, and a maintainer can tighten the
    // ratchet to the new count in the same PR.
    deTree = { actions: { logout: 'Abmelden', save: 'Speichern' }, nav: { home: 'Home' } }
    writeFileSync(join(dir, 'web/src/locales/de/common.json'), JSON.stringify(deTree))
    r = runWithRatchet(dir, 'de', 2, ['--check'])
    assert.equal(r.code, 0, `a translation landing must stay green; output: ${r.out}`)
    // Tightened to the new measured count: green AT the ratchet...
    r = runWithRatchet(dir, 'de', 1, ['--check'])
    assert.equal(r.code, 0, `ratchet tightened to the new count must be green AT the ratchet; output: ${r.out}`)
    // ...and red one above it.
    deTree = { actions: { logout: 'Log out', save: 'Save' }, nav: { home: 'Home' } }
    writeFileSync(join(dir, 'web/src/locales/de/common.json'), JSON.stringify(deTree))
    r = runWithRatchet(dir, 'de', 1, ['--check'])
    assert.equal(r.code, 1, `count above the tightened ratchet must be red; output: ${r.out}`)
    assert.match(r.out, /above the value-identity ratchet/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('#26044 arm 3: the identical count is reported in the table and markdown', () => {
  const dir = sandbox()
  try {
    makeTree(dir)
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    writeFileSync(
      join(dir, 'web/src/locales/de/common.json'),
      JSON.stringify({ actions: { logout: 'Abmelden', save: 'Save' }, nav: { home: 'Home' } })
    )
    const r = run(dir)
    assert.match(r.out, /de: 3\/3 present \(100\.0%\), 0 missing, 2 identical to en/)
    const md = run(dir, ['--markdown'])
    assert.match(md.out, /\| Locale group \| Locales \| Keys present \| Missing \| Coverage \| Identical to en \|/)
    assert.match(md.out, /\| de \| 1 \| 3 \| 0 \| 100\.0% \| 2 \|/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('#26044 arm 4: empty-after-trim values do not count as identical', () => {
  const dir = sandbox()
  try {
    // An English empty string has no translation to lose; a locale
    // key holding the same empty string must not inflate the count
    // (the probe counts only non-empty-after-trim pairs).
    mkdirSync(join(dir, 'web/src/locales/en'), { recursive: true })
    writeFileSync(
      join(dir, 'web/src/locales/en/common.json'),
      JSON.stringify({ a: 'x', b: '', c: 'y' })
    )
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    writeFileSync(
      join(dir, 'web/src/locales/de/common.json'),
      JSON.stringify({ a: 'x', b: '', c: 'z' })
    )
    const r = runWithRatchet(dir, 'de', 1, ['--check'])
    assert.equal(r.code, 0, `only the non-empty identical pair (a) counts; output: ${r.out}`)
    assert.match(r.out, /de: 3\/3 present \(100\.0%\), 0 missing, 1 identical to en/)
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
    assert.match(r.out, /\| Locale group \| Locales \| Keys present \| Missing \| Coverage \| Identical to en \|/)
    assert.match(r.out, /\| en \(reference\) \| - \| 3 \| 0 \| 100% \| - \|/)
    assert.match(r.out, /\| de \| 1 \| 1 \| 2 \| 33\.3% \| 0 \|/)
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
  const res = spawnSync('node', [SCRIPT_PATH, '--check'], { encoding: 'utf8', cwd: REPO_ROOT })
  assert.equal(res.status, 0)
  const out = res.stdout + res.stderr
  assert.match(out, /reference en carries \d+ keys/)
  // The eight non-English locales share one key set; the check groups
  // them rather than repeating a row eight times. The exact missing
  // and identical counts change as translations land, so assert the
  // grouping shape, not the numbers.
  assert.match(out, /de, es, fr, hi, it, ja, pt, zh: \d+\/\d+ present \(\d+\.\d+%\), \d+ missing, \d+ identical to en/)
  // The ratchet verdict lands green on the real tree (the constants
  // are seeded at the measured counts).
  assert.match(out, /OK - every locale group is at or above the floor \(present >= \d+\) and at or below its value ratchet/)
})

// ── 9. --json (#26145) ───────────────────────────────────────────────────────

test('#26145: --json emits a parseable object per locale with the authenticity split', () => {
  const dir = sandbox()
  try {
    makeTree(dir)
    // One real translation (logout), one English placeholder (save),
    // one missing key (nav.home): present 2, identical 1, translated 1.
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    writeFileSync(
      join(dir, 'web/src/locales/de/common.json'),
      JSON.stringify({ actions: { logout: 'Abmelden', save: 'Save' } })
    )
    const r = run(dir, ['--json'])
    assert.equal(r.code, 0)
    const payload = JSON.parse(r.out)
    assert.equal(payload.referenceLocale, 'en')
    assert.equal(payload.referenceKeys, 3)
    assert.ok(Array.isArray(payload.locales))
    assert.equal(payload.locales.length, 1)
    const de = payload.locales[0]
    assert.equal(de.locale, 'de')
    assert.equal(de.present, 2)
    assert.equal(de.missing, 1)
    assert.equal(de.identical, 1)
    assert.equal(de.translated, 1)
    // present = identical + translated (the authenticity split).
    assert.equal(de.present, de.identical + de.translated)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('#26145: --json stdout stays a single JSON document under --check and --verbose', () => {
  const dir = sandbox()
  try {
    makeTree(dir)
    mkdirSync(join(dir, 'web/src/locales/de'), { recursive: true })
    writeFileSync(
      join(dir, 'web/src/locales/de/common.json'),
      JSON.stringify({ actions: { logout: 'Abmelden', save: 'Save' }, nav: { home: 'Home' } })
    )
    // The real floor (5260) dwarfs the synthetic tree, so run --check
    // with the floor re-pointed at the tree's scale (the runWithFloor
    // pattern) — this arm tests stdout purity, not floor verdicts.
    // The helper merges stderr into `out` like every helper here, so
    // capture stdout directly: the OK verdict goes to stderr in
    // --json mode, and the whole STDOUT must parse as one document.
    mkdirSync(join(dir, 'scripts'), { recursive: true })
    const patched = readFileSync(SCRIPT_PATH, 'utf8').replace(
      /const LOCALE_COVERAGE_FLOOR = \d+/,
      'const LOCALE_COVERAGE_FLOOR = 3'
    )
    writeFileSync(join(dir, 'scripts/check-locale-coverage.mjs'), patched)
    const res = spawnSync('node', [join(dir, 'scripts/check-locale-coverage.mjs'), '--json', '--check', '--verbose'], {
      encoding: 'utf8',
      cwd: dir,
    })
    assert.equal(res.status, 0, `expected exit 0, got ${res.status}; output: ${res.stdout}${res.stderr}`)
    // The whole stdout must parse: the OK verdict and the verbose
    // missing-key listing belong to the human surface and must not
    // leak into the machine surface.
    const payload = JSON.parse(res.stdout)
    assert.equal(payload.locales.length, 1)
    assert.equal(payload.locales[0].missing, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('#26145: --json with --markdown exits 2 (mutually exclusive output formats)', () => {
  const dir = sandbox()
  try {
    makeTree(dir)
    const r = run(dir, ['--json', '--markdown'])
    assert.equal(r.code, 2)
    assert.match(r.out, /mutually exclusive output formats/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('#26145: the real repo emits eight locale objects whose split adds up', () => {
  const res = spawnSync('node', [SCRIPT_PATH, '--json'], { encoding: 'utf8', cwd: REPO_ROOT })
  assert.equal(res.status, 0)
  const payload = JSON.parse(res.stdout)
  assert.equal(payload.referenceLocale, 'en')
  assert.ok(payload.referenceKeys > 0)
  assert.equal(payload.locales.length, 8)
  for (const l of payload.locales) {
    // The authenticity split holds on the real tree: every present
    // key is either byte-identical to English (placeholder) or a
    // real translation. The exact counts move as translations land;
    // the invariant does not.
    assert.equal(l.present, l.identical + l.translated, `locale ${l.locale}: present must equal identical + translated`)
    assert.ok(l.present > 0)
    assert.ok(l.translated >= 0)
  }
})

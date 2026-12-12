/**
 * Unit tests for scripts/assemble-changelog.mjs
 *
 * Issue #25362 (the open half of #25299): the fragment directory
 * changelog.d/ accumulated 114 fragments with zero consumers, so the
 * de facto changelog-of-record never reached CHANGELOG.md. These tests
 * pin the assembler's contract against synthetic changelogs and
 * fragment sets (sandbox copies; no repo file is written or deleted):
 *
 *   1. Every category prefix maps to the right subsection (added-,
 *      changed-, fixed-, security- verbatim; improved- -> Fixed and
 *      removed- -> Changed, the mappings the issue decided).
 *   2. Prose fragments (no "- " bullet marker) become bullets.
 *   3. Multi-paragraph fragments contribute one bullet per paragraph;
 *      a bullet-style multi-line fragment keeps its wrapped lines.
 *   4. An empty fragment fails, naming the file.
 *   5. An unrecognized prefix fails, naming the file.
 *   6. Folding into a changelog with an existing [Unreleased] section
 *      appends under the right subsections and preserves the released
 *      sections below unchanged.
 *   7. Folding creates a missing [Unreleased] section (and missing
 *      subsections) in the file's section order.
 *   8. A bullet whose text already exists in [Unreleased] is skipped
 *      as a duplicate (idempotent re-run after a partial fold).
 *   9. The full pipeline on a sandbox copy: write + delete happen on
 *      the real run, nothing happens on --dry-run, --check exits 1
 *      while fragments are unconsumed and 0 after the fold.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/assemble-changelog.test.mjs
 * The root scripts/ tree is outside web/vite.config.ts's vitest include,
 * so vitest cannot collect it; node --test needs no web/ install, the
 * same runner pre-merge-gate.yml uses for the adoption-metrics suite.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(SCRIPT_DIR, '..', '..')
const SCRIPT_PATH = join(REPO_ROOT, 'scripts', 'assemble-changelog.mjs')

import {
  parseFragment,
  extractUnreleased,
  foldFragments,
  listFragments,
} from '../assemble-changelog.mjs'

const BASE_CHANGELOG = [
  '# Changelog',
  '',
  'All notable changes to this project will be documented in this file.',
  '',
  '## [Unreleased]',
  '',
  '### Fixed',
  '- Pre-existing bullet that must stay first.',
  '',
  '## [v0.4.1] - 2026-12-06',
  '',
  '### Added',
  '- Released bullet that must not move.',
  '',
  '[Unreleased]: https://example/compare/v0.4.1...HEAD',
  '[v0.4.1]: https://example/tag/v0.4.1',
].join('\n')

function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'assemble-changelog-'))
  return dir
}

function frag(dir, name, text) {
  writeFileSync(join(dir, name), text)
}

function mkdirTree(path) {
  mkdirSync(path, { recursive: true })
}

// ── parseFragment ───────────────────────────────────────────────────────────

test('parseFragment maps each filename prefix to its subsection', () => {
  assert.equal(parseFragment('added-x.md', '- Added thing.').section, 'Added')
  assert.equal(parseFragment('changed-x.md', '- Changed thing.').section, 'Changed')
  assert.equal(parseFragment('fixed-x.md', '- Fixed thing.').section, 'Fixed')
  assert.equal(parseFragment('security-x.md', '- Secured thing.').section, 'Security')
  // The two derived mappings the issue decided.
  assert.equal(parseFragment('improved-x.md', '- Improved thing.').section, 'Fixed')
  assert.equal(parseFragment('removed-x.md', '- Removed thing.').section, 'Changed')
})

test('parseFragment turns a prose fragment into one bullet', () => {
  const { section, bullets } = parseFragment(
    'fixed-prose.md',
    'Card cluster filters continue to work in memory when storage writes fail.',
  )
  assert.equal(section, 'Fixed')
  assert.deepEqual(bullets, [
    '- Card cluster filters continue to work in memory when storage writes fail.',
  ])
})

test('parseFragment makes one bullet per paragraph of a multi-paragraph fragment', () => {
  const { bullets } = parseFragment(
    'fixed-two-paragraphs.md',
    'First paragraph line one.\n\nSecond paragraph.',
  )
  assert.equal(bullets.length, 2)
  assert.equal(bullets[0], '- First paragraph line one.')
  assert.equal(bullets[1], '- Second paragraph.')
})

test('parseFragment keeps wrapped lines inside one bullet for a multi-line bullet fragment', () => {
  const { bullets } = parseFragment(
    'fixed-wrapped.md',
    '- First bullet line\n  wrapped continuation\n- Second bullet',
  )
  assert.equal(bullets.length, 2)
  assert.equal(bullets[0], '- First bullet line\n  wrapped continuation')
  assert.equal(bullets[1], '- Second bullet')
})

test('parseFragment fails on an empty fragment, naming the file', () => {
  assert.throws(() => parseFragment('fixed-empty.md', '\n \n'), /fixed-empty\.md: fragment is empty/)
})

test('parseFragment fails on an unrecognized prefix, naming the file and the expected set', () => {
  assert.throws(
    () => parseFragment('renamed-x.md', '- Renamed thing.'),
    /renamed-x\.md: unrecognized category prefix/,
  )
})

test('parseFragment fails on an intra-file section header, naming the file', () => {
  assert.throws(
    () => parseFragment('added-header.md', '## What changed\n\n- Added thing.'),
    /added-header\.md: fragments must not carry their own section headers/,
  )
  assert.throws(
    () => parseFragment('fixed-header.md', '### Fixed\n- Fixed thing.'),
    /fixed-header\.md: fragments must not carry their own section headers/,
  )
})

// ── extractUnreleased ───────────────────────────────────────────────────────

test('extractUnreleased returns the section body and stops at the next release heading', () => {
  const body = extractUnreleased(BASE_CHANGELOG)
  assert.match(body, /### Fixed/)
  assert.match(body, /Pre-existing bullet/)
  assert.doesNotMatch(body, /Released bullet/)
})

test('extractUnreleased returns null when no Unreleased section exists', () => {
  assert.equal(extractUnreleased('# Changelog\n\n## [v0.4.1]\n'), null)
})

// ── foldFragments ───────────────────────────────────────────────────────────

function parsedOf(fileName, text) {
  return { fileName, ...parseFragment(fileName, text) }
}

test('foldFragments appends bullets under the existing subsection and keeps prior order', () => {
  const { newText, folded } = foldFragments(BASE_CHANGELOG, [
    parsedOf('fixed-new.md', '- New fixed thing.'),
  ])
  assert.equal(folded.Fixed, 1)
  const unreleased = extractUnreleased(newText)
  const lines = unreleased.split('\n')
  const prior = lines.findIndex((l) => l.includes('Pre-existing bullet'))
  const added = lines.findIndex((l) => l.includes('New fixed thing'))
  assert.ok(prior !== -1 && added !== -1 && prior < added, 'existing bullet stays above the new one')
})

test('foldFragments creates a missing subsection at the section-order position', () => {
  const { newText } = foldFragments(BASE_CHANGELOG, [
    parsedOf('security-new.md', '- New security thing.'),
    parsedOf('added-new.md', '- New added thing.'),
  ])
  const unreleased = extractUnreleased(newText)
  const addedIdx = unreleased.indexOf('### Added')
  const fixedIdx = unreleased.indexOf('### Fixed')
  const securityIdx = unreleased.indexOf('### Security')
  assert.ok(addedIdx !== -1, 'Added subsection created')
  assert.ok(securityIdx !== -1, 'Security subsection created')
  assert.ok(addedIdx < fixedIdx, 'Added sits above Fixed')
  assert.ok(fixedIdx < securityIdx, 'Security sits below Fixed')
})

test('foldFragments creates the whole Unreleased section when absent', () => {
  const noUnreleased = ['# Changelog', '', '## [v0.4.1] - 2026-12-06', '', '### Added', '- Old.', ''].join('\n')
  const { newText, folded } = foldFragments(noUnreleased, [
    parsedOf('added-new.md', '- New thing.'),
  ])
  assert.equal(folded.Added, 1)
  assert.match(newText, /^## \[Unreleased\]\n\n### Added\n- New thing\./m)
  // The released section survives below, unchanged in content.
  assert.match(newText, /## \[v0.4\.1\] - 2026-12-06\n\n### Added\n- Old\./)
})

test('foldFragments leaves the released sections and link block untouched', () => {
  const { newText } = foldFragments(BASE_CHANGELOG, [parsedOf('added-new.md', '- New.')])
  const tail = newText.slice(newText.indexOf('## [v0.4.1]'))
  assert.equal(
    tail,
    ['## [v0.4.1] - 2026-12-06', '', '### Added', '- Released bullet that must not move.', '', '[Unreleased]: https://example/compare/v0.4.1...HEAD', '[v0.4.1]: https://example/tag/v0.4.1'].join('\n'),
  )
})

test('foldFragments skips a duplicate bullet and reports it', () => {
  const { folded, duplicates } = foldFragments(BASE_CHANGELOG, [
    parsedOf('fixed-dup.md', '- Pre-existing bullet that must stay first.'),
  ])
  assert.equal(folded.Fixed, 0)
  assert.equal(duplicates, 1)
})

test('foldFragments is idempotent: folding the folded text adds nothing', () => {
  const parsed = [
    parsedOf('added-a.md', '- Added one.'),
    parsedOf('fixed-b.md', '- Fixed two.'),
  ]
  const once = foldFragments(BASE_CHANGELOG, parsed)
  const twice = foldFragments(once.newText, parsed)
  assert.equal(Object.values(twice.folded).reduce((a, b) => a + b, 0), 0)
  assert.equal(twice.newText, once.newText)
})

test('foldFragments keeps exactly one blank line around headings', () => {
  const { newText } = foldFragments(BASE_CHANGELOG, [
    parsedOf('added-a.md', '- Added one.'),
    parsedOf('security-s.md', '- Secured one.'),
  ])
  assert.doesNotMatch(newText, /\n{3,}/, 'no triple blank lines anywhere')
  assert.match(newText, /^## \[Unreleased\]\n\n### Added\n/m, 'one blank after the section heading')
})

// ── end-to-end on a sandbox copy (write, delete, dry-run, check) ────────────

test('the script folds and consumes fragments in a sandbox repo copy', () => {
  const dir = sandbox()
  try {
    // Minimal repo shape: script reads changelog.d/ and CHANGELOG.md
    // relative to its own location, so mirror both into a fake root and
    // run the script with a patched cwd is not possible (paths are
    // module-relative). Instead run the real script against a copy of
    // the real repo root limited to the two paths it touches.
    const fakeRoot = join(dir, 'root')
    mkdirTree(fakeRoot)
    const fragDir = join(fakeRoot, 'changelog.d')
    mkdirTree(fragDir)
    writeFileSync(join(fakeRoot, 'CHANGELOG.md'), BASE_CHANGELOG)
    frag(fragDir, 'added-one.md', '- Sandbox added thing.')
    frag(fragDir, 'fixed-two.md', 'Sandbox prose fixed thing.')

    // Run the script from a copy of the scripts/ tree inside fakeRoot.
    const scriptsDir = join(fakeRoot, 'scripts')
    mkdirTree(scriptsDir)
    writeFileSync(join(scriptsDir, 'assemble-changelog.mjs'), readFileSync(SCRIPT_PATH))

    const run = (args) =>
      execFileSync('node', [join(scriptsDir, 'assemble-changelog.mjs'), ...args], {
        encoding: 'utf8',
        cwd: fakeRoot,
      })

    // --check exits non-zero before the fold (spawnSync wrapper below).
    let checkCode = 0
    try {
      execFileSync('node', [join(scriptsDir, 'assemble-changelog.mjs'), '--check'], {
        encoding: 'utf8',
        cwd: fakeRoot,
        stdio: 'pipe',
      })
    } catch (err) {
      checkCode = err.status
    }
    assert.equal(checkCode, 1, '--check fails while fragments are unconsumed')

    // --dry-run writes nothing.
    const dryOut = run(['--dry-run'])
    assert.match(dryOut, /would fold 2 fragment\(s\)/)
    assert.equal(readdirSync(fragDir).length, 2, 'dry-run consumes no fragments')
    assert.match(
      readFileSync(join(fakeRoot, 'CHANGELOG.md'), 'utf8'),
      /Pre-existing bullet that must stay first\./,
      'dry-run writes no changelog change',
    )
    const before = readFileSync(join(fakeRoot, 'CHANGELOG.md'), 'utf8')

    // Real run folds both, deletes the fragments.
    const out = run([])
    assert.match(out, /folded 2 bullet\(s\) from 2 fragment\(s\)/)
    assert.deepEqual(readdirSync(fragDir), [], 'fragments consumed')
    const after = readFileSync(join(fakeRoot, 'CHANGELOG.md'), 'utf8')
    assert.notEqual(after, before)
    assert.match(after, /- Sandbox added thing\./)
    assert.match(after, /- Sandbox prose fixed thing\./)
    assert.match(after, /Pre-existing bullet that must stay first\./)

    // --check now passes (exit 0, drift-free).
    const checkOut = run(['--check'])
    assert.match(checkOut, /no fragments: nothing to fold/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the script fails with the file named on a malformed fragment', () => {
  const dir = sandbox()
  try {
    const fakeRoot = join(dir, 'root')
    mkdirTree(fakeRoot)
    const fragDir = join(fakeRoot, 'changelog.d')
    mkdirTree(fragDir)
    writeFileSync(join(fakeRoot, 'CHANGELOG.md'), BASE_CHANGELOG)
    frag(fragDir, 'bogus-name.md', '- Whatever.')
    const scriptsDir = join(fakeRoot, 'scripts')
    mkdirTree(scriptsDir)
    writeFileSync(join(scriptsDir, 'assemble-changelog.mjs'), readFileSync(SCRIPT_PATH))

    let stderr = ''
    let code = 0
    try {
      execFileSync('node', [join(scriptsDir, 'assemble-changelog.mjs')], {
        encoding: 'utf8',
        cwd: fakeRoot,
        stdio: 'pipe',
      })
    } catch (err) {
      code = err.status
      stderr = err.stderr
    }
    assert.equal(code, 1, 'malformed fragment fails the run')
    assert.match(stderr, /bogus-name\.md: unrecognized category prefix/)
    assert.deepEqual(readdirSync(fragDir), ['bogus-name.md'], 'failed run consumes nothing')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ── listFragments ───────────────────────────────────────────────────────────

test('listFragments lists only .md files, sorted, and tolerates a missing directory', () => {
  const dir = sandbox()
  try {
    const fragDir = join(dir, 'changelog.d')
    mkdirTree(fragDir)
    frag(fragDir, 'added-b.md', '- B')
    frag(fragDir, 'added-a.md', '- A')
    frag(fragDir, 'notes.txt', 'not a fragment')
    assert.deepEqual(listFragments(fragDir), ['added-a.md', 'added-b.md'])
    assert.deepEqual(listFragments(join(dir, 'no-such-dir')), [])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})



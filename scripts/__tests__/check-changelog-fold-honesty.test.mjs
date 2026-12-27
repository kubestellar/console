/**
 * Unit tests for scripts/check-changelog-fold-honesty.mjs (issue #26586).
 *
 * The promotion-honesty arm: a PR whose diff removes changelog.d/
 * fragments from the tree (deleted or moved out) must carry each
 * consumed fragment's bullets in its own CHANGELOG.md. Every test
 * runs the real gate against a sandbox git repository (never the real
 * tree), replaying the shapes the gate exists to discriminate:
 *
 *   1. usage errors exit 2 (zero args, three args, dash-prefixed arg
 *      - each hits the argv guard itself)
 *   2. a dead base sha exits 2 (fail-closed, never a green window)
 *   3. a diff with no fragment removals exits 0
 *   4. the #26585 shape - a promotion that deletes a fragment and
 *      adds only the version heading and narrative to CHANGELOG.md -
 *      exits 1 naming the fragment with an ::error annotation
 *   5. the assembler's own shape - delete the fragment and append its
 *      bullets under the [Unreleased] subsection in the same change -
 *      exits 0 (the scheduled fold PRs pass by construction)
 *   6. the already-folded exemption - a re-fold or rebase that
 *      re-deletes a fragment whose bullet exists in the BASE
 *      changelog's [Unreleased] - exits 0 (the assembler's
 *      duplicate-skip contract)
 *   7. a deleted changelog.d/README.md is not a fragment and does not
 *      trip the gate
 *   8. a deleted fragment with an unrecognized prefix (misc-x.md) is
 *      not a fragment and does not trip the gate
 *   9. a multi-line fragment (bullet with wrapped continuation lines)
 *      is checked as one bullet: a head changelog carrying only the
 *      first line still fails
 *  10. a fragment MOVED out of changelog.d/ (git rename detection
 *      reports R100, not D) is consumed and must still be folded -
 *      the diff-status filter's bypass, closed by deriving the
 *      consumed set from tree listings
 *  11. a fragment renamed WITHIN changelog.d/ stays in both tree
 *      listings and is not consumed (no false positive)
 *  12. a base with no CHANGELOG.md and a head that consumed fragments
 *      without recording them exits 1 (the lenient-read path, not a
 *      dead-query exit 2)
 *  13. a bullet found only in the base's OLD RELEASE section is not
 *      exempt (the assembler's duplicate-skip reads [Unreleased]
 *      only) - the head must still carry it or exit 1
 *
 * Runner: node --test scripts/__tests__/check-changelog-fold-honesty.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const SCRIPT_PATH = join(SCRIPT_DIR, '..', 'check-changelog-fold-honesty.mjs')

// Run the gate as a subprocess. `args` is the full argv after the
// script path: runGate(cwd) invokes the script with NO arguments,
// runGate(cwd, [base, head]) with exactly two.
function runGate(cwd, args = []) {
  const res = spawnSync('node', [SCRIPT_PATH, ...args], {
    cwd,
    encoding: 'utf8',
  })
  return { code: res.status, stdout: res.stdout, stderr: res.stderr }
}

function makeSandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'fold-honesty-'))
  const git = (...args) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 't@t')
  git('config', 'user.name', 't')
  return { dir, git }
}

const CHANGELOG_SEED = `# Changelog

## [Unreleased]

### Changed

- An existing bullet.

## [v0.4.4] - 2026-12-27

### Changed

- An older bullet.
`

function commitAll(git, dir, message) {
  git('add', '-A')
  git('commit', '-q', '-m', message)
}

test('usage errors exit 2 (zero args, three args, dash-prefixed arg)', () => {
  // Each invocation must hit the argv guard itself, not fall through
  // to a dead-sha failure: passing the literal string 'undefined'
  // exercises the base-sha check, never the usage branch.
  const zeroArgs = runGate(process.cwd())
  assert.equal(zeroArgs.code, 2)
  assert.match(zeroArgs.stderr, /^usage: node scripts\/check-changelog-fold-honesty\.mjs/)
  const threeArgs = runGate(process.cwd(), ['a', 'b', 'c'])
  assert.equal(threeArgs.code, 2)
  assert.match(threeArgs.stderr, /^usage: node scripts\/check-changelog-fold-honesty\.mjs/)
  const dashArg = runGate(process.cwd(), ['-x', 'b'])
  assert.equal(dashArg.code, 2)
  assert.match(dashArg.stderr, /^usage: node scripts\/check-changelog-fold-honesty\.mjs/)
})

test('a dead base sha exits 2, never a green window', () => {
  const sandbox = makeSandbox()
  try {
    writeFileSync(join(sandbox.dir, 'f.txt'), 'x')
    commitAll(sandbox.git, sandbox.dir, 'base')
    const res = runGate(sandbox.dir, [
      '0000000000000000000000000000000000000000',
      'HEAD',
    ])
    assert.equal(res.code, 2)
    assert.match(res.stderr, /base sha .* not present/)
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true })
  }
})

test('a diff with no fragment deletions exits 0', () => {
  const sandbox = makeSandbox()
  try {
    writeFileSync(join(sandbox.dir, 'CHANGELOG.md'), CHANGELOG_SEED)
    commitAll(sandbox.git, sandbox.dir, 'base')
    const base = sandbox.git('rev-parse', 'HEAD').trim()
    mkdirSync(join(sandbox.dir, 'docs'), { recursive: true })
    writeFileSync(join(sandbox.dir, 'docs', 'x.md'), 'hello')
    commitAll(sandbox.git, sandbox.dir, 'head')
    const res = runGate(sandbox.dir, [base, 'HEAD'])
    assert.equal(res.code, 0)
    assert.match(res.stdout, /nothing to check/)
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true })
  }
})

test('the #26585 shape: promotion deletes a fragment without folding its bullet, exits 1 naming the file', () => {
  const sandbox = makeSandbox()
  try {
    writeFileSync(join(sandbox.dir, 'CHANGELOG.md'), CHANGELOG_SEED)
    mkdirSync(join(sandbox.dir, 'changelog.d'))
    writeFileSync(
      join(sandbox.dir, 'changelog.d', 'changed-harbor-status-demodata-exempt.md'),
      'Annotated the Harbor status card component to mark the demodata badge exempt.\n',
    )
    commitAll(sandbox.git, sandbox.dir, 'base')
    const base = sandbox.git('rev-parse', 'HEAD').trim()

    // The promotion: delete the fragment, add only the heading and
    // narrative to CHANGELOG.md - the exact #26585 diff shape.
    rmSync(join(sandbox.dir, 'changelog.d', 'changed-harbor-status-demodata-exempt.md'))
    writeFileSync(
      join(sandbox.dir, 'CHANGELOG.md'),
      `# Changelog

## [Unreleased]

### Changed

- An existing bullet.

## [v0.4.4] - 2026-12-27

This release ships 58 Added, 25 Changed, 153 Fixed and 1 Security record.
`,
    )
    commitAll(sandbox.git, sandbox.dir, 'promotion')
    const res = runGate(sandbox.dir, [base, 'HEAD'])
    assert.equal(res.code, 1)
    assert.match(res.stderr, /changed-harbor-status-demodata-exempt\.md/)
    assert.match(res.stderr, /::error file=changelog\.d\/changed-harbor-status-demodata-exempt\.md::/)
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true })
  }
})

test('the assembler shape: delete the fragment and fold its bullet in the same change, exits 0', () => {
  const sandbox = makeSandbox()
  try {
    writeFileSync(join(sandbox.dir, 'CHANGELOG.md'), CHANGELOG_SEED)
    mkdirSync(join(sandbox.dir, 'changelog.d'))
    writeFileSync(
      join(sandbox.dir, 'changelog.d', 'changed-harbor-status-demodata-exempt.md'),
      'Annotated the Harbor status card component to mark the demodata badge exempt.\n',
    )
    commitAll(sandbox.git, sandbox.dir, 'base')
    const base = sandbox.git('rev-parse', 'HEAD').trim()

    rmSync(join(sandbox.dir, 'changelog.d', 'changed-harbor-status-demodata-exempt.md'))
    writeFileSync(
      join(sandbox.dir, 'CHANGELOG.md'),
      `# Changelog

## [Unreleased]

### Changed

- An existing bullet.
- Annotated the Harbor status card component to mark the demodata badge exempt.

## [v0.4.4] - 2026-12-27

### Changed

- An older bullet.
`,
    )
    commitAll(sandbox.git, sandbox.dir, 'fold')
    const res = runGate(sandbox.dir, [base, 'HEAD'])
    assert.equal(res.code, 0)
    assert.match(res.stdout, /0 dropped record/)
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true })
  }
})

test('the already-folded exemption: a bullet present on the base changelog counts as folded', () => {
  const sandbox = makeSandbox()
  try {
    // The base already carries the bullet (an earlier fold landed it);
    // the PR deletes the fragment again (a rebase or re-fold shape).
    writeFileSync(
      join(sandbox.dir, 'CHANGELOG.md'),
      `# Changelog

## [Unreleased]

### Changed

- Annotated the Harbor status card component to mark the demodata badge exempt.

## [v0.4.4] - 2026-12-27

### Changed

- An older bullet.
`,
    )
    mkdirSync(join(sandbox.dir, 'changelog.d'))
    writeFileSync(
      join(sandbox.dir, 'changelog.d', 'changed-harbor-status-demodata-exempt.md'),
      'Annotated the Harbor status card component to mark the demodata badge exempt.\n',
    )
    commitAll(sandbox.git, sandbox.dir, 'base')
    const base = sandbox.git('rev-parse', 'HEAD').trim()

    rmSync(join(sandbox.dir, 'changelog.d', 'changed-harbor-status-demodata-exempt.md'))
    commitAll(sandbox.git, sandbox.dir, 're-delete')
    const res = runGate(sandbox.dir, [base, 'HEAD'])
    assert.equal(res.code, 0)
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true })
  }
})

test('a deleted changelog.d/README.md is not a fragment', () => {
  const sandbox = makeSandbox()
  try {
    writeFileSync(join(sandbox.dir, 'CHANGELOG.md'), CHANGELOG_SEED)
    mkdirSync(join(sandbox.dir, 'changelog.d'))
    writeFileSync(
      join(sandbox.dir, 'changelog.d', 'README.md'),
      'Fragments live here.\n',
    )
    commitAll(sandbox.git, sandbox.dir, 'base')
    const base = sandbox.git('rev-parse', 'HEAD').trim()

    rmSync(join(sandbox.dir, 'changelog.d', 'README.md'))
    commitAll(sandbox.git, sandbox.dir, 'head')
    const res = runGate(sandbox.dir, [base, 'HEAD'])
    assert.equal(res.code, 0)
    assert.match(res.stdout, /nothing to check/)
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true })
  }
})

test('a deleted fragment with an unrecognized prefix is not a fragment', () => {
  const sandbox = makeSandbox()
  try {
    writeFileSync(join(sandbox.dir, 'CHANGELOG.md'), CHANGELOG_SEED)
    mkdirSync(join(sandbox.dir, 'changelog.d'))
    writeFileSync(
      join(sandbox.dir, 'changelog.d', 'misc-something.md'),
      'Not a category the assembler knows.\n',
    )
    commitAll(sandbox.git, sandbox.dir, 'base')
    const base = sandbox.git('rev-parse', 'HEAD').trim()

    rmSync(join(sandbox.dir, 'changelog.d', 'misc-something.md'))
    commitAll(sandbox.git, sandbox.dir, 'head')
    const res = runGate(sandbox.dir, [base, 'HEAD'])
    assert.equal(res.code, 0)
    assert.match(res.stdout, /nothing to check/)
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true })
  }
})

test('a multi-line fragment is checked as one bullet: a head carrying only the first line still fails', () => {
  const sandbox = makeSandbox()
  try {
    writeFileSync(join(sandbox.dir, 'CHANGELOG.md'), CHANGELOG_SEED)
    mkdirSync(join(sandbox.dir, 'changelog.d'))
    writeFileSync(
      join(sandbox.dir, 'changelog.d', 'fixed-multi-line.md'),
      '- Fixed the multi-line thing.\n  Second wrapped line of the same bullet.\n',
    )
    commitAll(sandbox.git, sandbox.dir, 'base')
    const base = sandbox.git('rev-parse', 'HEAD').trim()

    rmSync(join(sandbox.dir, 'changelog.d', 'fixed-multi-line.md'))
    // The head changelog carries only the first line of the bullet.
    writeFileSync(
      join(sandbox.dir, 'CHANGELOG.md'),
      `# Changelog

## [Unreleased]

### Fixed

- Fixed the multi-line thing.

## [v0.4.4] - 2026-12-27

### Changed

- An older bullet.
`,
    )
    commitAll(sandbox.git, sandbox.dir, 'partial fold')
    const res = runGate(sandbox.dir, [base, 'HEAD'])
    assert.equal(res.code, 1)
    assert.match(res.stderr, /fixed-multi-line\.md/)
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true })
  }
})

test('a fragment moved out of changelog.d/ (R100, not D) is consumed and must be folded', () => {
  const sandbox = makeSandbox()
  try {
    writeFileSync(join(sandbox.dir, 'CHANGELOG.md'), CHANGELOG_SEED)
    mkdirSync(join(sandbox.dir, 'changelog.d'))
    writeFileSync(
      join(sandbox.dir, 'changelog.d', 'fixed-moved.md'),
      'Fixed the thing the moved fragment recorded.\n',
    )
    commitAll(sandbox.git, sandbox.dir, 'base')
    const base = sandbox.git('rev-parse', 'HEAD').trim()

    // The promotion archives the fragment instead of deleting it:
    // git's rename detection reports R100 changelog.d/... archive/...,
    // which a D-status filter never selects. The tree-listing
    // derivation must still treat it as consumed.
    mkdirSync(join(sandbox.dir, 'archive'))
    sandbox.git('mv', 'changelog.d/fixed-moved.md', 'archive/fixed-moved.md')
    commitAll(sandbox.git, sandbox.dir, 'promotion by archive')
    const res = runGate(sandbox.dir, [base, 'HEAD'])
    assert.equal(res.code, 1)
    assert.match(res.stderr, /fixed-moved\.md/)
    assert.match(res.stderr, /::error file=changelog\.d\/fixed-moved\.md::/)
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true })
  }
})

test('a fragment moved out of changelog.d/ and properly folded still exits 0', () => {
  const sandbox = makeSandbox()
  try {
    writeFileSync(join(sandbox.dir, 'CHANGELOG.md'), CHANGELOG_SEED)
    mkdirSync(join(sandbox.dir, 'changelog.d'))
    writeFileSync(
      join(sandbox.dir, 'changelog.d', 'fixed-moved.md'),
      'Fixed the thing the moved fragment recorded.\n',
    )
    commitAll(sandbox.git, sandbox.dir, 'base')
    const base = sandbox.git('rev-parse', 'HEAD').trim()

    mkdirSync(join(sandbox.dir, 'archive'))
    sandbox.git('mv', 'changelog.d/fixed-moved.md', 'archive/fixed-moved.md')
    writeFileSync(
      join(sandbox.dir, 'CHANGELOG.md'),
      `# Changelog

## [Unreleased]

### Fixed

- Fixed the thing the moved fragment recorded.

## [v0.4.4] - 2026-12-27

### Changed

- An older bullet.
`,
    )
    commitAll(sandbox.git, sandbox.dir, 'archive plus fold')
    const res = runGate(sandbox.dir, [base, 'HEAD'])
    assert.equal(res.code, 0)
    assert.match(res.stdout, /1 consumed fragment\(s\) checked, 0 dropped record/)
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true })
  }
})

test('a fragment renamed within changelog.d/ is not consumed', () => {
  const sandbox = makeSandbox()
  try {
    writeFileSync(join(sandbox.dir, 'CHANGELOG.md'), CHANGELOG_SEED)
    mkdirSync(join(sandbox.dir, 'changelog.d'))
    writeFileSync(
      join(sandbox.dir, 'changelog.d', 'fixed-x.md'),
      'Renamed in place, never consumed.\n',
    )
    commitAll(sandbox.git, sandbox.dir, 'base')
    const base = sandbox.git('rev-parse', 'HEAD').trim()

    // Same directory, different slug: the file exists in BOTH tree
    // listings, so the consumed set is empty and the gate passes
    // without demanding the bullet (the assembler's own --check still
    // sees the fragment as unconsumed, which is its job).
    sandbox.git('mv', 'changelog.d/fixed-x.md', 'changelog.d/fixed-y.md')
    commitAll(sandbox.git, sandbox.dir, 'rename within dir')
    const res = runGate(sandbox.dir, [base, 'HEAD'])
    assert.equal(res.code, 0)
    assert.match(res.stdout, /nothing to check/)
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true })
  }
})

test('a base with no CHANGELOG.md: consuming fragments without recording them exits 1, not 2', () => {
  const sandbox = makeSandbox()
  try {
    // No CHANGELOG.md at base at all - the lenient read must yield
    // "every bullet must come from this PR", not a dead-query exit 2.
    writeFileSync(join(sandbox.dir, 'README.md'), 'x\n')
    mkdirSync(join(sandbox.dir, 'changelog.d'))
    writeFileSync(
      join(sandbox.dir, 'changelog.d', 'added-first-changelog.md'),
      'Added the very first changelog bullet.\n',
    )
    commitAll(sandbox.git, sandbox.dir, 'base')
    const base = sandbox.git('rev-parse', 'HEAD').trim()

    rmSync(join(sandbox.dir, 'changelog.d', 'added-first-changelog.md'))
    writeFileSync(join(sandbox.dir, 'README.md'), 'y\n')
    commitAll(sandbox.git, sandbox.dir, 'consume without record')
    const res = runGate(sandbox.dir, [base, 'HEAD'])
    assert.equal(res.code, 1)
    assert.match(res.stderr, /added-first-changelog\.md/)
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true })
  }
})

test('a base with no CHANGELOG.md and a head that records the bullet exits 0', () => {
  const sandbox = makeSandbox()
  try {
    writeFileSync(join(sandbox.dir, 'README.md'), 'x\n')
    mkdirSync(join(sandbox.dir, 'changelog.d'))
    writeFileSync(
      join(sandbox.dir, 'changelog.d', 'added-first-changelog.md'),
      'Added the very first changelog bullet.\n',
    )
    commitAll(sandbox.git, sandbox.dir, 'base')
    const base = sandbox.git('rev-parse', 'HEAD').trim()

    rmSync(join(sandbox.dir, 'changelog.d', 'added-first-changelog.md'))
    writeFileSync(
      join(sandbox.dir, 'CHANGELOG.md'),
      `# Changelog

## [Unreleased]

### Added

- Added the very first changelog bullet.
`,
    )
    commitAll(sandbox.git, sandbox.dir, 'consume and record')
    const res = runGate(sandbox.dir, [base, 'HEAD'])
    assert.equal(res.code, 0)
    assert.match(res.stdout, /0 dropped record/)
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true })
  }
})

test('a bullet found only in the base changelog\'s old release section is not exempt', () => {
  const sandbox = makeSandbox()
  try {
    // The bullet text exists verbatim at base - but under a RELEASED
    // version heading, not [Unreleased]. The assembler's
    // duplicate-skip reads only [Unreleased], so folding this
    // fragment again would add the bullet: the gate must demand it
    // in the head's changelog too.
    writeFileSync(
      join(sandbox.dir, 'CHANGELOG.md'),
      `# Changelog

## [Unreleased]

### Changed

- An existing bullet.

## [v0.4.3] - 2026-12-01

### Fixed

- Fixed the relaunched thing with identical wording.
`,
    )
    mkdirSync(join(sandbox.dir, 'changelog.d'))
    writeFileSync(
      join(sandbox.dir, 'changelog.d', 'fixed-relaunched-thing.md'),
      'Fixed the relaunched thing with identical wording.\n',
    )
    commitAll(sandbox.git, sandbox.dir, 'base')
    const base = sandbox.git('rev-parse', 'HEAD').trim()

    // The head deletes the fragment and does NOT re-add the bullet to
    // its own changelog (the old v0.4.3 section keeps its copy, but
    // the head's [Unreleased] and the new release carry nothing):
    // only a whole-changelog "foldedHere" read would pass this, which
    // is the false-pass window the review named - the bullet sits in
    // the head file only inside the historical v0.4.3 section, where
    // the record of THIS fragment must not be counted.
    rmSync(join(sandbox.dir, 'changelog.d', 'fixed-relaunched-thing.md'))
    writeFileSync(
      join(sandbox.dir, 'CHANGELOG.md'),
      `# Changelog

## [Unreleased]

### Changed

- An existing bullet.

## [v0.4.4] - 2026-12-27

### Fixed

- Nothing new was fixed in this release.
`,
    )
    commitAll(sandbox.git, sandbox.dir, 'consume without re-adding')
    const res = runGate(sandbox.dir, [base, 'HEAD'])
    assert.equal(res.code, 1)
    assert.match(res.stderr, /fixed-relaunched-thing\.md/)
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true })
  }
})

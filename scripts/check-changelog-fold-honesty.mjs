#!/usr/bin/env node
/**
 * check-changelog-fold-honesty.mjs
 *
 * Promotion-honesty arm of the changelog discipline (issue #26586):
 * a PR whose diff removes changelog.d/ fragment files from the tree -
 * deleted OR moved out, the consumption shape every fold or promotion
 * takes - must carry each consumed fragment's bullets in its own
 * CHANGELOG.md, or the removal is a dropped record - a release whose
 * curated changelog silently does not record the code being tagged.
 *
 * Why this gate: the three existing changelog gates all read tree
 * state or diff-path prefixes, none reads the diff's deleted-fragment
 * CONTENT. check-release-changelog.sh asserts fragment file count and
 * section heading presence (a tree with zero fragments and the promoted
 * heading is release-ready by definition); assemble-changelog.mjs
 * --check asserts no fragment file is unconsumed (a PR that deleted
 * the files has nothing to check); check-changelog-fragment.mjs
 * requires a fragment only when user-facing paths change (a
 * CHANGELOG.md-only promotion PR is exempt by design). The live
 * instance: promotion PR #26585's head deleted
 * changelog.d/changed-harbor-status-demodata-exempt.md (#26562's
 * fragment) while adding only the v0.4.4 heading and narrative - the
 * section read complete at 236 bullets where its own narrative
 * claimed 237, and every gate stayed green (verified 2026-12-27,
 * repaired in the PR's follow-up commit).
 *
 * The contract:
 *   - The consumed-fragment set is the names matching
 *     changelog.d/<category>-<slug>.md that exist in the BASE tree's
 *     changelog.d/ and not in the HEAD's, minus rename pairs whose
 *     destination is still inside changelog.d/ (a rename within the
 *     directory is not a consumption). git's rename detection (on by
 *     default) reports a fragment moved out of changelog.d/ as
 *     R100 <old> <new> over the whole tree, which a D-status filter
 *     never selects - a full bypass for exactly the hand- or
 *     agent-authored promotion likely to archive-instead-of-delete;
 *     the derivation in runGate combines rename-proof tree listings
 *     with a changelog.d/-scoped diff (whose renames can only pair
 *     within the directory) to close it. Files whose name does not
 *     parse (no recognized prefix, e.g. changelog.d/README.md) are
 *     not fragments and are ignored.
 *   - Each consumed fragment's body is read from the BASE tree (where
 *     it last existed) and parsed with the assembler's own
 *     parseFragment, so the gate and the folder agree on what a
 *     bullet is.
 *   - Every parsed bullet must appear in the HEAD tree's CHANGELOG.md.
 *     Containment is per-fragment-paragraph, not per-line: a bullet's
 *     continuation lines fold into one multi-line bullet, and the
 *     assembler writes it verbatim, so the whole bullet text must be
 *     present (the duplicate-skip path in foldFragments compares the
 *     same way). A bullet that already exists verbatim in the base
 *     tree's [Unreleased] section counts as folded - the assembler's
 *     duplicate-skip contract scoped the same way foldFragments
 *     scopes it (it compares only against [Unreleased], so a bullet
 *     found only in an old release section is NOT exempt: the
 *     assembler would fold it again).
 *   - Fail-closed polarity (the class every ratchet in this repo
 *     carries): a dead query (missing base sha, unreadable base
 *     fragment, unparseable fragment) exits 2, never a green
 *     "0 dropped" conclusion.
 *
 * Usage (from the build-gate job, where the PR's base sha is
 * available; the same invocation shape check-go-format-ratchet.sh
 * uses):
 *   node scripts/check-changelog-fold-honesty.mjs <base-sha> <head-sha>
 *
 * Exit codes: 0 every consumed fragment's bullets are folded, 1 at
 * least one dropped record (named per file), 2 usage error or dead
 * query.
 */

import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { PREFIX_TO_SECTION, extractUnreleased, parseFragment } from './assemble-changelog.mjs'

// Git runs in the CURRENT working directory, never a path derived
// from this script's location: CI runs the gate from the checkout
// root, and the test suite runs it from a sandbox repository (the
// same cwd contract check-go-format-ratchet.sh's git calls carry).
const GIT_CWD = process.cwd()

// The fragment-name shape the assembler recognizes: <category>-<slug>.md
// with a category PREFIX_TO_SECTION knows. changelog.d/README.md and
// stray non-.md files are not fragments and never were (isFragmentPath
// encodes the whole test; the shape lives there, next to its use).

function fail(message, code = 1) {
  process.stderr.write(`check-changelog-fold-honesty: ${message}\n`)
  process.exit(code)
}

function isFragmentPath(path) {
  if (!path.startsWith('changelog.d/')) return false
  const name = path.slice('changelog.d/'.length)
  const match = /^([a-z]+)-/.exec(name)
  return Boolean(match) && match[1] in PREFIX_TO_SECTION && name.endsWith('.md')
}

function git(args, what) {
  try {
    return execFileSync('git', args, { cwd: GIT_CWD, encoding: 'utf8' })
  } catch (err) {
    fail(
      `${what} failed (${err.message.split('\n')[0]}); the gate cannot read the diff it checks`,
      2,
    )
  }
}

// Read <sha>:<path>, returning null when the path does not exist in
// that tree ("does not exist in" / "exists on disk, but not in" git
// errors). Unlike git(), this never fails the gate: absence of an
// optional file is a verdict input, not a dead query, so the callers
// below own the decision (no CHANGELOG.md at base = every bullet must
// come from this PR; no CHANGELOG.md at head with fragments consumed =
// the promotion failed to record them).
function gitShowOrNull(sha, path) {
  try {
    return execFileSync('git', ['show', `${sha}:${path}`], {
      cwd: GIT_CWD,
      encoding: 'utf8',
    })
  } catch (err) {
    const msg = String(err.stderr || err.message)
    if (/does not exist in|exists on disk, but not in/.test(msg)) return null
    // Any other read failure (unreadable sha, torn object) IS a dead
    // query: fail closed, never a green conclusion.
    fail(`reading ${path} at ${sha.slice(0, 12)} failed (${msg.split('\n')[0]}); the gate cannot read the diff it checks`, 2)
  }
}

function readBaseFile(baseSha, path, what) {
  return git(['show', `${baseSha}:${path}`], what)
}

function runGate(argv = process.argv.slice(2)) {
  if (argv.length !== 2 || argv.some((a) => a.startsWith('-'))) {
    process.stderr.write(
      `usage: node scripts/check-changelog-fold-honesty.mjs <base-sha> <head-sha>\n`,
    )
    return 2
  }
  const [baseSha, headSha] = argv

  // A missing base must fail loudly, never read as a clean window: the
  // same polarity check-go-format-ratchet.sh carries for its own query.
  git(['cat-file', '-e', `${baseSha}^{commit}`], `base sha ${baseSha} is not present in this clone (shallow checkout?)`)
  git(['cat-file', '-e', `${headSha}^{commit}`], `head sha ${headSha} is not present in this clone`)

  // The consumed-fragment list: names present in the base tree's
  // changelog.d/ and absent from the head's. Raw diff status is not
  // usable alone: git's rename detection (on by default) reports a
  // fragment moved out of changelog.d/ as R100 <old> <new>, which a
  // D-status filter over the whole tree never selects - a full bypass
  // for exactly the hand- or agent-authored promotion likely to
  // archive-instead-of-delete. The two-query derivation below closes
  // it while still not flagging a rename WITHIN changelog.d/:
  //   - tree listings (rename-proof) give the names that left the
  //     directory: base listing minus head listing;
  //   - the DIFF scoped to changelog.d/ only (`-- changelog.d/`)
  //     cannot pair a rename whose destination is outside the
  //     pathspec, so a move OUT appears as plain D there, while a
  //     rename WITHIN the directory appears as R100 with both ends
  //     inside - those R lines' OLD paths did not really leave the
  //     directory and are excluded from the consumed set.
  const listTreeFragments = (sha) => {
    const out = git(
      ['ls-tree', '-r', '--name-only', sha, '--', 'changelog.d/'],
      `listing changelog.d/ at ${sha}`,
    )
    return new Set(out.split('\n').filter((p) => p.length > 0 && isFragmentPath(p)))
  }
  const baseNames = listTreeFragments(baseSha)
  const headNames = listTreeFragments(headSha)

  const diffOut = git(
    ['diff', '--name-status', '-M', baseSha, headSha, '--', 'changelog.d/'],
    `git diff ${baseSha}..${headSha} -- changelog.d/`,
  )
  const renamedWithinDir = new Set()
  for (const line of diffOut.split('\n')) {
    if (!/^R\d+\t/.test(line)) continue
    const [, oldPath, newPath] = line.split('\t')
    if (oldPath.startsWith('changelog.d/') && newPath.startsWith('changelog.d/')) {
      renamedWithinDir.add(oldPath)
    }
  }

  const deleted = [...baseNames]
    .filter((p) => !headNames.has(p) && !renamedWithinDir.has(p))
    .sort()

  if (deleted.length === 0) {
    process.stdout.write(
      `changelog fold honesty: no consumed changelog.d/ fragments in ${baseSha.slice(0, 8)}..${headSha.slice(0, 8)} (none deleted or moved out); nothing to check\n`,
    )
    return 0
  }

  // The head's CHANGELOG.md, read from the head TREE (not the working
  // tree): the gate must see exactly what the PR would merge. A head
  // with no CHANGELOG.md that consumed fragments failed to record
  // them - that IS the finding, named per file, not a dead query.
  const headChangelog = gitShowOrNull(headSha, 'CHANGELOG.md') ?? ''

  // The base's [Unreleased] body, for the already-folded exemption.
  // Scoped to [Unreleased] because that is the assembler's own
  // duplicate-skip scope (foldFragments compares against the
  // [Unreleased] body only): a bullet found only in an old release
  // section is NOT already folded - the assembler would fold it again
  // - so it must land in this PR's changelog like any other.
  const baseChangelogText = gitShowOrNull(baseSha, 'CHANGELOG.md')
  const baseUnreleased = baseChangelogText === null ? '' : (extractUnreleased(baseChangelogText) ?? '')

  let dropped = 0
  for (const path of deleted) {
    const name = path.slice('changelog.d/'.length)
    const body = readBaseFile(baseSha, path, `reading consumed fragment ${path} at base`)
    let parsed
    try {
      parsed = parseFragment(name, body)
    } catch (err) {
      fail(`${path}: consumed fragment does not parse (${err.message}); the gate cannot verify its record was folded`, 2)
    }
    for (const bullet of parsed.bullets) {
      const foldedHere = headChangelog.includes(bullet)
      const foldedEarlier = baseUnreleased.includes(bullet)
      if (!foldedHere && !foldedEarlier) {
        dropped++
        process.stderr.write(
          `::error file=${path}::this consumed fragment's bullet is absent from CHANGELOG.md (issue #26586: a fold or promotion must carry every consumed fragment's record; run node scripts/assemble-changelog.mjs on the base and commit the fold, or add the bullet to the promoted section)\n`,
        )
      }
    }
  }

  process.stdout.write(
    `changelog fold honesty: ${deleted.length} consumed fragment(s) checked, ${dropped} dropped record(s)\n`,
  )
  if (dropped > 0) {
    process.stderr.write(
      `\nThe fragments above left changelog.d/ in this PR (deleted or moved out) without their\n` +
        `bullets landing in CHANGELOG.md. This is the delete-without-fold class (issue #26586): the\n` +
        `release's curated record silently loses the work the fragment recorded. Fold with node\n` +
        `scripts/assemble-changelog.mjs on the PR base and commit the result, or add each missing\n` +
        `bullet to the promoted section.\n`,
    )
    return 1
  }
  return 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    process.exit(runGate())
  } catch (err) {
    process.stderr.write(`check-changelog-fold-honesty failed: ${err.message}\n`)
    process.exit(2)
  }
}

export { isFragmentPath, runGate }

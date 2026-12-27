#!/usr/bin/env node
/**
 * check-changelog-fold-honesty.mjs
 *
 * Promotion-honesty arm of the changelog discipline (issue #26586):
 * a PR whose diff DELETES changelog.d/ fragment files (the consumption
 * shape every fold or promotion takes) must carry each deleted
 * fragment's bullets in its own CHANGELOG.md, or the deletion is a
 * dropped record - a release whose curated changelog silently does
 * not record the code being tagged.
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
 *   - Deleted files matching changelog.d/<category>-<slug>.md are the
 *     consumed-fragment set. Files whose name does not parse (no
 *     recognized prefix, e.g. changelog.d/README.md) are not
 *     fragments and are ignored.
 *   - Each deleted fragment's body is read from the BASE tree (where
 *     it last existed) and parsed with the assembler's own
 *     parseFragment, so the gate and the folder agree on what a
 *     bullet is.
 *   - Every parsed bullet must appear in the HEAD tree's CHANGELOG.md.
 *     Containment is per-fragment-paragraph, not per-line: a bullet's
 *     continuation lines fold into one multi-line bullet, and the
 *     assembler writes it verbatim, so the whole bullet text must be
 *     present (the duplicate-skip path in foldFragments compares the
 *     same way). A fragment whose bullet text already exists verbatim
 *     on the base counts as folded - the assembler's idempotence
 *     contract, so a re-fold or a rebase that re-deletes a fragment
 *     whose bullet landed earlier cannot fail.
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
 * Exit codes: 0 every deleted fragment's bullets are folded, 1 at
 * least one dropped record (named per file), 2 usage error or dead
 * query.
 */

import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { PREFIX_TO_SECTION, parseFragment } from './assemble-changelog.mjs'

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

  // The deleted-file list: names that exist at base and not at head.
  // A dead diff query (either sha unparsable) already exited 2 above.
  const diffOut = git(
    ['diff', '--name-status', baseSha, headSha, '--'],
    `git diff ${baseSha}..${headSha}`,
  )
  const deleted = []
  for (const line of diffOut.split('\n')) {
    if (!line.startsWith('D')) continue
    const path = line.split('\t').pop()
    if (isFragmentPath(path)) deleted.push(path)
  }

  if (deleted.length === 0) {
    process.stdout.write(
      `changelog fold honesty: no deleted changelog.d/ fragments in ${baseSha.slice(0, 8)}..${headSha.slice(0, 8)}; nothing to check\n`,
    )
    return 0
  }

  // The head's CHANGELOG.md, read from the head TREE (not the working
  // tree): the gate must see exactly what the PR would merge.
  let headChangelog
  try {
    headChangelog = git(['show', `${headSha}:CHANGELOG.md`], `reading CHANGELOG.md at head ${headSha}`)
  } catch {
    fail(`head ${headSha} has no CHANGELOG.md; a promotion that deletes fragments must edit it`, 2)
  }

  // The base's CHANGELOG.md, for the already-folded exemption.
  let baseChangelog = ''
  try {
    baseChangelog = git(['show', `${baseSha}:CHANGELOG.md`], `reading CHANGELOG.md at base ${baseSha}`)
  } catch {
    // No CHANGELOG.md at base: every bullet must come from this PR.
  }

  let dropped = 0
  for (const path of deleted) {
    const name = path.slice('changelog.d/'.length)
    const body = readBaseFile(baseSha, path, `reading deleted fragment ${path} at base`)
    let parsed
    try {
      parsed = parseFragment(name, body)
    } catch (err) {
      fail(`${path}: deleted fragment does not parse (${err.message}); the gate cannot verify its record was folded`, 2)
    }
    for (const bullet of parsed.bullets) {
      const foldedHere = headChangelog.includes(bullet)
      const foldedEarlier = baseChangelog.includes(bullet)
      if (!foldedHere && !foldedEarlier) {
        dropped++
        process.stderr.write(
          `::error file=${path}::this deleted fragment's bullet is absent from CHANGELOG.md (issue #26586: a fold or promotion must carry every consumed fragment's record; run node scripts/assemble-changelog.mjs on the base and commit the fold, or add the bullet to the promoted section)\n`,
        )
      }
    }
  }

  process.stdout.write(
    `changelog fold honesty: ${deleted.length} deleted fragment(s) checked, ${dropped} dropped record(s)\n`,
  )
  if (dropped > 0) {
    process.stderr.write(
      `\nThe fragments above were deleted by this PR without their bullets landing in CHANGELOG.md.\n` +
        `This is the delete-without-fold class (issue #26586): the release's curated record\n` +
        `silently loses the work the fragment recorded. Fold with node scripts/assemble-changelog.mjs\n` +
        `on the PR base and commit the result, or add each missing bullet to the promoted section.\n`,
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

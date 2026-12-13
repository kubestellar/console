#!/usr/bin/env node
/**
 * assemble-changelog.mjs
 *
 * Folds the changelog.d/ fragment directory into the [Unreleased] section
 * of CHANGELOG.md and deletes the consumed fragments (issue #25362, the
 * open half of #25299).
 *
 * Why: the house style asks every PR to ship one changelog.d fragment, so
 * the directory is the de facto changelog-of-record — but nothing folded
 * it into CHANGELOG.md. 114 fragments accumulated with zero consumers
 * (verified 2026-12-06: no script, workflow step, or doc mentions the
 * directory), and the drift #25299 documented (a release whose changelog
 * section does not exist, GitHub auto-notes listing one commit for a
 * 34-commit range) recurs at v0.4.2 with 100+ fragments of invisible work.
 *
 * Contract:
 *   1. A fragment's category comes from its filename prefix: added-,
 *      changed-, fixed-, improved-, removed-, security-. `improved-`
 *      folds under the Fixed subsection (Keep a Changelog has no
 *      "Improved"; the existing sections use Added/Changed/Fixed/Security),
 *      `removed-` under Changed (same reasoning; the file's own v0.4.1
 *      section records a removal under Changed).
 *   2. Each fragment's lines append as bullets under the matching
 *      `### <Category>` subsection of [Unreleased], creating the
 *      subsection (and the [Unreleased] section) when absent.
 *   3. A fragment whose text already exists verbatim in [Unreleased] is
 *      skipped as a duplicate (the fragment is still consumed), so a
 *      re-run after a partial fold is idempotent.
 *   4. Fragments are consumed (deleted) in the same run that folds them.
 *   5. A fragment that is empty, has no recognized prefix, carries its own
 *      Markdown section headers (`# ...` through `###### ...`), or parses
 *      to zero bullet lines fails the run naming the file — malformed
 *      input must not fold silently.
 *
 * Usage:
 *   node scripts/assemble-changelog.mjs [--dry-run] [--check]
 *
 *   --dry-run  print the would-be fold (categories, counts, per-file
 *              actions) without writing or deleting anything.
 *   --check    fail (exit 1) when any fragment is unconsumed; writes
 *              nothing. For CI: a PR that lands fragments without a
 *              consumer is the drift this script exists to catch.
 *
 * Exit codes: 0 ok (or drift-free), 1 malformed fragment or drift
 * detected, 2 usage error.
 */

import { readFileSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(SCRIPT_DIR, '..')
const FRAGMENT_DIR = join(REPO_ROOT, 'changelog.d')
const CHANGELOG_PATH = join(REPO_ROOT, 'CHANGELOG.md')

// Filename prefix -> CHANGELOG subsection. Keep a Changelog's canonical
// set is Added/Changed/Deprecated/Removed/Fixed/Security; this file's
// existing sections use Added/Changed/Fixed/Security only.
export const PREFIX_TO_SECTION = Object.freeze({
  added: 'Added',
  changed: 'Changed',
  fixed: 'Fixed',
  improved: 'Fixed', // no "Improved" subsection exists; improvements are fixes
  removed: 'Changed', // v0.4.1 records its one removal under Changed
  security: 'Security',
})

const UNRELEASED_HEADING = '## [Unreleased]'

function fail(message) {
  process.stderr.write(`assemble-changelog: ${message}\n`)
  process.exit(1)
}

/**
 * List the fragment files in changelog.d/ (sorted for deterministic
 * folding order). Non-.md files are ignored the same way the docs-index
 * drift gate treats non-Markdown files.
 */
export function listFragments(fragmentDir = FRAGMENT_DIR) {
  try {
    return readdirSync(fragmentDir)
      .filter((name) => name.endsWith('.md'))
      .sort()
  } catch (err) {
    if (err.code === 'ENOENT') return []
    throw err
  }
}

/**
 * Parse one fragment file into { section, bullets } where `bullets` are
 * the rendered changelog bullet lines. A fragment body is either
 * bullet-style already (lines starting with "- ") or prose (one or more
 * paragraphs); prose lines are normalized into bullets, multi-paragraph
 * fragments into one bullet per paragraph. Throws on malformed input
 * (empty body, unrecognized prefix) with the filename in the message.
 */
export function parseFragment(fileName, text) {
  const match = /^([a-z]+)-/.exec(fileName)
  if (!match || !(match[1] in PREFIX_TO_SECTION)) {
    throw new Error(
      `${fileName}: unrecognized category prefix (expected one of ${Object.keys(PREFIX_TO_SECTION)
        .map((p) => `${p}-`)
        .join(', ')})`,
    )
  }
  const section = PREFIX_TO_SECTION[match[1]]

  // Split into paragraphs on blank lines, then trim each.
  const paragraphs = text
    .replace(/\r\n/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
  if (paragraphs.length === 0) {
    throw new Error(`${fileName}: fragment is empty`)
  }
  for (const paragraph of paragraphs) {
    for (const line of paragraph.split('\n')) {
      if (/^#{1,6}(?:[ \t]|$)/.test(line)) {
        throw new Error(
          `${fileName}: fragments must not carry their own section headers — the filename prefix already encodes the category`,
        )
      }
    }
  }

  const bullets = []
  for (const paragraph of paragraphs) {
    const lines = paragraph.split('\n')
    // A paragraph whose lines are already bullets (each starting "- ")
    // contributes one bullet per bullet line; continuation lines without
    // a bullet marker join the previous bullet.
    let current = null
    for (const line of lines) {
      if (/^- /.test(line)) {
        if (current !== null) bullets.push(current)
        current = line
      } else {
        if (current === null) {
          // Prose paragraph with no bullet marker: becomes one bullet.
          current = `- ${line.trim()}`
        } else {
          // Continuation of the previous bullet: keep the wrapped shape.
          current += `\n${line}`
        }
      }
    }
    if (current !== null) bullets.push(current)
  }
  if (bullets.length === 0) {
    throw new Error(`${fileName}: fragment parses to zero bullets`)
  }
  return { section, bullets }
}

/**
 * Read CHANGELOG.md and return the text of its [Unreleased] section
 * (from the `## [Unreleased]` heading up to the next `## ` heading or
 * end of file). Returns null when the section does not exist.
 */
export function extractUnreleased(changelogText) {
  const lines = changelogText.split('\n')
  const start = lines.findIndex((l) => l.trim() === UNRELEASED_HEADING)
  if (start === -1) return null
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((l) => /^## /.test(l))
  return (end === -1 ? rest : rest.slice(0, end)).join('\n')
}

/**
 * Fold parsed fragments into the [Unreleased] section of a changelog
 * body. Existing bullets are kept first (their order is review-recorded),
 * new bullets append per section; an exact-duplicate bullet is skipped
 * (counted in duplicates) so re-running after a partial fold is
 * idempotent. Missing [Unreleased] or subsections are created.
 *
 * Returns { newText, folded, duplicates, skippedFiles }.
 */
export function foldFragments(changelogText, parsed) {
  const lines = changelogText.split('\n')
  const start = lines.findIndex((l) => l.trim() === UNRELEASED_HEADING)
  const hasUnreleased = start !== -1
  const sectionEndRaw = hasUnreleased
    ? (() => {
        const rest = lines.slice(start + 1)
        const end = rest.findIndex((l) => /^## /.test(l))
        return end === -1 ? lines.length : start + 1 + end
      })()
    : 0

  // Body of the Unreleased section as working lines.
  let body = hasUnreleased ? lines.slice(start + 1, sectionEndRaw) : []

  // Map subsection heading -> index range within body.
  const findSubsection = (name) => {
    const idx = body.findIndex((l) => l.trim() === `### ${name}`)
    if (idx === -1) return null
    let end = body.length
    for (let i = idx + 1; i < body.length; i++) {
      if (/^### /.test(body[i])) {
        end = i
        break
      }
    }
    return { idx, end }
  }

  // Section order follows the file's existing convention.
  const SECTION_ORDER = ['Added', 'Changed', 'Fixed', 'Security']
  const folded = { Added: 0, Changed: 0, Fixed: 0, Security: 0 }
  let duplicates = 0
  const skippedFiles = []

  for (const { fileName, section, bullets } of parsed) {
    const existing = body.join('\n')
    let sub = findSubsection(section)
    if (sub === null) {
      // Create the subsection at its ordered position.
      const pos = SECTION_ORDER.indexOf(section)
      let insertAt = body.length
      for (const later of SECTION_ORDER.slice(pos + 1)) {
        const laterSub = findSubsection(later)
        if (laterSub) {
          insertAt = laterSub.idx
          break
        }
      }
      const needsBlank = body.length > 0 && body[body.length - 1].trim() !== ''
      const headingBlock = [...(needsBlank ? [''] : []), `### ${section}`, '']
      body.splice(insertAt, 0, ...headingBlock)
      sub = findSubsection(section)
    }
    for (const bullet of bullets) {
      if (existing.includes(bullet)) {
        duplicates++
        skippedFiles.push(fileName)
        continue
      }
      // Insert before the subsection's trailing blank line, keeping one
      // bullet per line with no blank lines between bullets.
      let insertAt = sub.end
      while (insertAt > sub.idx + 1 && body[insertAt - 1].trim() === '') insertAt--
      body.splice(insertAt, 0, bullet)
      folded[section]++
      // Re-locate the subsection: its end moved.
      sub = findSubsection(section)
    }
  }

  // Normalize the section body: no leading/trailing blank lines, exactly
  // one blank line before each ### subsection heading and one blank line
  // between the section body and whatever follows it.
  const sectionText = body
    .join('\n')
    .replace(/^\n+/, '')
    .replace(/\n+$/, '')
    .replace(/\n{2,}(### )/g, '\n\n$1')
    .replace(/\n{3,}/g, '\n\n')
  let newText
  if (hasUnreleased) {
    const before = lines.slice(0, start + 1).join('\n')
    const after = lines.slice(sectionEndRaw).join('\n')
    newText = `${before}\n\n${sectionText}\n\n${after}`
  } else {
    // No [Unreleased] section: create one after the header block (the
    // intro paragraphs before the first `## ` heading).
    const firstH2 = lines.findIndex((l) => /^## /.test(l))
    const insertAt = firstH2 === -1 ? lines.length : firstH2
    const before = lines.slice(0, insertAt).join('\n')
    const after = lines.slice(insertAt).join('\n')
    newText = `${before}\n${UNRELEASED_HEADING}\n\n${sectionText}\n\n${after}`
  }
  // Collapse accidental triple blank lines introduced at joins.
  newText = newText.replace(/\n{4,}/g, '\n\n\n')

  return { newText, folded, duplicates, skippedFiles }
}

async function main(argv = process.argv.slice(2)) {
  const dryRun = argv.includes('--dry-run')
  const check = argv.includes('--check')
  const unknown = argv.filter((a) => a.startsWith('-') && a !== '--dry-run' && a !== '--check')
  if (unknown.length > 0) {
    process.stderr.write(`usage: node scripts/assemble-changelog.mjs [--dry-run] [--check]\n`)
    return 2
  }

  const fragments = listFragments()
  if (fragments.length === 0) {
    process.stdout.write('changelog.d/ has no fragments: nothing to fold\n')
    return 0
  }

  const parsed = []
  for (const fileName of fragments) {
    const text = readFileSync(join(FRAGMENT_DIR, fileName), 'utf8')
    try {
      parsed.push({ fileName, ...parseFragment(fileName, text) })
    } catch (err) {
      fail(err.message)
    }
  }

  const changelogText = readFileSync(CHANGELOG_PATH, 'utf8')
  const { newText, folded, duplicates } = foldFragments(changelogText, parsed)

  const totalFolded = Object.values(folded).reduce((a, b) => a + b, 0)
  const perSection = Object.entries(folded)
    .filter(([, n]) => n > 0)
    .map(([s, n]) => `${s}: ${n}`)
    .join(', ')

  if (check) {
    if (totalFolded > 0 || duplicates > 0) {
      process.stderr.write(
        `changelog drift: ${fragments.length} unconsumed fragment(s) in changelog.d/ (${perSection}${duplicates > 0 ? `, duplicates: ${duplicates}` : ''}). Run node scripts/assemble-changelog.mjs and commit the fold.\n`,
      )
      return 1
    }
    process.stdout.write('changelog.d/ is fully consumed into CHANGELOG.md\n')
    return 0
  }

  if (dryRun) {
    process.stdout.write(
      `would fold ${fragments.length} fragment(s) into [Unreleased] (${perSection}${duplicates > 0 ? `, ${duplicates} duplicate(s) skipped` : ''})\n`,
    )
    for (const { fileName, section, bullets } of parsed) {
      process.stdout.write(`  ${fileName} -> ${section} (${bullets.length} bullet(s))\n`)
    }
    return 0
  }

  writeFileSync(CHANGELOG_PATH, newText)
  for (const fileName of fragments) {
    unlinkSync(join(FRAGMENT_DIR, fileName))
  }
  process.stdout.write(
    `folded ${totalFolded} bullet(s) from ${fragments.length} fragment(s) into [Unreleased] (${perSection}), consumed ${duplicates} duplicate(s); changelog.d/ is now empty\n`,
  )
  return 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      process.stderr.write(`assemble-changelog failed: ${err.message}\n`)
      process.exit(1)
    },
  )
}

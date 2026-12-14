#!/usr/bin/env node
/**
 * check-changelog-fragment.mjs
 *
 * Enforces the one-fragment-per-PR rule (#25772): any PR whose diff
 * touches user-facing code or docs (`web/src/`, `pkg/`, `cmd/`,
 * `docs/components/`, `docs/integrations/`) must include a changelog
 * fragment under `changelog.d/<category>-<slug>.md`.
 *
 * Chore PRs that only touch exempt paths (e.g. `.github/` workflows or
 * auto-qa tuner config) do not touch any of the required prefixes and
 * pass without a fragment.
 *
 * Vitest snapshot baselines (any `.snap` path under `web/src/`) are
 * likewise exempt: a `.snap` refresh is a test-baseline regen, not a user-facing
 * change, and the shape rides dependency bumps where the snapshots move
 * with the renderer (#25847: lucide-react 1.88.0 re-encoded the SVG path
 * attributes, so the maintainer-committed `.snap` regen on the dependabot
 * branch failed the gate with no fragment the author could write - the
 * icon renders the same). A snapshot-exempt PR that also touches
 * non-snapshot user-facing paths still needs its fragment: the exemption
 * only clears the snapshot-only remainder.
 *
 * Usage:
 *   printf '%s\n' "${files[@]}" | node scripts/check-changelog-fragment.mjs
 *   node scripts/check-changelog-fragment.mjs file1 file2 ...
 *
 * Exit codes: 0 ok, 1 missing changelog fragment.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PREFIX_TO_SECTION } from './assemble-changelog.mjs'

export const REQUIRED_PREFIXES = Object.freeze([
  'web/src/',
  'pkg/',
  'cmd/',
  'docs/components/',
  'docs/integrations/',
])

export const EXEMPT_PATHS = Object.freeze([
  '.github/auto-qa-tuning.json',
])

// Vitest snapshot baselines under web/src/: a `.snap` refresh is a test
// regen, not a user-facing change (#25847 - the lucide-react bump shape).
const EXEMPT_SUFFIX_RE = /\.snap$/

const VALID_PREFIXES = Object.keys(PREFIX_TO_SECTION)
const FRAGMENT_RE = new RegExp(`^changelog\\.d\\/(${VALID_PREFIXES.join('|')})-.+\\.md$`)

export function checkChangedFiles(files) {
  const normalized = files
    .map((f) => f.trim().replace(/^\.\//, ''))
    .filter((f) => f.length > 0 && !EXEMPT_PATHS.includes(f))

  const matchedUserFacing = normalized.filter(
    (f) =>
      REQUIRED_PREFIXES.some((prefix) => f.startsWith(prefix)) &&
      !EXEMPT_SUFFIX_RE.test(f),
  )

  if (matchedUserFacing.length === 0) {
    return { ok: true, matchedUserFacing: [], fragments: [] }
  }

  const fragments = normalized.filter((f) => FRAGMENT_RE.test(f))
  if (fragments.length > 0) {
    return { ok: true, matchedUserFacing, fragments }
  }

  return { ok: false, matchedUserFacing, fragments: [] }
}

function main(argv = process.argv.slice(2)) {
  const files =
    argv.length > 0 ? argv : readFileSync(0, 'utf8').split(/\r?\n/)
  const result = checkChangedFiles(files)
  if (!result.ok) {
    process.stderr.write(
      `check-changelog-fragment: PR touches user-facing path(s) (${result.matchedUserFacing.slice(0, 5).join(', ')}) without a valid changelog.d/<prefix>-<slug>.md fragment (valid prefixes: ${VALID_PREFIXES.join(', ')}; see CONTRIBUTING.md and docs/RELEASING.md)\n`,
    )
    return 1
  }
  return 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(main())
}

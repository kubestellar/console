/**
 * Drift guard for repository paths cited by Markdown documents
 * (console#26569; the console port of console-kb#4168's accepted
 * Option-A gate, landed there as PR #4171).
 *
 * A document that instructs a contributor or maintainer to open,
 * edit, or read a repository path fails silently the day that path
 * is renamed, moved, or deleted: the reader acting on the
 * instruction cannot complete it, because the thing the document
 * names is not there. Nothing in CI compared a Markdown file's
 * cited paths to the tree - check-docs-index-drift.sh checks index
 * membership (every doc has a README row), not link-target
 * existence, so this class is invisible to it. This repository's
 * paid instances: docs/kagenti-tools.md and four sibling docs cited
 * the pre-split handler paths (fixed by the PR linked in #26569),
 * docs/security/SECURITY-MODEL.md cited `pkg/agent/provider_*.go`
 * for six months after the #18248 providers extraction moved them
 * to `pkg/agent/providers/`, and README.md's feedback PAT section
 * cited the pre-#18095 split paths.
 *
 * Source of truth is the tree itself (the ruling shape on
 * kubestellar/kubestellar-mcp#1400 and console-kb#4168,
 * source-driven inventory gates): read `git ls-files` output, never
 * a hand-maintained list.
 *
 * What counts as a cited path: a Markdown link target that looks
 * like a relative repository path (starts with ./ ../ or a letter,
 * contains a / or a known file extension, and is not a URL,
 * anchor, or mailto). Targets are resolved against the citing
 * file's directory, matching GitHub's own rendered-link resolution.
 *
 * The allowlist below carries the two known deliberate-exception
 * classes #26569 recorded, each with its reason: the vendored
 * third-party skill packs under .agents/skills/ (their READMEs link
 * ../../README.md and ../../agents/*.md from the upstream repo that
 * were never committed here) and the sync-owned snapshot under
 * pkg/kb/data/fixes/** (its READMEs resolve correctly in the source
 * repo, console-kb, but not in this snapshot copy; the fix belongs
 * upstream or in the sync script's copy step). The allowlist must
 * shrink, never grow.
 *
 * Pure filesystem reads; no network, no build. Runs inside the
 * existing pre-merge-gate job (the node --test invocation the
 * sibling .mjs suites there use), so no workflow trigger change is
 * needed beyond naming the suite.
 *
 * Runner: node --test scripts/__tests__/doc-cited-paths-drift.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(join(__dirname, '..', '..'))

/**
 * Deliberately-referenced-but-absent link targets. A PREFIX entry
 * exempts every citing file under that path prefix (the vendored
 * and sync-owned classes are whole-directory exceptions, not
 * per-target ones); a FILE → TARGET entry exempts one cite. Add an
 * entry here ONLY while the reference is intentional (a vendored
 * artifact, a synced snapshot, or a migration note naming the
 * pre-move path); the allowlist must shrink, never grow.
 */
const ALLOWED_ABSENT_PREFIXES = [
  // Vendored third-party skill packs (.agents/README.md and
  // .agents/agents/*.md were never committed to this repository;
  // the packs are consumed as-is from upstream).
  '.agents/skills/',
  // Sync-owned snapshot of console-kb's fixes/ tree
  // (scripts/sync-console-kb-snapshot.sh copies it verbatim; the
  // relative links resolve in the source repo, not here).
  'pkg/kb/data/fixes/',
]
const ALLOWED_ABSENT_TARGETS = new Set([])

/** Lists every tracked file (git ls-files), one path per line. */
function listTrackedFiles() {
  return execFileSync('git', ['ls-files'], { cwd: REPO_ROOT, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
}

/** Lists every tracked *.md file, sorted for stable failure output. */
function listTrackedMarkdown() {
  return listTrackedFiles()
    .filter((f) => f.endsWith('.md'))
    .sort()
}

/** Extracts relative link targets from one Markdown document. */
function extractRelativeLinkTargets(markdown) {
  const targets = []
  // Inline links [text](target) and reference definitions
  // [label]: target — both share the (...) or bare-target form.
  for (const m of markdown.matchAll(/\]\(([^)\s]+)\)/g)) {
    targets.push(m[1])
  }
  for (const m of markdown.matchAll(/^\s{0,3}\[[^\]]+\]:\s+(\S+)/gm)) {
    targets.push(m[1])
  }
  return targets
}

/**
 * True when a link target looks like a relative repository path worth
 * resolving: it must not be a URL, anchor, mailto, or protocol-shaped
 * string, and it must either contain a / or end in a known file
 * extension (so bare filenames and template-like fragments do not
 * generate noise).
 */
const REPOSITORY_FILE_EXTENSIONS = /\.(md|json|mjs|js|py|sh|ya?ml|ts|tsx|txt|html|csv|toml|go)$/i

function isRelativeRepositoryPath(target) {
  if (target.startsWith('#')) return false
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return false // http:, mailto:, …
  if (target.startsWith('//')) return false
  if (target.includes('<') || target.includes('>')) return false
  if (target.includes('{') || target.includes('}')) return false
  if (target.includes(' ')) return false
  if (target.includes('*')) return false
  return target.includes('/') || REPOSITORY_FILE_EXTENSIONS.test(target)
}

/** True when the citing file is under an allowlisted path prefix. */
function isAllowlistedCitingFile(file) {
  return ALLOWED_ABSENT_PREFIXES.some((prefix) => file.startsWith(prefix))
}

/** Resolves a link target against the citing file's directory. */
function resolveTarget(citingFile, target) {
  const clean = target.split('#')[0].trim()
  if (!clean) return null
  return join(REPO_ROOT, dirname(citingFile), clean)
}

/** Collects every dead cited path as `${file} → ${target}` strings. */
function collectDeadTargets() {
  const dead = []
  for (const file of listTrackedMarkdown()) {
    if (isAllowlistedCitingFile(file)) continue
    const markdown = readFileSync(join(REPO_ROOT, file), 'utf8')
    for (const target of extractRelativeLinkTargets(markdown)) {
      if (!isRelativeRepositoryPath(target)) continue
      const clean = target.split('#')[0].trim()
      if (!clean) continue
      if (ALLOWED_ABSENT_TARGETS.has(`${file} → ${clean}`)) continue
      const resolved = resolveTarget(file, target)
      if (resolved && !existsSync(resolved)) {
        dead.push(`${file} → ${clean}`)
      }
    }
  }
  return dead.sort()
}

test('walks at least the documents this gate was filed against', () => {
  // The guard must have a subject to guard: if the tracked Markdown
  // set is ever empty (a renamed tree, a moved scripts/ directory),
  // the other cases would pass vacuously.
  const files = listTrackedMarkdown()
  assert.ok(files.length > 100, `expected a large Markdown tree, got ${files.length}`)
  assert.ok(files.includes('docs/security/SECURITY-MODEL.md'))
  assert.ok(files.includes('README.md'))
})

test('every relative Markdown link target resolves to a file in the tree', () => {
  const dead = collectDeadTargets()
  assert.deepEqual(
    dead,
    [],
    'Markdown documents citing repository paths that do not exist ' +
      '(fix the citation, restore the path, or — only for a deliberate ' +
      'reference — add it to ALLOWED_ABSENT_TARGETS with a reason): ' +
      dead.join('; ')
  )
})

test('the guard sees a dead target (red-first): a simulated missing path fails the check', () => {
  // The guard must actually be able to fail. Simulate the #26569
  // shape — a doc linking a moved file — by running the extraction
  // and resolution logic directly on a synthetic document rather
  // than mutating the tree.
  const doc = 'See [the provider](pkg/agent/provider_openai.go) for details.'
  const targets = extractRelativeLinkTargets(doc)
  assert.deepEqual(targets, ['pkg/agent/provider_openai.go'])
  assert.equal(isRelativeRepositoryPath(targets[0]), true)
  const resolved = resolveTarget('docs/security/SECURITY-MODEL.md', targets[0])
  assert.equal(existsSync(resolved), false)

  // The same walk over the pre-fix state of this gate's own
  // instances: these are the paths the fixes retargeted (the
  // #18248 providers extraction and the #18095 feedback split).
  assert.equal(existsSync(join(REPO_ROOT, 'pkg', 'agent', 'provider_openai.go')), false)
  assert.equal(existsSync(join(REPO_ROOT, 'pkg', 'api', 'handlers', 'feedback.go')), false)
  assert.equal(existsSync(join(REPO_ROOT, 'pkg', 'agent', 'providers', 'provider_openai.go')), true)
  assert.equal(existsSync(join(REPO_ROOT, 'pkg', 'api', 'handlers', 'feedback', 'config.go')), true)
})

test('extraction skips URLs, anchors and template fragments (no noise)', () => {
  const doc = [
    '[GitHub](https://github.com/kubestellar/console)',
    '[section](#heading)',
    '[mail](mailto:someone@example.com)',
    '[tpl](docs/{slot}.md)',
    '[star](//example.com/x.md)',
  ].join(' and ')
  const noise = extractRelativeLinkTargets(doc).filter(isRelativeRepositoryPath)
  assert.deepEqual(noise, [])
})

test('the allowlisted citing-file prefixes exempt the vendored and synced trees only', () => {
  // The prefix allowlist must not silently widen: each entry names
  // a real tracked directory, and a citing file OUTSIDE those
  // prefixes gets no exemption.
  const files = listTrackedMarkdown()
  assert.ok(files.some((f) => f.startsWith('.agents/skills/')), 'the vendored skills packs are tracked')
  assert.ok(files.some((f) => f.startsWith('pkg/kb/data/fixes/')), 'the synced fixes snapshot is tracked')
  assert.equal(isAllowlistedCitingFile('docs/security/SECURITY-MODEL.md'), false)
  assert.equal(isAllowlistedCitingFile('.agents/skills/cavecrew/README.md'), true)
})

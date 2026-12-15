/**
 * Static reachability helper for the GA4 emitter-liveness drift tests in
 * collect-adoption-metrics-ga4.test.mjs.
 *
 * Walks web/src's ES-module graph from the SPA entry (src/main.tsx) and
 * answers one question: can the bundler ever reach a given file? An
 * emitter whose every call site lives in unreachable files cannot fire,
 * no matter how many call sites it has — the exact blind spot the
 * call-site-only liveness check carries (a component that is exported
 * but never rendered still counts as a call site there, so an event
 * whose only call sites are in dead components passed as "live" while
 * no route could ever invoke it; see the ksc_marketplace_review_submitted
 * instance this helper was added for).
 *
 * What counts as reachable: the file is reachable when a chain of import
 * statements (static or dynamic) leads to it from src/main.tsx. This is
 * the same over-approximation the bundler applies — every resolved edge
 * is followed, including type-only imports, so a file judged reachable
 * is definitely bundled (or at minimum compiled in); a file judged
 * unreachable is included in no chunk.
 *
 * Deliberate simplifications, all conservative toward the finding (they
 * can only over-report reachability, never invent an unreachable file):
 *   - bare npm specifiers cannot name repo files and are ignored;
 *   - only the @/ path alias is resolved (the one web/tsconfig.json
 *     declares for source files);
 *   - extensionless relative imports resolve in TypeScript's order
 *     (.ts, .tsx, exact, .mjs, index.ts, index.tsx).
 *
 * Node only, no install, no network. This is NOT a suite: no test( blocks
 * and no .test. segment in the name, so neither node --test nor the
 * script-suite wiring ratchet collects it (the startup-failure-patrol
 * .helpers.mjs convention). The collector suite imports it; nothing else
 * does.
 */
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// GA4_REACHABILITY_WEB_SRC overrides the scanned tree for the sandbox
// unit tests (synthetic web/src fixtures); never set in CI.
const WEB_SRC =
  process.env.GA4_REACHABILITY_WEB_SRC ??
  fileURLToPath(new URL('../../web/src', import.meta.url))

/** Import specifiers that can name a repo file: relative or @/-aliased.
 *  Resolved against the importer, mirroring TypeScript's extensionless
 *  resolution order. Returns the resolved absolute path or null. */
function resolveModule(spec, importer, knownFiles) {
  let base
  if (spec.startsWith('.')) {
    base = path.normalize(path.join(path.dirname(importer), spec))
  } else if (spec.startsWith('@/')) {
    base = path.normalize(path.join(WEB_SRC, spec.slice(2)))
  } else {
    return null
  }
  for (const cand of [
    `${base}.ts`,
    `${base}.tsx`,
    base,
    `${base}.mjs`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ]) {
    if (knownFiles.has(cand)) return cand
  }
  return null
}

// Static `... from '...'` import/export specifiers (single- and
// multi-line forms both match: [^;'"] keeps the match inside one
// statement's specifier), bare side-effect imports (`import './i18n'`,
// which carry no from clause), and dynamic import('...') calls.
const FROM_SPEC_RE = /(?:^|\n)\s*(?:import|export)\s[^;'"]*?from\s*['"]([^'"]+)['"]/g
const SIDE_EFFECT_IMPORT_RE = /(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g
const DYNAMIC_IMPORT_RE = /import\(\s*['"]([^'"]+)['"]\s*\)/g

/** Every non-test .ts/.tsx file under web/src (the module-graph nodes). */
async function collectSourceFiles() {
  const files = []
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) await walk(full)
      else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.includes('.test.')) files.push(path.normalize(full))
    }
  }
  await walk(WEB_SRC)
  return files
}

/** The set of web/src files reachable from the SPA entry, as normalized
 *  absolute paths. See the module doc for the reachability contract. */
export async function reachableFiles() {
  const files = await collectSourceFiles()
  const knownFiles = new Set(files)
  const imports = new Map()
  for (const file of files) {
    const src = await readFile(file, 'utf8')
    const deps = new Set()
    for (const re of [FROM_SPEC_RE, SIDE_EFFECT_IMPORT_RE, DYNAMIC_IMPORT_RE]) {
      re.lastIndex = 0
      let match
      while ((match = re.exec(src))) {
        const dep = resolveModule(match[1], file, knownFiles)
        if (dep) deps.add(dep)
      }
    }
    imports.set(file, deps)
  }
  const entry = path.join(WEB_SRC, 'main.tsx')
  const reachable = new Set()
  const stack = [entry]
  while (stack.length) {
    const file = stack.pop()
    if (reachable.has(file) || !imports.has(file)) continue
    reachable.add(file)
    for (const dep of imports.get(file)) stack.push(dep)
  }
  return reachable
}

/**
 * Entry-chunk import-graph regression test (issue #25883).
 *
 * The app-routes entry chunk is the eager graph rooted at src/App.tsx /
 * src/main.tsx: every module statically reachable from there ships on first
 * paint, no matter what manualChunks rule names (a module statically imported
 * by an eager module lands in the eager chunk, the same mechanism #25893
 * documented for echarts). Two vendor families were leaking in that way:
 *
 *  - framer-motion (motion, AnimatePresence: motion-dom + motion-utils,
 *    ~260 modules) via the eagerly-imported Clusters page -> StatsOverview ->
 *    TechnicalAcronym -> PortalTooltip.
 *  - the remark/rehype markdown plugins via the app shell's WhatsNewModal and
 *    the feedback barrel's static FeatureRequestModal re-export.
 *
 * This test walks the REAL static import graph from the entry files and fails
 * if any eagerly-reachable module imports one of those package families, so a
 * future eager import that reintroduces the leak cannot merge silently.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'fs'
import { resolve, dirname, join } from 'path'

const SRC_ROOT = resolve(__dirname, '..')
const ENTRY_FILES = [join(SRC_ROOT, 'App.tsx'), join(SRC_ROOT, 'main.tsx')]

/** Vendor package families that must never be eagerly reachable. */
const FORBIDDEN_PACKAGES = [
  'framer-motion',
  'remark-gfm',
  'remark-breaks',
  'rehype-sanitize',
]

const MODULE_EXTENSIONS = ['.tsx', '.ts', '/index.tsx', '/index.ts']

/** Resolve a relative import specifier to a file on disk, or null. */
function resolveImport(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null
  const base = resolve(dirname(fromFile), specifier)
  // Specifiers may carry an explicit extension (e.g. './App.tsx') or none.
  if (/\.tsx?$/.test(base) && existsSync(base)) return base
  for (const ext of MODULE_EXTENSIONS) {
    if (existsSync(base + ext)) return base + ext
  }
  return null
}

/** Extract static import/export specifiers (dynamic import() and type-only imports excluded). */
function staticImportSpecifiers(source: string): string[] {
  const dynamic = new Set<string>()
  for (const m of source.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) dynamic.add(m[1])
  const specifiers: string[] = []
  for (const m of source.matchAll(/(?:import|export)(?!\s+type)\s[^;]*?from\s+['"]([^'"]+)['"]/g)) {
    if (!dynamic.has(m[1])) specifiers.push(m[1])
  }
  return specifiers
}

/** Walk the static import graph from the entry files, test files excluded. */
function eagerGraph(): Map<string, string[]> {
  const graph = new Map<string, string[]>()
  const queue = [...ENTRY_FILES]
  while (queue.length > 0) {
    const file = queue.pop()!
    if (graph.has(file)) continue
    if (file.includes('.test.') || file.includes('__tests__')) continue
    const source = readFileSync(file, 'utf-8')
    const resolved: string[] = []
    for (const spec of staticImportSpecifiers(source)) {
      const target = resolveImport(file, spec)
      if (target) resolved.push(target)
    }
    graph.set(file, resolved)
    queue.push(...resolved)
  }
  return graph
}

describe('entry-chunk eager import graph', () => {
  const graph = eagerGraph()

  it('reaches a non-trivial module set from the entry files', () => {
    // Sanity check that the walker actually traversed the graph: the eagerly
    // imported Clusters page and the app routes are always in it.
    expect(graph.has(join(SRC_ROOT, 'routes', 'AppRoutes.tsx'))).toBe(true)
    expect(graph.has(join(SRC_ROOT, 'components', 'clusters', 'Clusters.tsx'))).toBe(true)
    expect(graph.size).toBeGreaterThan(500)
  })

  it.each(FORBIDDEN_PACKAGES)('has no eagerly reachable module importing %s', (pkg) => {
    const offenders: string[] = []
    for (const [file] of graph) {
      const source = readFileSync(file, 'utf-8')
      const statics = staticImportSpecifiers(source)
      if (statics.some((spec) => spec === pkg || spec.startsWith(`${pkg}/`))) offenders.push(file)
    }
    expect(
      offenders,
      `these eagerly-reachable modules import ${pkg} (issue #25883): ${offenders.join(', ')}`
    ).toEqual([])
  })

  it('defers PortalTooltip, WhatsNewModal and the feedback barrel modal behind dynamic imports', () => {
    // Pin the lazy seams themselves: these are the three call sites whose
    // eager imports carried framer-motion and the markdown plugins.
    const technicalAcronym = readFileSync(
      join(SRC_ROOT, 'components', 'shared', 'TechnicalAcronym.tsx'), 'utf-8')
    expect(technicalAcronym).toContain("import('../cards/llmd/shared/PortalTooltip')")

    const updateIndicator = readFileSync(
      join(SRC_ROOT, 'components', 'layout', 'navbar', 'UpdateIndicator.tsx'), 'utf-8')
    expect(updateIndicator).toContain("import('../../updates/WhatsNewModal')")

    const feedbackBarrel = readFileSync(
      join(SRC_ROOT, 'components', 'feedback', 'index.ts'), 'utf-8')
    expect(feedbackBarrel).not.toContain("from './FeatureRequestModal'")
  })
})

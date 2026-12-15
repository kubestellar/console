/**
 * Entry-chunk modal-seam regression test (issue #25883).
 *
 * DashboardPage is embedded by every eagerly loaded dashboard page (Clusters,
 * Events, Compliance, ...), so anything it statically imports ships in the
 * app-routes entry chunk on first paint. The Dashboard Studio customizer and
 * the Configure Card modal only render once a user opens them, but their
 * static imports pulled the shared card catalog, the card config-field tables
 * and the template data (~64 modules) into the eager chunk on every route.
 * The main Dashboard page already defers both modals behind safeLazy
 * (DashboardModals.tsx); this slice gives DashboardPage the same seam.
 *
 * This test walks the REAL static import graph from the entry files (the same
 * walker contract as entry-chunk-imports.test.ts) and fails if the catalog /
 * config data becomes eagerly reachable again, or if DashboardPage goes back
 * to importing the two modal components statically.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'fs'
import { resolve, dirname, join } from 'path'

const SRC_ROOT = resolve(__dirname, '..')
const ENTRY_FILES = [join(SRC_ROOT, 'App.tsx'), join(SRC_ROOT, 'main.tsx')]

/** Files that must stay OUT of the eager graph (lazy modal-only data). */
const FORBIDDEN_EAGER_FILES = [
  'components/dashboard/shared/cardCatalog.ts',
  'components/dashboard/cardConfigData.ts',
  'components/dashboard/ConfigureCardModal.tsx',
  'components/dashboard/customizer/DashboardCustomizer.tsx',
]

const MODULE_EXTENSIONS = ['.tsx', '.ts', '/index.tsx', '/index.ts']

/** Resolve a relative import specifier to a file on disk, or null. */
function resolveImport(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null
  const base = resolve(dirname(fromFile), specifier)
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
function eagerGraph(): Set<string> {
  const graph = new Set<string>()
  const queue = [...ENTRY_FILES]
  while (queue.length > 0) {
    const file = queue.pop()!
    if (graph.has(file)) continue
    if (file.includes('.test.') || file.includes('__tests__')) continue
    graph.add(file)
    const source = readFileSync(file, 'utf-8')
    for (const spec of staticImportSpecifiers(source)) {
      const target = resolveImport(file, spec)
      if (target) queue.push(target)
    }
  }
  return graph
}

describe('entry-chunk modal seams (DashboardPage)', () => {
  const graph = eagerGraph()

  it('reaches DashboardPage from the entry files', () => {
    // Sanity check that the walker covers this slice's seam: DashboardPage is
    // eagerly reachable via the Clusters landing page.
    const dashboardPage = join(SRC_ROOT, 'lib', 'dashboards', 'DashboardPage.tsx')
    expect(graph.has(dashboardPage)).toBe(true)
  })

  it.each(FORBIDDEN_EAGER_FILES)('does not eagerly reach %s', (rel) => {
    const target = join(SRC_ROOT, rel)
    expect(
      graph.has(target),
      `${rel} is statically reachable from the entry chunk (issue #25883): the modal ` +
        'catalog/config data must stay behind the DashboardPage safeLazy seam'
    ).toBe(false)
  })

  it('defers the customizer and configure modal behind dynamic imports in DashboardPage', () => {
    const source = readFileSync(
      join(SRC_ROOT, 'lib', 'dashboards', 'DashboardPage.tsx'), 'utf-8')
    expect(source).toContain("import('../../components/dashboard/customizer/DashboardCustomizer')")
    expect(source).toContain("import('../../components/dashboard/ConfigureCardModal')")
    expect(source).not.toMatch(
      /^import \{ (DashboardCustomizer|ConfigureCardModal) \}/m)
  })
})

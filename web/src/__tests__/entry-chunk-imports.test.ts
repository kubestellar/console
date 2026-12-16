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
 * A third leak class landed the same way: the ~220-module config/cards registry
 * entered the eager graph through getCardConfig/hasUnifiedConfig imports in
 * cardRegistry.core, cardRegistry.compliance and dashboardHooks (#25883). Those
 * seams now read a keys-only module (config/cards/cardTypeKeys) and a 19-entry
 * config map (components/cards/unifiedEntryConfigs) instead of the barrel.
 *
 * A fourth leak class: the hooks/useCachedData barrel re-exports ~40 useCached*
 * hooks (with their lib/demo generators), and the eager main-dashboard cards,
 * useUniversalStats, useNamespaceResources and prefetchDashboard imported it
 * statically, pulling all of them into app-routes. Those seams now import the
 * defining modules directly (useCachedGPU, useCachedK8sResources, the
 * useCachedData/core* implementation modules, useCachedData/fetchers).
 *
 * This test walks the REAL static import graph from the entry files and fails
 * if any eagerly-reachable module imports one of those families or the
 * config/cards barrel, so a future eager import that reintroduces a leak
 * cannot merge silently.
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

/**
 * Source files that must never appear in the eager graph. The config/cards
 * barrel re-exports every card config module (~220 files, 300 KB source); it
 * is reached lazily by UnifiedCardAdapter, DashboardGrid and the add/replace
 * card modals. cardConfigExports.ts re-exports the same surface.
 */
const FORBIDDEN_EAGER_FILES = [
  'config/cards/index.ts',
  'config/cards/cardConfigRegistry.ts',
  'config/cards/cardConfigExports.ts',
  'config/dashboards/index.ts',
  'components/widgets/WidgetExportModal.tsx',
  'lib/widgets/codeGenerator.ts',
  'hooks/useCachedData.ts',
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

  it.each(FORBIDDEN_EAGER_FILES)('does not eagerly reach %s', (relPath) => {
    expect(
      graph.has(join(SRC_ROOT, relPath)),
      `${relPath} is eagerly reachable again: the config/cards registry must stay behind a lazy seam (issue #25883)`
    ).toBe(false)
  })

  it('pins the lazy seams that keep the config/cards registry out of the entry chunk', () => {
    // The three call sites whose eager imports carried the 220-config registry.
    const core = readFileSync(
      join(SRC_ROOT, 'components', 'cards', 'cardRegistry.core.ts'), 'utf-8')
    expect(core).not.toContain("from '../../config/cards'")
    expect(core).toContain("from './unifiedEntryConfigs'")

    const compliance = readFileSync(
      join(SRC_ROOT, 'components', 'cards', 'cardRegistry.compliance.ts'), 'utf-8')
    expect(compliance).not.toContain("from '../../config/cards'")
    expect(compliance).toContain("from './unifiedEntryConfigs'")

    const dashboardHooks = readFileSync(
      join(SRC_ROOT, 'lib', 'dashboards', 'dashboardHooks.ts'), 'utf-8')
    expect(dashboardHooks).toContain("from '../../config/cards/cardTypeKeys'")
  })

  it('pins the lazy seams that keep the config/dashboards registry out of the entry chunk', () => {
    // The three call sites whose eager imports carried the ~60 dashboard configs.
    const persistence = readFileSync(
      join(SRC_ROOT, 'components', 'dashboard', 'persistence.ts'), 'utf-8')
    expect(persistence).not.toContain("from '../../config/dashboards'")
    expect(persistence).toContain("from '../../config/dashboards/landingDefaults'")

    const clusters = readFileSync(
      join(SRC_ROOT, 'components', 'clusters', 'Clusters.tsx'), 'utf-8')
    expect(clusters).not.toContain("from '../../config/dashboards'")
    expect(clusters).toContain("from '../../config/dashboards/landingDefaults'")

    const prefetch = readFileSync(
      join(SRC_ROOT, 'lib', 'prefetchDashboard.ts'), 'utf-8')
    expect(prefetch).not.toContain("from '../config/dashboards/index'")
    expect(prefetch).toContain("import('../config/dashboards/index')")

    const banner = readFileSync(
      join(SRC_ROOT, 'components', 'dashboard', 'GettingStartedBanner.tsx'), 'utf-8')
    expect(banner).not.toContain("from '../../config/dashboards/index'")
    expect(banner).toContain("from '../../config/dashboards/dashboardCardCounts'")

    const sidebarRow = readFileSync(
      join(SRC_ROOT, 'components', 'layout', 'sidebar', 'SidebarNavItemRow.tsx'), 'utf-8')
    expect(sidebarRow).not.toContain("from '../../../config/dashboards/index'")
    expect(sidebarRow).toContain("from '../../../config/dashboards/dashboardCardCounts'")
  })

  it('pins the lazy seams that keep the widget-export modal out of the entry chunk', () => {
    // DashboardModals is the only eagerly reachable importer of the widget
    // export modal; its two sibling modals in the same file were already
    // safeLazy, and the static WidgetExportModal import carried the modal's
    // content tree plus lib/widgets' code-generator stack (~21 modules) into
    // app-routes. The other two importers (DashboardCustomizer's widgets
    // section, the settings widget section) sit in lazy chunks but their
    // static imports kept the module pinned in the eager graph's reach.
    const modals = readFileSync(
      join(SRC_ROOT, 'components', 'dashboard', 'DashboardModals.tsx'), 'utf-8')
    expect(modals).not.toContain("from '../widgets/WidgetExportModal'")
    expect(modals).toContain("import('../widgets/WidgetExportModal')")

    const customizer = readFileSync(
      join(SRC_ROOT, 'components', 'dashboard', 'customizer', 'DashboardCustomizer.tsx'), 'utf-8')
    expect(customizer).not.toContain("from '../../widgets/WidgetExportModal'")
    expect(customizer).toContain("import('../../widgets/WidgetExportModal')")

    const settings = readFileSync(
      join(SRC_ROOT, 'components', 'settings', 'sections', 'WidgetSettingsSection.tsx'), 'utf-8')
    expect(settings).not.toContain("from '../../widgets/WidgetExportModal'")
    expect(settings).toContain("import('../../widgets/WidgetExportModal')")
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

  it('pins the direct-import seams that keep the useCachedData barrel out of the entry chunk', () => {
    // The eager call sites whose barrel imports carried ~40 useCached* hooks
    // and the lib/demo generators into app-routes (issue #25883). Each now
    // imports the defining module instead of the re-exporting barrel.
    const expectSeam = (relPath: string, forbidden: string, required: string) => {
      const source = readFileSync(join(SRC_ROOT, ...relPath.split('/')), 'utf-8')
      expect(source, `${relPath} must not import the useCachedData barrel`).not.toContain(forbidden)
      expect(source, `${relPath} must import the defining module`).toContain(required)
    }

    expectSeam('components/cards/ClusterHealth.tsx',
      "from '../../hooks/useCachedData'", "from '../../hooks/useCachedGPU'")
    expectSeam('components/cards/ResourceUsage.tsx',
      "from '../../hooks/useCachedData'", "from '../../hooks/useCachedGPU'")
    expectSeam('components/cards/useHardwareHealthCard.ts',
      "from '../../hooks/useCachedData'", "from '../../hooks/useCachedGPU'")
    expectSeam('components/cards/DeploymentStatus.tsx',
      "from '../../hooks/useCachedData'", "from '../../hooks/useCachedData/coreResourceHooks'")
    expectSeam('components/cards/EventStream.tsx',
      "from '../../hooks/useCachedData'", "from '../../hooks/useCachedData/corePodHooks'")
    expectSeam('components/cards/PodIssues.tsx',
      "from '../../hooks/useCachedData'", "from '../../hooks/useCachedData/coreIssueHooks'")
    expectSeam('components/clusters/components/useNamespaceResources.ts',
      "from '../../../hooks/useCachedData'", "from '../../../hooks/useCachedK8sResources'")
    expectSeam('hooks/useUniversalStats.ts',
      "from './useCachedData'", "from './useCachedGPU'")
    expectSeam('lib/prefetchDashboard.ts',
      "from '../hooks/useCachedData'", "from '../hooks/useCachedData/fetchers'")
  })

  it('pins the seams that stop INEFFECTIVE_DYNAMIC_IMPORT around the card registry', () => {
    // The cardRegistry barrel is statically imported by the eager dashboard
    // modules (the intentional landing set), so any dynamic import() of the
    // barrel can never split a chunk - rolldown logs
    // INEFFECTIVE_DYNAMIC_IMPORT and keeps the module in the eager chunk.
    // The call sites that only need prefetchCardChunks,
    // registerDynamicCardType or getRegisteredCardTypes read the leaf module
    // (cardRegistry.dynamic) instead (issue #25883).
    const expectNoBarrelDynamicImport = (relPath: string, barrelSpecifier: string) => {
      const source = readFileSync(join(SRC_ROOT, ...relPath.split('/')), 'utf-8')
      expect(
        source,
        `${relPath} dynamically imports ${barrelSpecifier}: the barrel is already statically imported by the eager graph, so this import can never split a chunk (INEFFECTIVE_DYNAMIC_IMPORT, issue #25883)`
      ).not.toContain(`import(${barrelSpecifier})`)
    }

    expectNoBarrelDynamicImport('main.tsx', "'./components/cards/cardRegistry'")
    // useAppSideEffects still dynamic-imports the barrel for
    // prefetchDemoCardChunks (a list of 32 card modules that belongs with
    // the assembler), so the prefetchCardChunks call must read the leaf.
    const sideEffects = readFileSync(
      join(SRC_ROOT, 'hooks', 'useAppSideEffects.tsx'), 'utf-8')
    expect(sideEffects).toContain("import('../components/cards/cardRegistry.dynamic')")
    expect(sideEffects).toContain("m.prefetchCardChunks(DEFAULT_MAIN_CARD_TYPES)")
    expectNoBarrelDynamicImport('lib/prefetchDashboard.ts', "'../components/cards/cardRegistry'")
    const prefetch = readFileSync(
      join(SRC_ROOT, 'lib', 'prefetchDashboard.ts'), 'utf-8')
    expect(prefetch).toContain("import('../components/cards/cardRegistry.dynamic')")
    expectNoBarrelDynamicImport('pages/Welcome.tsx', "'../components/cards/cardRegistry'")
    const welcome = readFileSync(join(SRC_ROOT, 'pages', 'Welcome.tsx'), 'utf-8')
    expect(welcome).toContain("import('../components/cards/cardRegistry.dynamic')")
  })

  it('pins the seams that stop INEFFECTIVE_DYNAMIC_IMPORT on the unified chart renderers and pod tabs', () => {
    // DashboardGrid deep-imports UnifiedCard: the '../card' barrel
    // statically re-exports ChartVisualization, which UnifiedCard
    // safeLazy-imports to defer the chart renderers - a module that is both
    // statically and dynamically imported stays in the importing chunk
    // (issue #25883).
    const grid = readFileSync(
      join(SRC_ROOT, 'lib', 'unified', 'dashboard', 'DashboardGrid.tsx'), 'utf-8')
    expect(grid).not.toContain("from '../card'")
    expect(grid).toContain("from '../card/UnifiedCard'")

    // PodDrillDown safeLazy-imports the three pod tabs, so nothing in its
    // static graph may import the pod-drilldown barrel that statically
    // re-exports them: the deep imports below leave the barrel unreached
    // from the drilldown-k8s chunk (issue #25883).
    const expectNoPodBarrelImport = (relPath: string) => {
      const source = readFileSync(join(SRC_ROOT, ...relPath.split('/')), 'utf-8')
      expect(
        source,
        `${relPath} imports the pod-drilldown barrel, which statically re-exports the tabs PodDrillDown safeLazy-imports (INEFFECTIVE_DYNAMIC_IMPORT, issue #25883)`
      ).not.toMatch(/from '\.\.?\/pod-drilldown'/)
    }
    expectNoPodBarrelImport('components/drilldown/views/PodDrillDown.tsx')
    expectNoPodBarrelImport('components/drilldown/views/PodDrillDown.hooks.ts')
    expectNoPodBarrelImport('components/drilldown/views/PodDrillDown.tabs.tsx')
  })
})

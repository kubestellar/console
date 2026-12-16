/**
 * Pod drilldown lazy-tab chunk split (issue #25883).
 *
 * PodDrillDown safeLazy-imports its three tab components (PodLabelsTab,
 * PodRelatedTab, PodOutputTab) from their files, and the sibling section
 * wrappers (PodLogsSection, PodEventsSection, PodYamlSection) import
 * PodOutputTab directly. The pod-drilldown/index.ts barrel used to
 * value-re-export all three tabs as well; PodDrillDown itself imports
 * helpers/podCache/PodAiAnalysis from that barrel, so the re-exports pinned
 * the tab modules in the drilldown-k8s chunk and made their lazy imports
 * ineffective (rolldown warned INEFFECTIVE_DYNAMIC_IMPORT for each tab and
 * kept them static, loading them with the drilldown instead of on demand).
 *
 * Two changes keep the tabs on-demand, pinned here:
 *
 *  - the barrel no longer value-re-exports the tabs (type-only re-exports
 *    remain; they erase at compile time);
 *  - vite.config.ts claims the tab modules (plus the labels-tab helpers only
 *    the labels tab uses) under 'drilldown-pod-tabs', listed BEFORE the
 *    drilldown-k8s rule whose /pod-drilldown/ folder needle would otherwise
 *    pin them back into the shared chunk (first match wins).
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'

const webRoot = resolve(__dirname, '..')
const viteConfig = readFileSync(resolve(__dirname, '../../vite.config.ts'), 'utf-8')
const barrel = readFileSync(
  resolve(__dirname, '../components/drilldown/views/pod-drilldown/index.ts'), 'utf-8')
const drillDown = readFileSync(
  resolve(__dirname, '../components/drilldown/views/PodDrillDown.tsx'), 'utf-8')

function ruleNeedles(chunkName: string): string[] {
  const m = viteConfig.match(new RegExp(`\\['${chunkName}', \\[([^\\]]*)\\]\\]`))
  expect(m, `manualChunks rule '${chunkName}' must exist in vite.config.ts`).toBeTruthy()
  return [...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1])
}

describe('pod drilldown lazy-tab chunk split', () => {
  it('keeps the barrel free of tab value re-exports', () => {
    expect(barrel).not.toMatch(/^export\s+\{[^}]*\bPodLabelsTab\b/m)
    expect(barrel).not.toMatch(/^export\s+\{[^}]*\bPodRelatedTab\b/m)
    expect(barrel).not.toMatch(/^export\s+\{[^}]*\bPodOutputTab\b/m)
  })

  it('lazy-imports each tab from its own file', () => {
    expect(drillDown).toContain("import('./pod-drilldown/PodLabelsTab')")
    expect(drillDown).toContain("import('./pod-drilldown/PodRelatedTab')")
    expect(drillDown).toContain("import('./pod-drilldown/PodOutputTab')")
  })

  it('claims the tab modules under drilldown-pod-tabs', () => {
    const needles = ruleNeedles('drilldown-pod-tabs')
    for (const file of ['PodLabelsTab', 'PodRelatedTab', 'PodOutputTab']) {
      expect(
        needles.some((n) => n.endsWith(`/${file}`)),
        `drilldown-pod-tabs must claim ${file}`,
      ).toBe(true)
    }
  })

  it('lists drilldown-pod-tabs before the drilldown-k8s folder catch-all', () => {
    // First match wins: the k8s rule's /pod-drilldown/ needle matches every
    // file in the folder, so the tabs rule must come first to take effect.
    const tabsIdx = viteConfig.indexOf("['drilldown-pod-tabs'")
    const k8sIdx = viteConfig.indexOf("['drilldown-k8s'")
    expect(tabsIdx).toBeGreaterThan(-1)
    expect(k8sIdx).toBeGreaterThan(tabsIdx)
  })

  it('keeps the helpers PodDrillDown imports from the barrel exported', () => {
    // The barrel still serves PodDrillDown's eager imports; if one of these
    // lost its re-export the file would break the build, but pin the surface
    // so a refactor cannot quietly reintroduce a tab value re-export under a
    // different name grouping.
    for (const name of [
      'getIssueSeverity', 'PodAiAnalysis', 'PodDeleteSection', 'setPodCache',
      'getPodCache', 'cleanupPodCache', 'RAPID_REOPEN_THRESHOLD_MS',
      'UNHEALTHY_STATUSES', 'getPodDiagnosis', 'filterPodIssuesForDiagnosis',
    ]) {
      expect(barrel, `barrel must keep exporting ${name}`).toMatch(
        new RegExp(`^export\\s+\\{[^}]*\\b${name}\\b`, 'm'),
      )
    }
  })
})

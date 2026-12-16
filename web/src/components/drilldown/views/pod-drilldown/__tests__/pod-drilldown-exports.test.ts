/**
 * Pod DrillDown Sub-module Export Tests
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

describe('pod-drilldown module exports', () => {
  it('exports from index', async () => {
    const mod = await import('../index')
    expect(mod).toBeDefined()
  })

  it('exports types', async () => {
    const mod = await import('../types')
    expect(mod).toBeDefined()
  })

  it('exports helpers', async () => {
    const mod = await import('../helpers')
    expect(mod).toBeDefined()
  })

  it('exports podCache', async () => {
    const mod = await import('../podCache')
    expect(mod).toBeDefined()
  })

  it('exports PodAiAnalysis', async () => {
    const mod = await import('../PodAiAnalysis')
    expect(mod).toBeDefined()
  })

  it('exports PodDeleteSection', async () => {
    const mod = await import('../PodDeleteSection')
    expect(mod).toBeDefined()
  })

  it('exports PodLabelsTab', async () => {
    const mod = await import('../PodLabelsTab')
    expect(mod).toBeDefined()
  })

  it('exports PodOutputTab', async () => {
    const mod = await import('../PodOutputTab')
    expect(mod).toBeDefined()
  })

  it('exports PodRelatedTab', async () => {
    const mod = await import('../PodRelatedTab')
    expect(mod).toBeDefined()
  })

  // Chunking contract (issue #25883): PodDrillDown safeLazy-imports the
  // three tab components directly from their files, so the barrel must not
  // re-export them as values. A value re-export here is eagerly pulled in
  // by PodDrillDown's own imports of helpers/podCache/PodAiAnalysis from
  // the barrel, which pins the tab modules in the drilldown-k8s chunk and
  // makes their lazy imports ineffective (rolldown INEFFECTIVE_DYNAMIC_IMPORT).
  // Type-only re-exports are fine: they erase at compile time.
  it('does not value-re-export the lazy tab components from the barrel', () => {
    const barrel = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '..', 'index.ts'),
      'utf-8',
    )
    expect(barrel).not.toMatch(/^export\s+\{[^}]*\bPodLabelsTab\b/m)
    expect(barrel).not.toMatch(/^export\s+\{[^}]*\bPodRelatedTab\b/m)
    expect(barrel).not.toMatch(/^export\s+\{[^}]*\bPodOutputTab\b/m)
  })

  it('keeps the lazy tab imports in PodDrillDown pointed at the tab files', () => {
    const drillDown = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'PodDrillDown.tsx'),
      'utf-8',
    )
    expect(drillDown).toContain("import('./pod-drilldown/PodLabelsTab')")
    expect(drillDown).toContain("import('./pod-drilldown/PodRelatedTab')")
    expect(drillDown).toContain("import('./pod-drilldown/PodOutputTab')")
  })
})

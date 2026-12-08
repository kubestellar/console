/**
 * Guards the aria-label translation keys added by the role=button labelling
 * pass (#25511) against the English bundle.
 *
 * The component tests mock `t` as an identity function, so a key that is
 * missing from web/src/locales/en/cards.json renders its own dotted path in
 * production (i18next returns the key when no translation exists) — the exact
 * screen-reader gap the labelling pass was meant to close — while every test
 * stays green. That happened to `jaegerStatus.viewCollectorAria`,
 * `stockMarketTicker.toggleStockAria`, and `resourceCapacity.viewTotalsAria`:
 * each component referenced a section the bundle never carried, and the
 * aria-label rendered the raw key.
 *
 * This test resolves every namespace-prefixed `t('cards:...')` call site in
 * the labelled components against the real English bundle, including
 * i18next's plural resolution (`key_one` / `key_other` for calls that pass
 * `{ count }`), and fails when any referenced key has no entry. It reads the
 * component sources instead of importing them, so it runs without a DOM and
 * catches every file in one place.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import enCards from '../../../locales/en/cards.json'

const CARDS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Components labelled with t()-based aria-labels in #25511. */
const LABELLED_CARD_FILES = [
  'AppStatus.tsx',
  'GPUInventory.tsx',
  'HelmReleaseStatus.tsx',
  'KubecostOverview.tsx',
  'NamespaceEvents.tsx',
  'NamespaceRBAC.sections.tsx',
  'OPAPoliciesTable.tsx',
  'ResourceCapacity.tsx',
  'UserManagementList.tsx',
  join('buildpacks-status', 'BuildpacksStatus.tsx'),
  join('console-missions', 'RootCauseAnalyzer.tsx'),
  join('github-activity', 'GitHubActivityParts.tsx'),
  join('jaeger_status', 'index.tsx'),
  join('opa', 'ClusterOPAModal.tabs.tsx'),
  join('stock-market-ticker', 'StockMarketTickerParts.tsx'),
  join('workload-monitor', 'WorkloadMonitorList.tsx'),
  join('workload-monitor', 'WorkloadMonitorTree.tsx'),
]

const T_CALL = /\bt\(\s*['`](cards:[a-zA-Z0-9_.]+)['`]/g

/** Resolve a dotted key against a bundle; null when absent. */
function resolve(bundle: Record<string, unknown>, key: string): unknown {
  let cur: unknown = bundle
  for (const part of key.split('.')) {
    if (cur && typeof cur === 'object' && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part]
    } else {
      return null
    }
  }
  return cur
}

/**
 * i18next plural resolution: t('a.b', { count }) looks up `a.b_one` /
 * `a.b_other` when `a.b` itself is absent. A key passes when it resolves
 * directly or has a plural sibling in its parent object.
 */
function keyResolves(bundle: Record<string, unknown>, key: string): boolean {
  if (resolve(bundle, key) !== null) return true
  const parts = key.split('.')
  const leaf = parts[parts.length - 1]
  const parent = resolve(bundle, parts.slice(0, -1).join('.'))
  if (parent && typeof parent === 'object') {
    const siblings = parent as Record<string, unknown>
    return leaf + '_one' in siblings || leaf + '_other' in siblings
  }
  return false
}

describe('aria-label i18n keys', () => {
  it('every cards: key used by the labelled components resolves in the en cards bundle', () => {
    const missing: string[] = []
    for (const rel of LABELLED_CARD_FILES) {
      const src = readFileSync(join(CARDS_DIR, rel), 'utf-8')
      for (const match of src.matchAll(T_CALL)) {
        const key = match[1]
        if (!keyResolves(enCards, key.slice('cards:'.length))) {
          missing.push(`${rel}: ${key}`)
        }
      }
    }
    expect(missing).toEqual([])
  })

  it('LABELLED_CARD_FILES names files that exist (guards the file list itself)', () => {
    for (const rel of LABELLED_CARD_FILES) {
      expect(() => readFileSync(join(CARDS_DIR, rel), 'utf-8')).not.toThrow()
    }
  })
})

/**
 * Guards the kagent cards' translation keys against the English bundle.
 *
 * The kagent suite's tests mock `t` as an identity function, so a key that
 * is missing from web/src/locales/en/cards.json renders its own dotted path
 * in production (i18next returns the key when no translation exists) while
 * every test stays green. That happened to `kagent.overview`: the card
 * header called t('kagent.overview') with a `|| 'Overview'` fallback that
 * never fires, because t() returns the truthy key string itself.
 *
 * This test resolves every `t('kagent...')` call site in the kagent card
 * components against the real English bundle, including i18next's plural
 * resolution (`key_one` / `key_other` for calls that pass `{ count }`),
 * and fails when any referenced key has no entry. It reads the component
 * sources instead of importing them, so it runs without a DOM and catches
 * every file in one place.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import enCards from '../../../locales/en/cards.json'

const CARDS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')
const LOCALES_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'locales',
)

/** Component files whose t() calls read the 'cards' namespace. */
const KAGENT_CARD_FILES = [
  'KagentAgentListCard.tsx',
  'KagentStatusCard.tsx',
  join('kagent', 'KagentAgentDiscovery.tsx'),
  join('kagent', 'KagentAgentFleet.tsx'),
  join('kagent', 'KagentLifecycleState.tsx'),
  join('kagent', 'KagentModelProviders.tsx'),
  join('kagent', 'KagentSecurity.tsx'),
  join('kagent', 'KagentToolRegistry.tsx'),
  join('kagent', 'KagentTopology.tsx'),
]

const t_CALL = /\bt\(\s*['`]([a-zA-Z0-9_.]+)['`]/g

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

function readComponent(rel: string): string {
  return readFileSync(join(CARDS_DIR, rel), 'utf-8')
}

describe('kagent card i18n keys', () => {
  it('every t() key used by the kagent cards resolves in the en cards bundle', () => {
    const missing: string[] = []
    for (const rel of KAGENT_CARD_FILES) {
      const src = readComponent(rel)
      for (const match of src.matchAll(t_CALL)) {
        const key = match[1]
        if (!key.startsWith('kagent')) continue
        if (!keyResolves(enCards, key)) {
          missing.push(`${rel}: ${key}`)
        }
      }
    }
    expect(missing).toEqual([])
  })

  it('the en cards bundle is loadable and contains the kagent key tree', () => {
    expect(enCards).toBeTruthy()
    expect(resolve(enCards, 'kagent')).toBeTruthy()
  })

  it('KAGENT_CARD_FILES names files that exist (guards the file list itself)', () => {
    for (const rel of KAGENT_CARD_FILES) {
      expect(() => readComponent(rel)).not.toThrow()
    }
  })
})

describe('locale directory sanity', () => {
  it('every locale directory carries a cards.json', () => {
    const locales = readdirSync(LOCALES_DIR).filter(
      (name) => statSync(join(LOCALES_DIR, name)).isDirectory(),
    )
    expect(locales.length).toBeGreaterThanOrEqual(9)
    for (const locale of locales) {
      expect(() =>
        readFileSync(join(LOCALES_DIR, locale, 'cards.json'), 'utf-8'),
      ).not.toThrow()
    }
  })
})

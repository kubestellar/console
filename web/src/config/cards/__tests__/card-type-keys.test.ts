/**
 * Card type keys drift guard (issue #25883).
 *
 * UNIFIED_CARD_TYPE_KEYS exists so eager consumers (dashboardHooks'
 * hasUnifiedConfig) can answer "is this a unified card type?" without
 * importing the full config registry, which would pull all ~220 config
 * modules into the entry chunk. The list is a copy of CARD_CONFIGS' keys,
 * so this suite fails the moment the two drift, in either direction:
 * a config registered without a key silently loses its unified-card
 * status in the eager path, and a stale key keeps dead types valid.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve, dirname, join } from 'path'

import { CARD_CONFIGS } from '../cardConfigRegistry'
import { UNIFIED_CARD_TYPE_KEYS, hasUnifiedCardType } from '../cardTypeKeys'

describe('UNIFIED_CARD_TYPE_KEYS', () => {
  it('matches the CARD_CONFIGS registry keys exactly, in order', () => {
    const registryKeys = Object.keys(CARD_CONFIGS)
    expect([...UNIFIED_CARD_TYPE_KEYS]).toEqual(registryKeys)
  })

  it('hasUnifiedCardType agrees with hasOwnProperty on the registry', () => {
    for (const key of Object.keys(CARD_CONFIGS)) {
      expect(hasUnifiedCardType(key)).toBe(true)
    }
    for (const key of ['toString', 'constructor', '__proto__', 'does_not_exist']) {
      expect(hasUnifiedCardType(key)).toBe(false)
    }
  })

  it('is a plain string list with no config imports', () => {
    // The keys module must stay lightweight: if someone adds a config import
    // (or any non-relative import) back into it, the eager graph regains the
    // registry. Read the source and pin its import surface to types only.
    const source = readFileSync(
      join(resolve(dirname(__dirname), '..'), 'cardTypeKeys.ts'), 'utf-8')
    const valueImports = source.match(/^import\s+(?!type)[^;]+from/gm) ?? []
    expect(valueImports, 'cardTypeKeys.ts must not import values (only types)').toEqual([])
  })
})

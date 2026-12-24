/**
 * Tests for lib/themes/storage.ts
 *
 * Covers getCustomThemes, addCustomTheme, and removeCustomTheme using
 * jsdom localStorage (auto-cleared between tests via beforeEach).
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { getCustomThemes, addCustomTheme, removeCustomTheme } from '../storage'
import type { Theme } from '../types'

const STORAGE_KEY = 'kc-custom-themes'

function makeTheme(id: string, name: string = id): Theme {
  return {
    id,
    name,
    description: `${name} theme`,
    dark: true,
    colors: {
      background: '0 0% 4%',
      foreground: '0 0% 100%',
      card: '222 47% 8%',
      cardForeground: '0 0% 100%',
      primary: '210 100% 50%',
      primaryForeground: '0 0% 100%',
      secondary: '220 13% 18%',
      secondaryForeground: '0 0% 80%',
      muted: '220 13% 12%',
      mutedForeground: '0 0% 55%',
      accent: '200 100% 50%',
      accentForeground: '0 0% 100%',
      destructive: '0 72% 51%',
      destructiveForeground: '0 0% 100%',
      border: '220 13% 20%',
      input: '220 13% 18%',
      ring: '210 100% 50%',
      brandPrimary: '#3B82F6',
      brandSecondary: '#06B6D4',
      brandTertiary: '#8B5CF6',
      success: '#22C55E',
      warning: '#F59E0B',
      error: '#EF4444',
      info: '#3B82F6',
      glassBackground: 'rgba(255,255,255,0.05)',
      glassBorder: 'rgba(255,255,255,0.1)',
      glassShadow: 'rgba(0,0,0,0.3)',
      scrollbarThumb: '#374151',
      scrollbarThumbHover: '#4B5563',
      chartColors: ['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#06B6D4', '#EC4899', '#14B8A6'],
    },
    font: {
      family: 'Inter, sans-serif',
      monoFamily: 'JetBrains Mono, monospace',
      weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
    },
  }
}

describe('getCustomThemes', () => {
  beforeEach(() => localStorage.clear())

  it('returns empty array when no custom themes stored', () => {
    expect(getCustomThemes()).toEqual([])
  })

  it('returns stored themes', () => {
    const theme = makeTheme('my-theme')
    localStorage.setItem(STORAGE_KEY, JSON.stringify([theme]))
    expect(getCustomThemes()).toHaveLength(1)
    expect(getCustomThemes()[0].id).toBe('my-theme')
  })

  it('returns empty array when stored JSON is invalid', () => {
    localStorage.setItem(STORAGE_KEY, 'not-valid-json{{')
    expect(getCustomThemes()).toEqual([])
  })

  it('returns empty array when stored value is null', () => {
    localStorage.removeItem(STORAGE_KEY)
    expect(getCustomThemes()).toEqual([])
  })
})

describe('addCustomTheme', () => {
  beforeEach(() => localStorage.clear())

  it('persists a new theme', () => {
    const theme = makeTheme('custom-a')
    addCustomTheme(theme)
    expect(getCustomThemes()).toHaveLength(1)
    expect(getCustomThemes()[0].id).toBe('custom-a')
  })

  it('appends to existing themes', () => {
    addCustomTheme(makeTheme('first'))
    addCustomTheme(makeTheme('second'))
    const themes = getCustomThemes()
    expect(themes).toHaveLength(2)
    expect(themes.map(t => t.id)).toContain('first')
    expect(themes.map(t => t.id)).toContain('second')
  })

  it('replaces existing theme with same id', () => {
    addCustomTheme(makeTheme('dup', 'Original'))
    addCustomTheme(makeTheme('dup', 'Updated'))
    const themes = getCustomThemes()
    expect(themes).toHaveLength(1)
    expect(themes[0].name).toBe('Updated')
  })

  it('writes to localStorage with the correct key', () => {
    addCustomTheme(makeTheme('write-check'))
    const raw = localStorage.getItem(STORAGE_KEY)
    expect(raw).not.toBeNull()
    expect(raw).toContain('write-check')
  })
})

describe('removeCustomTheme', () => {
  beforeEach(() => localStorage.clear())

  it('removes theme with matching id', () => {
    addCustomTheme(makeTheme('remove-me'))
    removeCustomTheme('remove-me')
    expect(getCustomThemes()).toHaveLength(0)
  })

  it('keeps other themes when removing one', () => {
    addCustomTheme(makeTheme('keep'))
    addCustomTheme(makeTheme('remove'))
    removeCustomTheme('remove')
    const themes = getCustomThemes()
    expect(themes).toHaveLength(1)
    expect(themes[0].id).toBe('keep')
  })

  it('is a no-op when id does not exist', () => {
    addCustomTheme(makeTheme('stays'))
    removeCustomTheme('nonexistent')
    expect(getCustomThemes()).toHaveLength(1)
    expect(getCustomThemes()[0].id).toBe('stays')
  })

  it('handles removal when storage is empty', () => {
    expect(() => removeCustomTheme('ghost')).not.toThrow()
    expect(getCustomThemes()).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// Storage-denied regression arms (#26390, repaired in #26443): localStorage
// throws in private / incognito mode, on quota exceeded, and in sandboxed
// iframes. Saving a custom theme must not crash on quota — the theme keeps
// working in-memory for the session (best-effort persistence).
//
// NOTE on the technique: these arms must deny the localStorage the suite
// actually uses. src/test/setup.ts REPLACES window.localStorage with a
// plain-object mock whose getItem/setItem/removeItem are own properties, so
// spying on Storage.prototype never intercepts it (the mock does not inherit
// from Storage.prototype). The original #26398 arms used that spy, so the
// denial never happened and the assertions passed vacuously — the very gap
// issue #26443 was filed on. These arms swap window.localStorage itself for
// a throwing stand-in (the approach migrateStorageKey.test.ts landed for
// #26419) and restore the setup.ts mock afterwards.
// ---------------------------------------------------------------------------

/**
 * Install `standIn` as window.localStorage. A full (configurable) descriptor
 * is preferred; if the current own property happens to be non-configurable,
 * a plain value swap on a writable property is still permitted.
 */
function installLocalStorage(standIn: unknown): void {
  try {
    Object.defineProperty(window, 'localStorage', { value: standIn, configurable: true })
  } catch {
    Object.defineProperty(window, 'localStorage', { value: standIn })
  }
}

/**
 * Replace window.localStorage for the duration of the callback, restoring
 * the setup.ts mock afterwards.
 */
function withLocalStorage<T>(standIn: unknown, fn: () => T): T {
  const real = window.localStorage
  installLocalStorage(standIn)
  try {
    return fn()
  } finally {
    installLocalStorage(real)
  }
}

/**
 * A Storage stand-in whose writes throw (the quota-exceeded /
 * read-only-storage shape). Reads are backed by `store` so a seeded theme
 * survives into the denied window.
 */
function readAllowedWriteDeniedStorage(store: Record<string, string>): {
  storage: Record<string, unknown>
  writeAttempts: () => number
} {
  let writesDenied = 0
  const denyWrite = (): never => {
    writesDenied++
    throw new DOMException('QuotaExceededError')
  }
  return {
    storage: {
      getItem: (key: string) => store[key] ?? null,
      setItem: denyWrite,
      removeItem: denyWrite,
      clear: () => { Object.keys(store).forEach(k => delete store[k]) },
      key: (index: number) => Object.keys(store)[index] ?? null,
      get length() { return Object.keys(store).length },
    },
    writeAttempts: () => writesDenied,
  }
}

describe('storage.ts under storage denial (#26390, #26443)', () => {
  beforeEach(() => localStorage.clear())

  it('addCustomTheme does not throw when setItem throws', () => {
    const denied = readAllowedWriteDeniedStorage({})
    let writeAttempts = 0
    expect(() => withLocalStorage(denied.storage, () => {
      addCustomTheme(makeTheme('quota-theme'))
      writeAttempts = denied.writeAttempts()
    })).not.toThrow()
    // The denial really happened: the write path was exercised and refused.
    expect(writeAttempts).toBeGreaterThan(0)
  })

  it('removeCustomTheme does not throw when setItem throws', () => {
    addCustomTheme(makeTheme('existing'))

    const denied = readAllowedWriteDeniedStorage({
      [STORAGE_KEY]: JSON.stringify([makeTheme('existing')]),
    })
    let writeAttempts = 0
    expect(() => withLocalStorage(denied.storage, () => {
      removeCustomTheme('existing')
      writeAttempts = denied.writeAttempts()
    })).not.toThrow()
    expect(writeAttempts).toBeGreaterThan(0)
  })

  it('getCustomThemes does not throw when the read is denied', () => {
    let readThrew = false
    const fullyDenied = {
      getItem: (): never => { readThrew = true; throw new DOMException('SecurityError') },
      setItem: (): never => { throw new DOMException('QuotaExceededError') },
      removeItem: (): never => { throw new DOMException('QuotaExceededError') },
      clear: () => {},
      key: () => null,
      get length() { return 0 },
    }
    let result: Theme[] | undefined
    expect(() => withLocalStorage(fullyDenied, () => {
      result = getCustomThemes()
    })).not.toThrow()
    expect(readThrew).toBe(true)
    expect(result).toEqual([])
  })
})

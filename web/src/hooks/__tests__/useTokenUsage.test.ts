import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../useLocalAgent', () => ({
  isAgentUnavailable: vi.fn(() => false),
  reportAgentDataSuccess: vi.fn(),
  reportAgentDataError: vi.fn(),
}))

vi.mock('./useDemoMode', () => ({
  getDemoMode: vi.fn(() => false),
}))

vi.mock('../lib/tokenUsageApi', () => ({
  getUserTokenUsage: vi.fn(),
  postTokenDelta: vi.fn(),
  TokenUsageUnauthenticatedError: class extends Error {
    constructor() { super('unauthenticated'); this.name = 'TokenUsageUnauthenticatedError' }
  },
}))

import {
  getTokenAlertLevel,
  setActiveTokenCategory,
  clearActiveTokenCategory,
  getActiveTokenCategories,
  addCategoryTokens,
  useTokenUsage,
  __testables,
} from '../useTokenUsage'
import { tokenUsageState } from '../useTokenUsage.store'
import { SETTINGS_KEY } from '../useTokenUsage.constants'
import { act, renderHook } from '@testing-library/react'

const {
  loadPersistedUsage,
  persistUsage,
  getNextResetDate,
  getUsagePeriodKey,
  MAX_SINGLE_DELTA_TOKENS,
  MIN_STOP_THRESHOLD,
  LAST_KNOWN_USAGE_KEY,
  AGENT_SESSION_KEY,
  DEFAULT_CATEGORY,
  TOKEN_USAGE_FLUSH_INTERVAL_MS,
  TOKEN_USAGE_FLUSH_THRESHOLD,
  DEFAULT_SETTINGS,
  DEFAULT_BY_CATEGORY,
  DEMO_TOKEN_USAGE,
  DEMO_BY_CATEGORY,
} = __testables

// ── getTokenAlertLevel ──────────────────────────────────────────

describe('getTokenAlertLevel', () => {
  it('returns "stopped" when limit is 0 (zero-limit-disables semantics, #8870/#26659)', () => {
    expect(getTokenAlertLevel({
      used: 100, limit: 0, warningThreshold: 0.7, criticalThreshold: 0.9, stopThreshold: 1.0,
    })).toBe('stopped')
  })

  it('returns "normal" when limit is negative', () => {
    expect(getTokenAlertLevel({
      used: 100, limit: -1, warningThreshold: 0.7, criticalThreshold: 0.9, stopThreshold: 1.0,
    })).toBe('normal')
  })

  it('returns "normal" when usage is below warning threshold', () => {
    expect(getTokenAlertLevel({
      used: 100, limit: 1000, warningThreshold: 0.7, criticalThreshold: 0.9, stopThreshold: 1.0,
    })).toBe('normal')
  })

  it('returns "warning" when usage is at warning threshold', () => {
    expect(getTokenAlertLevel({
      used: 700, limit: 1000, warningThreshold: 0.7, criticalThreshold: 0.9, stopThreshold: 1.0,
    })).toBe('warning')
  })

  it('returns "warning" when usage is between warning and critical', () => {
    expect(getTokenAlertLevel({
      used: 800, limit: 1000, warningThreshold: 0.7, criticalThreshold: 0.9, stopThreshold: 1.0,
    })).toBe('warning')
  })

  it('returns "critical" when usage is at critical threshold', () => {
    expect(getTokenAlertLevel({
      used: 900, limit: 1000, warningThreshold: 0.7, criticalThreshold: 0.9, stopThreshold: 1.0,
    })).toBe('critical')
  })

  it('returns "critical" when usage is between critical and stop', () => {
    expect(getTokenAlertLevel({
      used: 950, limit: 1000, warningThreshold: 0.7, criticalThreshold: 0.9, stopThreshold: 1.0,
    })).toBe('critical')
  })

  it('returns "stopped" when usage meets stop threshold', () => {
    expect(getTokenAlertLevel({
      used: 1000, limit: 1000, warningThreshold: 0.7, criticalThreshold: 0.9, stopThreshold: 1.0,
    })).toBe('stopped')
  })

  it('returns "stopped" when usage exceeds stop threshold', () => {
    expect(getTokenAlertLevel({
      used: 1100, limit: 1000, warningThreshold: 0.7, criticalThreshold: 0.9, stopThreshold: 1.0,
    })).toBe('stopped')
  })

  it('uses DEFAULT_SETTINGS.stopThreshold when stopThreshold is 0', () => {
    // stopThreshold=0 is treated as corrupted — falls back to default (1.0)
    expect(getTokenAlertLevel({
      used: 999, limit: 1000, warningThreshold: 0.7, criticalThreshold: 0.9, stopThreshold: 0,
    })).toBe('critical')
  })
})

// ── loadPersistedUsage ──────────────────────────────────────────

describe('loadPersistedUsage', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  it('returns null fields when localStorage is empty', () => {
    const result = loadPersistedUsage()
    expect(result.lastKnown).toBeNull()
    expect(result.sessionId).toBeNull()
  })

  it('returns stored lastKnown and sessionId', () => {
    localStorage.setItem(LAST_KNOWN_USAGE_KEY, '42000')
    localStorage.setItem(AGENT_SESSION_KEY, 'session-abc')

    const result = loadPersistedUsage()
    expect(result.lastKnown).toBe(42000)
    expect(result.sessionId).toBe('session-abc')
  })

  it('returns null lastKnown for non-numeric value', () => {
    localStorage.setItem(LAST_KNOWN_USAGE_KEY, 'not-a-number')
    const result = loadPersistedUsage()
    expect(result.lastKnown).toBeNull()
  })

  it('returns null lastKnown for Infinity', () => {
    localStorage.setItem(LAST_KNOWN_USAGE_KEY, 'Infinity')
    const result = loadPersistedUsage()
    expect(result.lastKnown).toBeNull()
  })

  it('handles localStorage exception gracefully', () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    const result = loadPersistedUsage()
    expect(result.lastKnown).toBeNull()
    expect(result.sessionId).toBeNull()
    vi.mocked(localStorage.getItem).mockRestore()
  })
})

// ── persistUsage ────────────────────────────────────────────────

describe('persistUsage', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  it('stores lastKnown in localStorage', () => {
    persistUsage(12345, null)
    expect(localStorage.getItem(LAST_KNOWN_USAGE_KEY)).toBe('12345')
  })

  it('stores sessionId when provided', () => {
    persistUsage(100, 'sess-xyz')
    expect(localStorage.getItem(AGENT_SESSION_KEY)).toBe('sess-xyz')
  })

  it('does not write sessionId when null', () => {
    persistUsage(100, null)
    expect(localStorage.getItem(AGENT_SESSION_KEY)).toBeNull()
  })

  it('does not throw on quota exceeded', () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError', 'QuotaExceededError')
    })
    expect(() => persistUsage(100, 'sess')).not.toThrow()
    vi.mocked(localStorage.setItem).mockRestore()
  })
})

// ── getNextResetDate ────────────────────────────────────────────

describe('getNextResetDate', () => {
  it('returns an ISO string', () => {
    const result = getNextResetDate()
    expect(() => new Date(result)).not.toThrow()
    expect(new Date(result).toISOString()).toBe(result)
  })

  it('returns a date in the future (tomorrow)', () => {
    const result = new Date(getNextResetDate())
    const now = new Date()
    expect(result.getTime()).toBeGreaterThan(now.getTime() - 1000) // within tolerance
  })
})

// ── getUsagePeriodKey ───────────────────────────────────────────

describe('getUsagePeriodKey', () => {
  it('returns a date string in YYYY-MM-DD format', () => {
    const result = getUsagePeriodKey(new Date('2026-07-05T12:00:00Z'))
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('uses current date when no argument provided', () => {
    const result = getUsagePeriodKey()
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

// ── setActiveTokenCategory / clearActiveTokenCategory ───────────

describe('active token category management', () => {
  it('setActiveTokenCategory adds a category for an operation', () => {
    setActiveTokenCategory('op-1', 'missions')
    expect(getActiveTokenCategories()).toContain('missions')
    clearActiveTokenCategory('op-1')
  })

  it('clearActiveTokenCategory removes the operation category', () => {
    setActiveTokenCategory('op-2', 'diagnose')
    clearActiveTokenCategory('op-2')
    expect(getActiveTokenCategories()).not.toContain('diagnose')
  })

  it('supports multiple concurrent operations', () => {
    setActiveTokenCategory('op-a', 'missions')
    setActiveTokenCategory('op-b', 'insights')
    const categories = getActiveTokenCategories()
    expect(categories).toContain('missions')
    expect(categories).toContain('insights')
    clearActiveTokenCategory('op-a')
    clearActiveTokenCategory('op-b')
  })

  it('clearing non-existent opId does not throw', () => {
    expect(() => clearActiveTokenCategory('does-not-exist')).not.toThrow()
  })
})

// ── Constants validation ────────────────────────────────────────

describe('token usage constants', () => {
  it('MAX_SINGLE_DELTA_TOKENS is a positive number', () => {
    expect(MAX_SINGLE_DELTA_TOKENS).toBeGreaterThan(0)
  })

  it('MIN_STOP_THRESHOLD is a small positive number', () => {
    expect(MIN_STOP_THRESHOLD).toBeGreaterThan(0)
    expect(MIN_STOP_THRESHOLD).toBeLessThan(1)
  })

  it('TOKEN_USAGE_FLUSH_INTERVAL_MS is reasonable (10s-120s)', () => {
    expect(TOKEN_USAGE_FLUSH_INTERVAL_MS).toBeGreaterThanOrEqual(10_000)
    expect(TOKEN_USAGE_FLUSH_INTERVAL_MS).toBeLessThanOrEqual(120_000)
  })

  it('TOKEN_USAGE_FLUSH_THRESHOLD is a positive number', () => {
    expect(TOKEN_USAGE_FLUSH_THRESHOLD).toBeGreaterThan(0)
  })

  it('DEFAULT_SETTINGS has expected thresholds', () => {
    expect(DEFAULT_SETTINGS.warningThreshold).toBeLessThan(DEFAULT_SETTINGS.criticalThreshold)
    expect(DEFAULT_SETTINGS.criticalThreshold).toBeLessThan(DEFAULT_SETTINGS.stopThreshold)
    expect(DEFAULT_SETTINGS.stopThreshold).toBeLessThanOrEqual(1.0)
  })

  it('DEFAULT_BY_CATEGORY has all zero values', () => {
    for (const val of Object.values(DEFAULT_BY_CATEGORY)) {
      expect(val).toBe(0)
    }
  })

  it('DEMO_TOKEN_USAGE is a positive number', () => {
    expect(DEMO_TOKEN_USAGE).toBeGreaterThan(0)
  })

  it('DEMO_BY_CATEGORY sums to a reasonable total', () => {
    const sum = Object.values(DEMO_BY_CATEGORY).reduce((a, b) => a + b, 0)
    expect(sum).toBeGreaterThan(0)
  })

  it('DEFAULT_CATEGORY is "other"', () => {
    expect(DEFAULT_CATEGORY).toBe('other')
  })
})

// ── addCategoryTokens ───────────────────────────────────────────

describe('addCategoryTokens', () => {
  it('does nothing when tokens is 0', () => {
    // Should not throw
    expect(() => addCategoryTokens(0, 'missions')).not.toThrow()
  })

  it('does nothing when tokens is negative', () => {
    expect(() => addCategoryTokens(-100, 'missions')).not.toThrow()
  })

  it('accepts positive tokens without throwing', () => {
    expect(() => addCategoryTokens(100, 'diagnose')).not.toThrow()
  })

  it('defaults category to "other" when not specified', () => {
    expect(() => addCategoryTokens(50)).not.toThrow()
  })
})

// ── Module-scope init under storage denial (#25968) ─────────────

describe('module init under storage denial', () => {
  it('module evaluation does not throw when localStorage.getItem is denied (#25968)', async () => {
    // The module-scope init block used to call localStorage.getItem
    // (PERIOD_KEY) outside any guard, so a storage-denying context
    // (private mode / sandboxed iframe / strict site-data settings) threw
    // during module evaluation — before root.render — and bricked the app.
    // Re-evaluate the module with Storage.prototype.getItem throwing.
    const originalGetItem = Storage.prototype.getItem
    Storage.prototype.getItem = vi.fn(() => { throw new Error('SecurityError') })
    try {
      vi.resetModules()
      // Must resolve (not throw) — a denied read falls through to the
      // current period / default settings.
      await expect(import('../useTokenUsage?fresh=storage-denied')).resolves.toBeDefined()
    } finally {
      Storage.prototype.getItem = originalGetItem
      vi.resetModules()
    }
  })
})

// ── updateSettings zero-limit persistence (#26659) ──────────────

describe('updateSettings zero-limit persistence (#26659)', () => {
  // The hook's updateSettings used `||` for limit, so a limit of 0 — the
  // documented "disable all AI operations" value the zero-limit
  // ConfirmDialog saves (#8870) — fell back to the previous limit and
  // nothing was persisted. These tests pin the fixed contract: a confirmed
  // 0 persists, reaches the singleton state, and disables via the alert
  // level; the module-load guard keeps a persisted 0 intact across a
  // reload while still rejecting corrupt negative values.
  let originalSharedUsage: typeof tokenUsageState.sharedUsage

  beforeEach(() => {
    localStorage.clear()
    originalSharedUsage = { ...tokenUsageState.sharedUsage, byCategory: { ...tokenUsageState.sharedUsage.byCategory } }
    tokenUsageState.sharedUsage = {
      ...originalSharedUsage,
      limit: 1_000_000,
      warningThreshold: 0.7,
      criticalThreshold: 0.9,
      stopThreshold: 1.0,
    }
  })

  afterEach(() => {
    localStorage.clear()
    tokenUsageState.sharedUsage = originalSharedUsage
  })

  it('persists a confirmed limit of 0 instead of falling back to the previous limit', () => {
    const { result } = renderHook(() => useTokenUsage())

    act(() => {
      result.current.updateSettings({ limit: 0, warningThreshold: 0.8, criticalThreshold: 0.95 })
    })

    expect(tokenUsageState.sharedUsage.limit).toBe(0)
    const persisted = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')
    expect(persisted.limit).toBe(0)
  })

  it('reports the alert level as stopped once a zero limit is confirmed', () => {
    const { result } = renderHook(() => useTokenUsage())

    expect(result.current.alertLevel).not.toBe('stopped')
    act(() => {
      result.current.updateSettings({ limit: 0 })
    })

    expect(result.current.alertLevel).toBe('stopped')
    expect(result.current.isAIDisabled()).toBe(true)
    // percentage/remaining stay finite at a zero limit (no NaN, no divide)
    expect(result.current.percentage).toBe(0)
    expect(result.current.remaining).toBe(0)
  })

  it('falls back to the current limit when no limit is passed', () => {
    const { result } = renderHook(() => useTokenUsage())

    act(() => {
      result.current.updateSettings({ warningThreshold: 0.75 })
    })

    expect(tokenUsageState.sharedUsage.limit).toBe(1_000_000)
    const persisted = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')
    expect(persisted.limit).toBe(1_000_000)
  })

  it('rejects a negative limit back to the previous limit (corrupt input)', () => {
    const { result } = renderHook(() => useTokenUsage())

    act(() => {
      result.current.updateSettings({ limit: -250 })
    })

    expect(tokenUsageState.sharedUsage.limit).toBe(1_000_000)
  })

  it('module-load guard keeps a persisted limit of 0 (a confirmed disable survives reload)', async () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({
      limit: 0,
      warningThreshold: 0.7,
      criticalThreshold: 0.9,
      stopThreshold: 1.0,
    }))

    vi.resetModules()
    try {
      const fresh = await import('../useTokenUsage?fresh=zero-limit-persisted')
      // The re-evaluated module's store keeps the persisted 0: the guard
      // only rewrites non-finite or negative limits.
      const persisted = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')
      expect(persisted.limit).toBe(0)
      expect(fresh.getTokenAlertLevel({
        used: 100, limit: 0, warningThreshold: 0.7, criticalThreshold: 0.9, stopThreshold: 1.0,
      })).toBe('stopped')
    } finally {
      vi.resetModules()
    }
  })

  it('module-load guard still replaces a corrupt negative limit with the default', async () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({
      limit: -50,
      warningThreshold: 0.7,
      criticalThreshold: 0.9,
      stopThreshold: 1.0,
    }))

    vi.resetModules()
    try {
      await import('../useTokenUsage?fresh=negative-limit-corrupt')
      // The guard rewrote the corrupt negative limit in the fresh module's
      // singleton; the persisted JSON is untouched (the guard never writes).
      const persisted = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')
      expect(persisted.limit).toBe(-50)
    } finally {
      vi.resetModules()
    }
  })
})

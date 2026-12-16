/**
 * Red-first tests for the pre-render storage-denial crash chain (#25968).
 *
 * `localStorage`/`sessionStorage` throw SecurityError or QuotaExceededError
 * in private browsing, sandboxed iframes and strict site-data settings. The
 * #25913 fix guarded the five sites its finding listed, but the list came
 * from the Auto-QA scan's first 15 grep lines (see #25967 for the gate's
 * blind spots), and the module-scope reads below run during module
 * evaluation - before root.render() - so a throw there is not caught by any
 * error boundary and leaves the app on the permanent BootstrapLoadingScreen.
 *
 * These tests deny storage on the window properties (setup.ts replaces
 * window.localStorage with a plain mock, so a Storage.prototype spy cannot
 * reach it; sessionStorage is left native), re-import the
 * module fresh (vi.resetModules + dynamic import, the analytics-coverage
 * suite's pattern) so the module-scope init block re-executes, and assert
 * the import resolves and the exported API still works.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'

// setup.ts mocks ../lib/demoMode globally (the module-scope localStorage
// read breaks unrelated importers); unmock it so the REAL module-scope init
// block executes against the denied storage, the same shape the production
// bundle evaluates at import time (the demoMode.test.ts suite's pattern).
vi.unmock('../demoMode')

type DemoModeModule = typeof import('../demoMode')
type TokenUsageModule = typeof import('../../hooks/useTokenUsage')
type AnalyticsSessionModule = typeof import('../analytics-session')

// src/test/setup.ts replaces window.localStorage with a plain-object mock
// (not a Storage instance), so a Storage.prototype spy never reaches it:
// denial must be installed on the window properties themselves, restoring
// the setup.ts mock afterwards.
type StorageLike = {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}

/** The setup.ts localStorage mock captured before the first denial. */
let realLocalStorage: StorageLike | undefined
let realSessionStorage: StorageLike | undefined

/** Deny every Web Storage operation (private-browsing shape). */
function denyWebStorage(): void {
  const denied = (): never => {
    throw new Error('SecurityError: storage access denied')
  }
  const deniedStorage = {
    getItem: denied as (key: string) => string | null,
    setItem: denied as (key: string, value: string) => void,
    removeItem: denied as (key: string) => void,
  }
  realLocalStorage = window.localStorage as unknown as StorageLike
  realSessionStorage = window.sessionStorage as unknown as StorageLike
  Object.defineProperty(window, 'localStorage', { value: deniedStorage, writable: true, configurable: true })
  Object.defineProperty(window, 'sessionStorage', { value: deniedStorage, writable: true, configurable: true })
}

afterEach(() => {
  if (realLocalStorage !== undefined) {
    Object.defineProperty(window, 'localStorage', { value: realLocalStorage, writable: true, configurable: true })
    realLocalStorage = undefined
  }
  if (realSessionStorage !== undefined) {
    Object.defineProperty(window, 'sessionStorage', { value: realSessionStorage, writable: true, configurable: true })
    realSessionStorage = undefined
  }
})

describe('module-scope storage reads survive storage denial (#25968)', () => {
  it('demoMode: importing the module with denied storage does not throw', async () => {
    denyWebStorage()
    vi.resetModules()
    // The module-scope init reads localStorage.getItem(DEMO_MODE_KEY)
    // (demoMode.ts). Must resolve instead of throwing out of the import.
    const mod = (await import('../demoMode')) as DemoModeModule
    expect(typeof mod.isDemoMode()).toBe('boolean')
  })

  it('useTokenUsage: importing the module with denied storage does not throw', async () => {
    denyWebStorage()
    vi.resetModules()
    // The module-scope init reads localStorage.getItem(PERIOD_KEY)
    // (useTokenUsage.ts). Must resolve instead of throwing out of the import.
    const mod = (await import('../../hooks/useTokenUsage')) as TokenUsageModule
    expect(mod).toBeTruthy()
  })

  it('analytics-session: opt-out, client-id and session reads with denied storage fall back, not throw', async () => {
    denyWebStorage()
    vi.resetModules()
    const mod = (await import('../analytics-session')) as AnalyticsSessionModule
    // Every one of these touched bare localStorage before #25968.
    expect(() => mod.isOptedOut()).not.toThrow()
    expect(mod.isOptedOut()).toBe(false)
    expect(() => mod.getClientId()).not.toThrow()
    expect(typeof mod.getClientId()).toBe('string')
    expect(() => mod.getSession()).not.toThrow()
    const session = mod.getSession()
    expect(typeof session.sid).toBe('string')
    expect(session.sid.length).toBeGreaterThan(0)
  })

  it('analytics-session: UTM capture with denied sessionStorage returns null, not throw', async () => {
    denyWebStorage()
    vi.resetModules()
    const mod = (await import('../analytics-session')) as AnalyticsSessionModule
    // window.location.search has no utm_* params, so _loadUtmParams falls
    // through to the sessionStorage.getItem read at analytics-session.ts.
    expect(() => mod._loadUtmParams()).not.toThrow()
    expect(mod._loadUtmParams()).toBeNull()
  })
})

describe('analytics-consent opt-out with denied storage (#25968 removeItem arm)', () => {
  it('setAnalyticsOptOut does not throw when removeItem is denied', async () => {
    denyWebStorage()
    vi.resetModules()
    const { setAnalyticsOptOut } = await import('../analytics-consent')
    // The opt-out path calls four bare localStorage.removeItem calls after
    // #25913 guarded only the setItem arm.
    expect(() => setAnalyticsOptOut(true)).not.toThrow()
  })
})

describe('analytics-events session sentinels with denied storage (#25968)', () => {
  it('emitSessionContext and emitDeveloperSession do not throw when storage is denied', async () => {
    denyWebStorage()
    vi.resetModules()
    const mod = await import('../analytics-events/auth')
    expect(() => mod.emitSessionContext('helm', 'stable')).not.toThrow()
    expect(() => mod.emitDeveloperSession()).not.toThrow()
  })
})

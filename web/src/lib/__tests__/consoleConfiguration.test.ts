/**
 * Tests for the ConsoleConfiguration cluster-defaults merge
 * (web/src/lib/consoleConfiguration.ts, GitOps RFC Track 2 issue #25990).
 *
 * The merge is contract rule 1's client-side enforcement: browser-local
 * values win over the declaration, and the declaration replaces the
 * compiled-in default only for the dashboard ids it lists (rule 2).
 * These tests pin both directions plus the defensive parse.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  EMPTY_CONSOLE_CONFIGURATION,
  parseConsoleConfiguration,
  declaredDashboardCards,
  mergeSettingsDefaults,
  fetchConsoleConfiguration,
  type ConsoleConfigurationSnapshot,
} from '../consoleConfiguration'

const DECLARED_SNAPSHOT: ConsoleConfigurationSnapshot = {
  hasActiveDeclaration: true,
  dashboards: {
    gitops: {
      id: 'gitops',
      cards: [
        { id: 'declared-1', cardType: 'flux_status', position: { w: 6, h: 3 } },
        { id: 'declared-2', cardType: 'gitops_drift', position: { w: 6, h: 3, x: 6, y: 0 } },
      ],
    },
  },
  presets: { acmm: { id: 'acmm', enabled: true } },
  settings: {
    theme: 'dark',
    aiMode: 'assistant',
    defaultDashboard: 'gitops',
    tourCompleted: true,
    refreshIntervalSeconds: 45,
  },
  missionControl: { groupByController: true },
  sourceName: 'console',
  sourceGeneration: 2,
}

describe('parseConsoleConfiguration', () => {
  it('returns the empty snapshot for non-object payloads', () => {
    expect(parseConsoleConfiguration(null)).toBe(EMPTY_CONSOLE_CONFIGURATION)
    expect(parseConsoleConfiguration('html')).toBe(EMPTY_CONSOLE_CONFIGURATION)
    expect(parseConsoleConfiguration(undefined)).toBe(EMPTY_CONSOLE_CONFIGURATION)
  })

  it('returns the empty snapshot when hasActiveDeclaration is not true', () => {
    expect(parseConsoleConfiguration({ hasActiveDeclaration: false }).hasActiveDeclaration).toBe(false)
  })

  it('parses a declared snapshot with all fields', () => {
    const parsed = parseConsoleConfiguration(DECLARED_SNAPSHOT)
    expect(parsed.hasActiveDeclaration).toBe(true)
    expect(parsed.dashboards.gitops.cards).toHaveLength(2)
    expect(parsed.settings.theme).toBe('dark')
    expect(parsed.sourceName).toBe('console')
    expect(parsed.sourceGeneration).toBe(2)
  })

  it('degrades malformed sections to empty objects instead of throwing', () => {
    const parsed = parseConsoleConfiguration({
      hasActiveDeclaration: true,
      dashboards: 'nope',
      settings: 42,
    })
    expect(parsed.dashboards).toEqual({})
    expect(parsed.settings).toEqual({})
  })
})

describe('declaredDashboardCards (rule 2: replace listed ids only)', () => {
  beforeEach(() => { localStorage.clear() })

  it('returns the declared layout for a listed dashboard id', async () => {
    const cards = await declaredDashboardCards(DECLARED_SNAPSHOT, 'gitops')
    expect(cards).toHaveLength(2)
    expect(cards[0].cardType).toBe('flux_status')
  })

  it('returns the compiled-in default for an unlisted dashboard id', async () => {
    const cards = await declaredDashboardCards(DECLARED_SNAPSHOT, 'clusters')
    // clusters is a real registry dashboard; its compiled-in default comes
    // from the config, not the declaration.
    expect(cards).not.toHaveLength(2)
  })

  it('returns the compiled-in default when no declaration is active', async () => {
    const cards = await declaredDashboardCards(EMPTY_CONSOLE_CONFIGURATION, 'clusters')
    expect(Array.isArray(cards)).toBe(true)
  })
})

describe('mergeSettingsDefaults (rule 1: browser-local wins)', () => {
  beforeEach(() => { localStorage.clear() })

  it('applies every declared default when the browser has no local values', () => {
    const merged = mergeSettingsDefaults(DECLARED_SNAPSHOT, () => false)
    expect(merged.theme).toBe('dark')
    expect(merged.aiMode).toBe('assistant')
    expect(merged.defaultDashboard).toBe('gitops')
    expect(merged.tourCompleted).toBe(true)
    expect(merged.refreshIntervalSeconds).toBe(45)
  })

  it('drops a declared default when the browser has a local value for it', () => {
    const merged = mergeSettingsDefaults(DECLARED_SNAPSHOT, (key) => key === 'theme')
    expect(merged.theme).toBeUndefined()
    expect(merged.aiMode).toBe('assistant')
  })

  it('drops every declared default when the browser has every local value', () => {
    const merged = mergeSettingsDefaults(DECLARED_SNAPSHOT, () => true)
    expect(merged.theme).toBeUndefined()
    expect(merged.aiMode).toBeUndefined()
    expect(merged.defaultDashboard).toBeUndefined()
    expect(merged.tourCompleted).toBeUndefined()
    expect(merged.refreshIntervalSeconds).toBeUndefined()
  })

  it('returns all-undefined when no declaration is active', () => {
    const merged = mergeSettingsDefaults(EMPTY_CONSOLE_CONFIGURATION, () => false)
    expect(merged.theme).toBeUndefined()
    expect(merged.defaultDashboard).toBeUndefined()
  })

  it('uses the real localStorage probe: a saved theme suppresses the declared theme', () => {
    localStorage.setItem('kubestellar-theme-id', 'kubestellar-light')
    const merged = mergeSettingsDefaults(DECLARED_SNAPSHOT)
    expect(merged.theme).toBeUndefined()
    expect(merged.aiMode).toBe('assistant')
  })
})

describe('fetchConsoleConfiguration', () => {
  it('returns the empty snapshot when the fetch rejects (offline, timeout, pre-auth)', async () => {
    // Stub global fetch to reject — authFetch propagates the failure and
    // the library must degrade to the no-declaration snapshot.
    const originalFetch = globalThis.fetch
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch
    try {
      const snapshot = await fetchConsoleConfiguration()
      expect(snapshot).toBe(EMPTY_CONSOLE_CONFIGURATION)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('returns the empty snapshot on a non-2xx response', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('unauthorized', { status: 401 }),
    ) as unknown as typeof fetch
    try {
      const snapshot = await fetchConsoleConfiguration()
      expect(snapshot).toBe(EMPTY_CONSOLE_CONFIGURATION)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

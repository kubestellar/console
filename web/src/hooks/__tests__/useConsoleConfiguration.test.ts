/**
 * Tests for the ConsoleConfiguration React hooks
 * (web/src/hooks/useConsoleConfiguration.ts, GitOps RFC Track 2 issue
 * #25990): the snapshot store wiring and the fallback-cards merge the
 * dashboard persistence path consumes.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useConsoleConfiguration, useConsoleConfigurationDashboardCards } from '../useConsoleConfiguration'
import {
  __setSnapshotForTests,
  __resetSnapshotForTests,
  type ConsoleConfigurationSnapshot,
} from '../../lib/consoleConfiguration'

const DECLARED: ConsoleConfigurationSnapshot = {
  hasActiveDeclaration: true,
  dashboards: {
    gitops: {
      id: 'gitops',
      cards: [{ id: 'declared-1', cardType: 'flux_status', position: { w: 6, h: 3 } }],
    },
  },
  presets: {},
  settings: { theme: 'dark' },
  missionControl: {},
  sourceName: 'console',
  sourceGeneration: 1,
}

const COMPILED_IN = [{ id: 'compiled-1', type: 'gitops_drift', position: { w: 4, h: 2 } }]

describe('useConsoleConfiguration', () => {
  beforeEach(() => __resetSnapshotForTests())

  it('serves the empty snapshot before the fetch lands', () => {
    const { result } = renderHook(() => useConsoleConfiguration())
    expect(result.current.hasActiveDeclaration).toBe(false)
  })

  it('serves the published snapshot and notifies subscribers', () => {
    const { result } = renderHook(() => useConsoleConfiguration())
    act(() => __setSnapshotForTests(DECLARED))
    expect(result.current.hasActiveDeclaration).toBe(true)
    expect(result.current.sourceName).toBe('console')
  })
})

describe('useConsoleConfigurationDashboardCards', () => {
  beforeEach(() => __resetSnapshotForTests())

  it('returns the compiled-in cards while no declaration is active', () => {
    const { result } = renderHook(() => useConsoleConfigurationDashboardCards('gitops', COMPILED_IN))
    expect(result.current).toBe(COMPILED_IN)
  })

  it('returns the declared cards once a declaration lists the dashboard id', () => {
    const { result } = renderHook(() => useConsoleConfigurationDashboardCards('gitops', COMPILED_IN))
    act(() => __setSnapshotForTests(DECLARED))
    expect(result.current).toHaveLength(1)
    expect(result.current[0].type).toBe('flux_status')
  })

  it('converts the declared wire shape to the legacy placement shape', () => {
    const { result } = renderHook(() => useConsoleConfigurationDashboardCards('gitops', COMPILED_IN))
    act(() => __setSnapshotForTests(DECLARED))
    const [card] = result.current
    // The persistence path consumes the legacy shape (type + w/h position),
    // the same shape its compiled-in defaults already use.
    expect(card).toEqual({
      id: 'declared-1',
      type: 'flux_status',
      title: undefined,
      config: undefined,
      position: { w: 6, h: 3 },
    })
  })

  it('returns the compiled-in cards for an unlisted dashboard id', () => {
    const { result } = renderHook(() => useConsoleConfigurationDashboardCards('clusters', COMPILED_IN))
    act(() => __setSnapshotForTests(DECLARED))
    expect(result.current).toBe(COMPILED_IN)
  })

  it('returns the compiled-in cards when the caller passes no dashboard id', () => {
    const { result } = renderHook(() => useConsoleConfigurationDashboardCards('', COMPILED_IN))
    act(() => __setSnapshotForTests(DECLARED))
    expect(result.current).toBe(COMPILED_IN)
  })
})

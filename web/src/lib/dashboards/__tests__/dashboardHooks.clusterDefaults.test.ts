/**
 * Cluster-declared defaults merge (GitOps RFC Track 2, #25377).
 *
 * Pins contract rule 1 at the frontend merge point inside useDashboardCards:
 * a ConsoleConfiguration declaration changes only what a fresh browser sees;
 * a saved per-browser layout or an in-session user edit always wins over
 * the declaration. Split from dashboardHooks.part1.test.ts per the
 * name.<part>.test.ts rule.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import {
  mockFullSync,
  mockIsAuthenticated,
  mockUseClusterDefaultCards,
  STORAGE_KEY,
  DEFAULT_PLACEMENTS,
  expectedDefaultCards,
} from './dashboardHooks.setup'
import type { DashboardCard } from './dashboardHooks.setup'
import { useDashboardCards } from '../dashboardHooks'
import type { DeclaredCardPlacement } from '../../../consoleConfiguration/clusterDefaults'

/** The declaration's default placements for STORAGE_KEY (CRD shape mapped to
 * the frontend placement shape). */
function declaredPlacements(): DeclaredCardPlacement[] {
  return [
    { id: 'declared-1', type: 'declared_card_x', config: {}, position: { w: 6, h: 3, x: 0, y: 0 } },
    { id: 'declared-2', type: 'declared_card_y', config: { filter: 'all' }, title: 'Declared', position: { w: 6, h: 3, x: 6, y: 0 } },
  ]
}

/** The card instances the declaration should produce. */
function expectedDeclaredCards(): DashboardCard[] {
  return [
    { id: 'declared-1', card_type: 'declared_card_x', config: {}, title: undefined, position: { w: 6, h: 3, x: 0, y: 0 } },
    { id: 'declared-2', card_type: 'declared_card_y', config: { filter: 'all' }, title: 'Declared', position: { w: 6, h: 3, x: 6, y: 0 } },
  ]
}

beforeEach(() => {
  mockFullSync.mockResolvedValue(null)
  mockIsAuthenticated.mockReturnValue(false)
  mockUseClusterDefaultCards.mockReturnValue(null)
})

describe('useDashboardCards — cluster-declared defaults (rule 1)', () => {
  it('a fresh browser starts from the declared default once it arrives', async () => {
    mockUseClusterDefaultCards.mockReturnValue(declaredPlacements())

    const { result } = renderHook(() => useDashboardCards(STORAGE_KEY, DEFAULT_PLACEMENTS))

    // The hook reports the declared cards asynchronously (state set on the
    // first effect run).
    await act(async () => {})
    expect(result.current.cards).toEqual(expectedDeclaredCards())
  })

  it('a saved per-browser layout wins over the declaration', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify<DashboardCard[]>([
      { id: 'saved-1', card_type: 'saved_card', config: {}, position: { w: 4, h: 2 } },
    ]))
    mockUseClusterDefaultCards.mockReturnValue(declaredPlacements())

    const { result } = renderHook(() => useDashboardCards(STORAGE_KEY, DEFAULT_PLACEMENTS))
    await act(async () => {})

    expect(result.current.cards).toHaveLength(1)
    expect(result.current.cards[0].card_type).toBe('saved_card')
  })

  it('an in-session edit before the declaration arrives wins (declaration never overrides)', async () => {
    // Declaration arrives late: first render with nothing declared, then the
    // user edits, then the declaration lands.
    mockUseClusterDefaultCards.mockReturnValue(null)
    const { result, rerender } = renderHook(() => useDashboardCards(STORAGE_KEY, DEFAULT_PLACEMENTS))

    // User adds a card before the declaration resolves.
    act(() => {
      result.current.addCards([{ type: 'user_added', config: {} }])
    })
    const userCards = result.current.cards

    mockUseClusterDefaultCards.mockReturnValue(declaredPlacements())
    await act(async () => { rerender() })

    expect(result.current.cards).toEqual(userCards)
    expect(result.current.cards.some((c) => c.card_type === 'user_added')).toBe(true)
  })

  it('falls back to compiled-in defaults when nothing is declared', async () => {
    mockUseClusterDefaultCards.mockReturnValue(null)

    const { result } = renderHook(() => useDashboardCards(STORAGE_KEY, DEFAULT_PLACEMENTS))
    await act(async () => {})

    expect(result.current.cards).toEqual(expectedDefaultCards())
  })

  it('declared placements convert with grid coordinates preserved, and a fresh browser showing the declared layout is not customized', async () => {
    mockUseClusterDefaultCards.mockReturnValue(declaredPlacements())

    const { result } = renderHook(() => useDashboardCards(STORAGE_KEY, DEFAULT_PLACEMENTS))
    await act(async () => {})

    expect(result.current.cards[0].position).toEqual({ w: 6, h: 3, x: 0, y: 0 })
    expect(result.current.isCustomized).toBe(false)
  })
})

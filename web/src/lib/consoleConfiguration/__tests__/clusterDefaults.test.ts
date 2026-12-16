/**
 * Cluster-declared Console defaults (GitOps RFC Track 2, #25377) — the
 * client half of the read path. Pins the fetch/fail-open contract and the
 * CRD-shape → placement conversion the dashboard merge consumes.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'

const mockFetchJson = vi.fn()

vi.mock('../../fetchJson', () => ({
  fetchJson: (...args: unknown[]) => mockFetchJson(...args),
}))

import {
  fetchClusterConsoleConfiguration,
  resetClusterConsoleConfigurationCacheForTests,
  toDashboardCardPlacement,
  useClusterDefaultCards,
} from '../clusterDefaults'

beforeEach(() => {
  vi.clearAllMocks()
  resetClusterConsoleConfigurationCacheForTests()
})

describe('fetchClusterConsoleConfiguration', () => {
  it('returns the snapshot when a declaration is active', async () => {
    mockFetchJson.mockResolvedValue({
      data: {
        active: true,
        source: { name: 'console', generation: 3 },
        dashboards: [
          { id: 'gitops', storageKey: 'gitops-key', cards: [] },
        ],
      },
      failed: false,
    })

    const configuration = await fetchClusterConsoleConfiguration()

    expect(configuration?.active).toBe(true)
    expect(configuration?.dashboards?.[0].storageKey).toBe('gitops-key')
    expect(mockFetchJson).toHaveBeenCalledWith('/api/console-configuration')
  })

  it('fails open to null when no declaration is active', async () => {
    mockFetchJson.mockResolvedValue({ data: { active: false }, failed: false })

    expect(await fetchClusterConsoleConfiguration()).toBeNull()
  })

  it('fails open to null when the endpoint errors', async () => {
    mockFetchJson.mockRejectedValue(new Error('network down'))

    expect(await fetchClusterConsoleConfiguration()).toBeNull()
  })

  it('caches: a second call does not refetch', async () => {
    mockFetchJson.mockResolvedValue({
      data: { active: true, dashboards: [{ id: 'gitops', storageKey: 'k', cards: [] }] },
      failed: false,
    })

    await fetchClusterConsoleConfiguration()
    await fetchClusterConsoleConfiguration()

    expect(mockFetchJson).toHaveBeenCalledTimes(1)
  })
})

describe('toDashboardCardPlacement', () => {
  it('converts the CRD shape, preserving grid coordinates and config', () => {
    expect(toDashboardCardPlacement({
      id: 'c1',
      cardType: 'flux_status',
      title: 'Flux CD',
      config: { refresh: true },
      position: { w: 6, h: 3, x: 0, y: 3 },
    })).toEqual({
      id: 'c1',
      type: 'flux_status',
      title: 'Flux CD',
      config: { refresh: true },
      position: { w: 6, h: 3, x: 0, y: 3 },
    })
  })

  it('defaults config to an empty object and position to undefined', () => {
    expect(toDashboardCardPlacement({ id: 'c2', cardType: 'event_stream' })).toEqual({
      id: 'c2',
      type: 'event_stream',
      title: undefined,
      config: {},
      position: undefined,
    })
  })
})

describe('useClusterDefaultCards', () => {
  it('reports the declared placements for the storage key', async () => {
    mockFetchJson.mockResolvedValue({
      data: {
        active: true,
        dashboards: [
          { id: 'other', storageKey: 'other-key', cards: [{ id: 'x', cardType: 'x' }] },
          { id: 'gitops', storageKey: 'gitops-key', cards: [{ id: 'c1', cardType: 'flux_status', position: { w: 6, h: 3 } }] },
        ],
      },
      failed: false,
    })

    const { result } = renderHook(() => useClusterDefaultCards('gitops-key'))

    await waitFor(() => expect(result.current).not.toBeNull())
    expect(result.current).toEqual([
      { id: 'c1', type: 'flux_status', title: undefined, config: {}, position: { w: 6, h: 3 } },
    ])
  })

  it('reports null for a dashboard the declaration does not cover', async () => {
    mockFetchJson.mockResolvedValue({
      data: { active: true, dashboards: [{ id: 'gitops', storageKey: 'gitops-key', cards: [] }] },
      failed: false,
    })

    const { result } = renderHook(() => useClusterDefaultCards('uncovered-key'))

    await act(async () => {})
    expect(result.current).toBeNull()
  })
})

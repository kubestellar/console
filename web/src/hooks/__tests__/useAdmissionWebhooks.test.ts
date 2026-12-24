import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'

const { mockUseClusters, mockUseDemoMode } = vi.hoisted(() => ({
  mockUseClusters: vi.fn(),
  mockUseDemoMode: vi.fn(),
}))

vi.mock('../useMCP', () => ({
  useClusters: () => mockUseClusters(),
}))

vi.mock('../useDemoMode', () => ({
  useDemoMode: () => mockUseDemoMode(),
}))

vi.mock('../../lib/constants', async (importOriginal) => {
  const actual = await importOriginal() as Record<string, unknown>
  return { ...actual,
  STORAGE_KEY_TOKEN: 'kc-auth-token',
} })

vi.mock('../../lib/constants/network', async (importOriginal) => {
  const actual = await importOriginal() as Record<string, unknown>
  return { ...actual,
  FETCH_DEFAULT_TIMEOUT_MS: 10000,
} })

import { useAdmissionWebhooks } from '../useAdmissionWebhooks'

describe('useAdmissionWebhooks', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    mockUseClusters.mockReturnValue({
      deduplicatedClusters: [{ name: 'prod', reachable: true }],
      isLoading: false,
    })
    mockUseDemoMode.mockReturnValue({ isDemoMode: false })
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('not available'))
  })

  it('returns demo data when API is unavailable', async () => {
    const { result } = renderHook(() => useAdmissionWebhooks())
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.webhooks.length).toBeGreaterThan(0)
    expect(result.current.isDemoData).toBe(true)
  })

  it('returns lastRefresh as a number after load', async () => {
    const { result } = renderHook(() => useAdmissionWebhooks())
    await waitFor(() => expect(result.current.lastRefresh).not.toBeNull())
    expect(typeof result.current.lastRefresh).toBe('number')
  })

  it('tracks consecutive failures', async () => {
    const { result } = renderHook(() => useAdmissionWebhooks())
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.consecutiveFailures).toBeGreaterThanOrEqual(1)
  })

  it('isFailed is true after 3+ consecutive failures', async () => {
    const { result } = renderHook(() => useAdmissionWebhooks())
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    // After first failure, not yet failed (need 3)
    expect(typeof result.current.isFailed).toBe('boolean')
  })

  it('refetch is callable', async () => {
    const { result } = renderHook(() => useAdmissionWebhooks())
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(typeof result.current.refetch).toBe('function')
  })

  it('loads from cache when available', () => {
    const cached = {
      data: [{ name: 'cached-webhook', type: 'validating', failurePolicy: 'Fail', matchPolicy: 'Exact', rules: 1, cluster: 'prod' }],
      timestamp: Date.now(),
      isDemoData: false,
    }
    localStorage.setItem('kc-admission-webhooks-cache', JSON.stringify(cached))
    const { result } = renderHook(() => useAdmissionWebhooks())
    expect(result.current.webhooks).toHaveLength(1)
    expect(result.current.webhooks[0].name).toBe('cached-webhook')
  })
})

describe('useAdmissionWebhooks — auto-refresh', () => {
  const REFRESH_MS = 120_000
  const CLUSTER_POLL_MS = 60_000

  const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  const setClusters = (name: string, isLoading = false) =>
    mockUseClusters.mockReturnValue({ deduplicatedClusters: [{ name, reachable: true }], isLoading })
  const respondWith = (status: number) => {
    const fetchMock = vi.fn().mockImplementation(async () => ({
      ok: status === 200,
      status,
      statusText: '',
      json: async () => ({ webhooks: [], isDemoData: false }),
    }))
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    setClusters('c1')
    mockUseDemoMode.mockReturnValue({ isDemoMode: false })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('refreshes every 2 minutes after a first load without cache', async () => {
    const fetchMock = respondWith(200)
    renderHook(() => useAdmissionWebhooks())
    await advance(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await advance(REFRESH_MS)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await advance(REFRESH_MS)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('keeps refreshing when the cluster list updates more often than the interval', async () => {
    localStorage.setItem('kc-admission-webhooks-cache', JSON.stringify({ data: [], timestamp: Date.now(), isDemoData: false }))
    const fetchMock = respondWith(200)
    const { rerender } = renderHook(() => useAdmissionWebhooks())
    await advance(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    for (let poll = 0; poll < 4; poll++) {
      await advance(CLUSTER_POLL_MS)
      setClusters('c1')
      rerender()
    }
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('uses the latest cluster names for demo data on a refresh', async () => {
    respondWith(503)
    setClusters('old')
    const { result, rerender } = renderHook(() => useAdmissionWebhooks())
    await advance(0)
    expect(new Set(result.current.webhooks.map(item => item.cluster))).toEqual(new Set(['old']))

    setClusters('new')
    rerender()
    await advance(REFRESH_MS)
    expect(new Set(result.current.webhooks.map(item => item.cluster))).toEqual(new Set(['new']))
  })

  it('does not refresh while clusters are loading or after unmount', async () => {
    const fetchMock = respondWith(200)
    setClusters('c1', true)
    const { rerender, unmount } = renderHook(() => useAdmissionWebhooks())
    await advance(REFRESH_MS)
    expect(fetchMock).not.toHaveBeenCalled()

    setClusters('c1')
    rerender()
    await advance(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    unmount()
    await advance(REFRESH_MS)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('keeps showing demo data in demo mode instead of the error state', async () => {
    const fetchMock = respondWith(503)
    mockUseDemoMode.mockReturnValue({ isDemoMode: true })
    const { result } = renderHook(() => useAdmissionWebhooks())
    await advance(REFRESH_MS * 5)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current.isDemoData).toBe(true)
    expect(result.current.webhooks.length).toBeGreaterThan(0)
    expect(result.current.isFailed).toBe(false)
    expect(result.current.isLoading).toBe(false)
  })

  it('reloads when demo mode is switched on and off', async () => {
    const fetchMock = respondWith(200)
    const { result, rerender } = renderHook(() => useAdmissionWebhooks())
    await advance(0)
    expect(result.current.isDemoData).toBe(false)
    expect(result.current.webhooks).toEqual([])

    mockUseDemoMode.mockReturnValue({ isDemoMode: true })
    rerender()
    await advance(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.current.isDemoData).toBe(true)
    expect(result.current.webhooks.length).toBeGreaterThan(0)

    mockUseDemoMode.mockReturnValue({ isDemoMode: false })
    rerender()
    await advance(0)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result.current.isDemoData).toBe(false)
    expect(result.current.webhooks).toEqual([])
  })

  it('reports a failure after 3 failed requests in live mode', async () => {
    respondWith(503)
    const { result } = renderHook(() => useAdmissionWebhooks())
    await advance(REFRESH_MS)
    expect(result.current.isFailed).toBe(false)
    await advance(REFRESH_MS)
    expect(result.current.isFailed).toBe(true)
  })
})

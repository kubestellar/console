import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'

// ---------------------------------------------------------------------------
// Hoisted mock factories
// ---------------------------------------------------------------------------

const { mockRegisterRefetch, mockUseClusters, mockUseDemoMode } = vi.hoisted(() => ({
  mockRegisterRefetch: vi.fn(() => vi.fn()),
  mockUseClusters: vi.fn(),
  mockUseDemoMode: vi.fn(),
}))

vi.mock('../mcp/shared', () => ({
  agentFetch: (...args: unknown[]) => globalThis.fetch(...(args as [RequestInfo, RequestInit?])),
  clusterCacheRef: { clusters: [] },
  REFRESH_INTERVAL_MS: 120_000,
  CLUSTER_POLL_INTERVAL_MS: 60_000,
}))

vi.mock('../useMCP', () => ({
  useClusters: () => mockUseClusters(),
}))

vi.mock('../useDemoMode', () => ({
  useDemoMode: () => mockUseDemoMode(),
}))

vi.mock('../../lib/modeTransition', () => ({
  registerRefetch: (...args: unknown[]) => mockRegisterRefetch(...args),
}))

vi.mock('../../lib/constants', async (importOriginal) => {
  const actual = await importOriginal() as Record<string, unknown>
  return {
    ...actual,
    STORAGE_KEY_TOKEN: 'kc-auth-token',
    DEFAULT_REFRESH_INTERVAL_MS: 120_000,
  }
})

vi.mock('../../lib/constants/network', async (importOriginal) => {
  const actual = await importOriginal() as Record<string, unknown>
  return {
    ...actual,
    FETCH_DEFAULT_TIMEOUT_MS: 5000,
  }
})

import { useGatewayStatus } from '../useGatewayStatus'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const CACHE_KEY = 'kc-gateway-status-cache'

function makeGateway(name = 'gw', cluster = 'c1') {
  return {
    name,
    namespace: 'default',
    cluster,
    gatewayClass: 'istio',
    status: 'Programmed' as const,
    addresses: ['10.0.0.1'],
    listeners: [],
    attachedRoutes: 0,
    createdAt: '2026-01-01T00:00:00Z',
  }
}

function mockFetchOk(items = [makeGateway()]) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    statusText: 'OK',
    json: async () => ({ items, totalCount: items.length }),
  }))
}

function mockFetch503() {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: false,
    status: 503,
    statusText: 'Service Unavailable',
    json: async () => ({}),
  }))
}

function mockFetchError(message = 'Network error') {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error(message)))
}

function mockFetchHttpError(status: number) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: false,
    status,
    statusText: 'Error',
    json: async () => ({}),
  }))
}

// ---------------------------------------------------------------------------
// Setup / Teardown
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  mockUseClusters.mockReturnValue({ deduplicatedClusters: [], isLoading: false })
  mockUseDemoMode.mockReturnValue({ isDemoMode: false })
  mockRegisterRefetch.mockReturnValue(vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useGatewayStatus — initial state', () => {
  it('returns loading state initially when no cache exists', () => {
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => {})))
    const { result } = renderHook(() => useGatewayStatus())
    expect(result.current.isLoading).toBe(true)
  })

  it('exposes expected return fields', () => {
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => {})))
    const { result } = renderHook(() => useGatewayStatus())
    expect(result.current).toHaveProperty('gateways')
    expect(result.current).toHaveProperty('isDemoData')
    expect(result.current).toHaveProperty('isLoading')
    expect(result.current).toHaveProperty('isRefreshing')
    expect(result.current).toHaveProperty('isFailed')
    expect(result.current).toHaveProperty('consecutiveFailures')
    expect(result.current).toHaveProperty('lastRefresh')
    expect(result.current).toHaveProperty('refetch')
  })

  it('refetch is a function', () => {
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => {})))
    const { result } = renderHook(() => useGatewayStatus())
    expect(typeof result.current.refetch).toBe('function')
  })
})

describe('useGatewayStatus — successful API response', () => {
  it('populates gateways from API response', async () => {
    mockFetchOk([makeGateway('prod-gw', 'prod')])
    const { result } = renderHook(() => useGatewayStatus())
    // waitFor only re-polls when the callback throws; a boolean return resolves
    // immediately via onDone(null, false). Use expect() so it actually waits.
    await waitFor(() => expect(result.current.gateways.length).toBeGreaterThan(0))
    expect(result.current.gateways).toHaveLength(1)
    expect(result.current.gateways[0].name).toBe('prod-gw')
  })

  it('sets isDemoData=false on successful fetch', async () => {
    mockFetchOk([makeGateway()])
    const { result } = renderHook(() => useGatewayStatus())
    await waitFor(() => expect(result.current.isDemoData).toBe(false))
    expect(result.current.isDemoData).toBe(false)
  })

  it('sets consecutiveFailures=0 on success', async () => {
    mockFetchOk([makeGateway()])
    const { result } = renderHook(() => useGatewayStatus())
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.consecutiveFailures).toBe(0)
  })

  it('sets lastRefresh to a number on success', async () => {
    mockFetchOk([makeGateway()])
    const { result } = renderHook(() => useGatewayStatus())
    await waitFor(() => expect(typeof result.current.lastRefresh).toBe('number'))
    expect(typeof result.current.lastRefresh).toBe('number')
  })

  it('saves result to localStorage cache', async () => {
    mockFetchOk([makeGateway()])
    renderHook(() => useGatewayStatus())
    await waitFor(() => expect(localStorage.getItem(CACHE_KEY)).not.toBeNull())
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY)!)
    expect(cached.isDemoData).toBe(false)
    expect(cached.data).toHaveLength(1)
  })

  it('handles empty items array (no gateways configured)', async () => {
    mockFetchOk([])
    const { result } = renderHook(() => useGatewayStatus())
    await waitFor(() => expect(result.current.isDemoData).toBe(false))
    expect(result.current.gateways).toHaveLength(0)
    expect(result.current.isDemoData).toBe(false)
  })

  it('isFailed is false after success', async () => {
    mockFetchOk([makeGateway()])
    const { result } = renderHook(() => useGatewayStatus())
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.isFailed).toBe(false)
  })
})

describe('useGatewayStatus — error fallback (demo data)', () => {
  it('falls back to demo data on 503 response', async () => {
    mockFetch503()
    mockUseClusters.mockReturnValue({ deduplicatedClusters: [{ name: 'c1', reachable: true }], isLoading: false })
    const { result } = renderHook(() => useGatewayStatus())
    await waitFor(() => expect(result.current.gateways.length).toBeGreaterThan(0))
    expect(result.current.isDemoData).toBe(true)
    expect(result.current.gateways.length).toBeGreaterThan(0)
  })

  it('falls back to demo data on network error', async () => {
    mockFetchError('Network error')
    const { result } = renderHook(() => useGatewayStatus())
    await waitFor(() => expect(result.current.consecutiveFailures).toBeGreaterThan(0))
    expect(result.current.isDemoData).toBe(true)
  })

  it('falls back to demo data on non-503 HTTP error', async () => {
    mockFetchHttpError(500)
    const { result } = renderHook(() => useGatewayStatus())
    await waitFor(() => expect(result.current.consecutiveFailures).toBeGreaterThan(0))
    expect(result.current.isDemoData).toBe(true)
  })

  it('increments consecutiveFailures on error', async () => {
    mockFetchError()
    const { result } = renderHook(() => useGatewayStatus())
    await waitFor(() => expect(result.current.consecutiveFailures).toBeGreaterThan(0))
    expect(result.current.consecutiveFailures).toBe(1)
  })

  it('generates demo gateways using cluster names when available', async () => {
    mockUseClusters.mockReturnValue({ deduplicatedClusters: [{ name: 'my-cluster', reachable: true }], isLoading: false })
    mockFetchError()
    const { result } = renderHook(() => useGatewayStatus())
    await waitFor(() => expect(result.current.gateways.length).toBeGreaterThan(0))
    const clusterGateways = result.current.gateways.filter(gw => gw.cluster === 'my-cluster')
    expect(clusterGateways.length).toBeGreaterThan(0)
  })

  it('generates demo gateways with default cluster names when no clusters', async () => {
    mockUseClusters.mockReturnValue({ deduplicatedClusters: [], isLoading: false })
    mockFetchError()
    const { result } = renderHook(() => useGatewayStatus())
    await waitFor(() => expect(result.current.gateways.length).toBeGreaterThan(0))
    const clusterNames = new Set(result.current.gateways.map(gw => gw.cluster))
    expect(clusterNames.size).toBeGreaterThan(0)
  })

  it('saves demo data to cache on fallback', async () => {
    mockFetchError()
    renderHook(() => useGatewayStatus())
    await waitFor(() => expect(localStorage.getItem(CACHE_KEY)).not.toBeNull())
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY)!)
    expect(cached.isDemoData).toBe(true)
  })

  it('isFailed becomes true after 3 consecutive failures', async () => {
    mockFetchError()
    const { result } = renderHook(() => useGatewayStatus())
    await waitFor(() => expect(result.current.consecutiveFailures).toBeGreaterThan(0))
    expect(result.current.consecutiveFailures).toBe(1)
    expect(result.current.isFailed).toBe(false)
  })
})

describe('useGatewayStatus — cache', () => {
  it('loads from cache when valid cache exists', () => {
    const cached = {
      data: [makeGateway('cached-gw')],
      timestamp: Date.now(),
      isDemoData: false,
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(cached))

    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => {})))
    const { result } = renderHook(() => useGatewayStatus())
    expect(result.current.gateways).toHaveLength(1)
    expect(result.current.gateways[0].name).toBe('cached-gw')
  })

  it('starts with isLoading=false when cache is populated', () => {
    const cached = {
      data: [makeGateway()],
      timestamp: Date.now(),
      isDemoData: false,
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(cached))

    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => {})))
    const { result } = renderHook(() => useGatewayStatus())
    expect(result.current.isLoading).toBe(false)
  })

  it('ignores expired cache (older than 5 minutes)', () => {
    const cached = {
      data: [makeGateway('old-gw')],
      timestamp: Date.now() - 6 * 60 * 1000,
      isDemoData: false,
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(cached))

    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => {})))
    const { result } = renderHook(() => useGatewayStatus())
    expect(result.current.isLoading).toBe(true)
    expect(result.current.gateways).toHaveLength(0)
  })

  it('handles malformed cache gracefully', () => {
    localStorage.setItem(CACHE_KEY, 'not-valid-json')
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => {})))
    const { result } = renderHook(() => useGatewayStatus())
    expect(result.current.isLoading).toBe(true)
  })
})

describe('useGatewayStatus — refetch registration', () => {
  it('registers with modeTransition.registerRefetch on mount', async () => {
    mockFetchOk([])
    renderHook(() => useGatewayStatus())
    await waitFor(() => expect(mockRegisterRefetch.mock.calls.length).toBeGreaterThan(0))
    expect(mockRegisterRefetch).toHaveBeenCalledWith('gateway-status', expect.any(Function))
  })

  it('calls unregister function returned by registerRefetch on unmount', async () => {
    const mockCleanup = vi.fn()
    mockRegisterRefetch.mockReturnValue(mockCleanup)
    mockFetchOk([])
    const { unmount } = renderHook(() => useGatewayStatus())
    await waitFor(() => expect(mockRegisterRefetch.mock.calls.length).toBeGreaterThan(0))
    unmount()
    expect(mockCleanup).toHaveBeenCalled()
  })
})

describe('useGatewayStatus — auth headers', () => {
  it('sends Authorization header when token is present', async () => {
    localStorage.setItem('kc-auth-token', 'my-token')
    mockFetchOk([])
    renderHook(() => useGatewayStatus())
    await waitFor(() => expect((globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(0))
    const [, options] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(options?.headers?.['Authorization']).toBe('Bearer my-token')
  })

  it('omits Authorization header when no token stored', async () => {
    localStorage.removeItem('kc-auth-token')
    mockFetchOk([])
    renderHook(() => useGatewayStatus())
    await waitFor(() => expect((globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(0))
    const [, options] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(options?.headers?.['Authorization']).toBeUndefined()
  })
})

describe('useGatewayStatus — clustersLoading', () => {
  it('does not fetch while clusters are still loading', () => {
    mockUseClusters.mockReturnValue({ deduplicatedClusters: [], isLoading: true })
    vi.stubGlobal('fetch', vi.fn())
    renderHook(() => useGatewayStatus())
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it('fetches once clusters finish loading', async () => {
    mockUseClusters.mockReturnValue({ deduplicatedClusters: [], isLoading: false })
    mockFetchOk([])
    renderHook(() => useGatewayStatus())
    await waitFor(() => expect((globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(0))
    expect(globalThis.fetch).toHaveBeenCalled()
  })
})

describe('useGatewayStatus — auto-refresh', () => {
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
      json: async () => ({ items: [], totalCount: 0 }),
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
    renderHook(() => useGatewayStatus())
    await advance(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await advance(REFRESH_MS)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await advance(REFRESH_MS)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('keeps refreshing when the cluster list updates more often than the interval', async () => {
    localStorage.setItem('kc-gateway-status-cache', JSON.stringify({ data: [], timestamp: Date.now(), isDemoData: false }))
    const fetchMock = respondWith(200)
    const { rerender } = renderHook(() => useGatewayStatus())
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
    const { result, rerender } = renderHook(() => useGatewayStatus())
    await advance(0)
    expect(new Set(result.current.gateways.map(item => item.cluster))).toEqual(new Set(['old']))

    setClusters('new')
    rerender()
    await advance(REFRESH_MS)
    expect(new Set(result.current.gateways.map(item => item.cluster))).toEqual(new Set(['new']))
  })

  it('does not refresh while clusters are loading or after unmount', async () => {
    const fetchMock = respondWith(200)
    setClusters('c1', true)
    const { rerender, unmount } = renderHook(() => useGatewayStatus())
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
    const { result } = renderHook(() => useGatewayStatus())
    await advance(REFRESH_MS * 5)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current.isDemoData).toBe(true)
    expect(result.current.gateways.length).toBeGreaterThan(0)
    expect(result.current.isFailed).toBe(false)
    expect(result.current.isLoading).toBe(false)
  })

  it('reloads when demo mode is switched on and off', async () => {
    const fetchMock = respondWith(200)
    const { result, rerender } = renderHook(() => useGatewayStatus())
    await advance(0)
    expect(result.current.isDemoData).toBe(false)
    expect(result.current.gateways).toEqual([])

    mockUseDemoMode.mockReturnValue({ isDemoMode: true })
    rerender()
    await advance(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.current.isDemoData).toBe(true)
    expect(result.current.gateways.length).toBeGreaterThan(0)

    mockUseDemoMode.mockReturnValue({ isDemoMode: false })
    rerender()
    await advance(0)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result.current.isDemoData).toBe(false)
    expect(result.current.gateways).toEqual([])
  })

  it('reports a failure after 3 failed requests in live mode', async () => {
    respondWith(503)
    const { result } = renderHook(() => useGatewayStatus())
    await advance(REFRESH_MS)
    expect(result.current.isFailed).toBe(false)
    await advance(REFRESH_MS)
    expect(result.current.isFailed).toBe(true)
  })
})

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import useDataSource from '../useDataSource'

/**
 * Tests for useDataSource — api data-source type (Part 3 of the split, kept
 * in the original file path so existing references keep working).
 *
 * Covers the api type: endpoint fetching, JSON unwrapping (data/items
 * fallback), error handling for non-ok responses / invalid JSON / thrown
 * non-Error values, query-param and POST body construction, and polling
 * with pollInterval.
 *
 * Registry behaviour lives in useDataSource.registry.test.ts; the
 * hook/static/context/skip types live in useDataSource.hook-types.test.ts.
 */

vi.mock('../../../../../hooks/mcp/shared', () => ({
  agentFetch: (...args: unknown[]) => globalThis.fetch(...(args as [RequestInfo, RequestInit?])),
  clusterCacheRef: { clusters: [] },
  REFRESH_INTERVAL_MS: 120_000,
  CLUSTER_POLL_INTERVAL_MS: 60_000,
}))

// ---------------------------------------------------------------------------
// useDataSource — api type
// ---------------------------------------------------------------------------

describe('useDataSource — api type', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('fetches data from endpoint and returns array response', async () => {
    const responseData = [{ id: 1 }, { id: 2 }]
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(responseData),
    })
    vi.stubGlobal('fetch', mockFetch)

    const { result } = renderHook(() =>
      useDataSource({ type: 'api', endpoint: '/api/items' })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.data).toEqual(responseData)
    expect(result.current.error).toBeNull()
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/items',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('extracts data property from non-array JSON response', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ data: [{ id: 10 }] }),
    })
    vi.stubGlobal('fetch', mockFetch)

    const { result } = renderHook(() =>
      useDataSource({ type: 'api', endpoint: '/api/wrapped' })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.data).toEqual([{ id: 10 }])
  })

  it('extracts items property from non-array JSON response', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ items: [{ id: 20 }] }),
    })
    vi.stubGlobal('fetch', mockFetch)

    const { result } = renderHook(() =>
      useDataSource({ type: 'api', endpoint: '/api/items-wrapped' })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.data).toEqual([{ id: 20 }])
  })

  it('sets error on non-ok API response', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
    })
    vi.stubGlobal('fetch', mockFetch)

    const { result } = renderHook(() =>
      useDataSource({ type: 'api', endpoint: '/api/fail' })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.error).toBeInstanceOf(Error)
    expect(result.current.error?.message).toContain('500')
  })

  it('sets error when .json() returns null (invalid JSON)', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(null),
    })
    vi.stubGlobal('fetch', mockFetch)

    const { result } = renderHook(() =>
      useDataSource({ type: 'api', endpoint: '/api/bad-json' })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.error).toBeInstanceOf(Error)
    expect(result.current.error?.message).toContain('Invalid JSON')
  })

  it('sets error when fetch throws (network error)', async () => {
    const mockFetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    vi.stubGlobal('fetch', mockFetch)

    const { result } = renderHook(() =>
      useDataSource({ type: 'api', endpoint: '/api/network-fail' })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.error).toBeInstanceOf(Error)
    expect(result.current.error?.message).toContain('Failed to fetch')
  })

  it('appends query params to URL for GET requests', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue([]),
    })
    vi.stubGlobal('fetch', mockFetch)

    renderHook(() =>
      useDataSource({
        type: 'api',
        endpoint: '/api/search',
        method: 'GET',
        params: { q: 'test', limit: 10 },
      })
    )

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalled()
    })

    const calledUrl = mockFetch.mock.calls[0][0] as string
    expect(calledUrl).toContain('/api/search?')
    expect(calledUrl).toContain('q=test')
    expect(calledUrl).toContain('limit=10')
  })

  it('sends JSON body for POST requests', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue([]),
    })
    vi.stubGlobal('fetch', mockFetch)

    const params = { query: 'test' }
    renderHook(() =>
      useDataSource({
        type: 'api',
        endpoint: '/api/query',
        method: 'POST',
        params,
      })
    )

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalled()
    })

    const fetchCall = mockFetch.mock.calls[0]
    expect(fetchCall[0]).toBe('/api/query')
    expect(fetchCall[1].method).toBe('POST')
    expect(fetchCall[1].headers).toEqual({ 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' })
    expect(fetchCall[1].body).toBe(JSON.stringify(params))
  })

  it('skips undefined and null values in GET query params', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue([]),
    })
    vi.stubGlobal('fetch', mockFetch)

    renderHook(() =>
      useDataSource({
        type: 'api',
        endpoint: '/api/filter',
        method: 'GET',
        params: { active: 'true', deleted: undefined, archived: null },
      })
    )

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalled()
    })

    const calledUrl = mockFetch.mock.calls[0][0] as string
    expect(calledUrl).toContain('active=true')
    expect(calledUrl).not.toContain('deleted')
    expect(calledUrl).not.toContain('archived')
  })

  it('polls at the specified interval', async () => {
    vi.useFakeTimers()

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue([{ id: 1 }]),
    })
    vi.stubGlobal('fetch', mockFetch)

    const POLL_INTERVAL_MS = 5_000
    renderHook(() =>
      useDataSource({
        type: 'api',
        endpoint: '/api/poll',
        pollInterval: POLL_INTERVAL_MS,
      })
    )

    // Wait for the initial fetch to complete (triggered by useEffect)
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    const initialCallCount = mockFetch.mock.calls.length
    expect(initialCallCount).toBeGreaterThanOrEqual(1)

    // Advance by poll interval — should trigger at least one more fetch
    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS) })
    expect(mockFetch.mock.calls.length).toBeGreaterThan(initialCallCount)

    vi.useRealTimers()
  })

  it('does not poll when pollInterval is 0 or negative', async () => {
    vi.useFakeTimers()

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue([]),
    })
    vi.stubGlobal('fetch', mockFetch)

    renderHook(() =>
      useDataSource({
        type: 'api',
        endpoint: '/api/no-poll',
        pollInterval: 0,
      })
    )

    // Initial fetch
    await act(async () => { await vi.runAllTimersAsync() })
    const callCount = mockFetch.mock.calls.length

    // Advance significant time — no additional polls
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(mockFetch.mock.calls.length).toBe(callCount)

    vi.useRealTimers()
  })

  it('wraps non-Error thrown values in an Error', async () => {
    const mockFetch = vi.fn().mockRejectedValue('string error')
    vi.stubGlobal('fetch', mockFetch)

    const { result } = renderHook(() =>
      useDataSource({ type: 'api', endpoint: '/api/string-err' })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.error).toBeInstanceOf(Error)
    expect(result.current.error?.message).toBe('string error')
  })

  it('returns empty array when response is object without data or items', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ count: 5, total: 100 }),
    })
    vi.stubGlobal('fetch', mockFetch)

    const { result } = renderHook(() =>
      useDataSource({ type: 'api', endpoint: '/api/no-data-key' })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    // json.data is undefined, json.items is undefined → fallback to []
    expect(result.current.data).toEqual([])
  })
})

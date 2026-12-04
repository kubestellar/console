import { describe, it, expect, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { registerDataHook } from '../useDataSource'
import useDataSource from '../useDataSource'

/**
 * Tests for the useDataSource hook — Part 2 of the split.
 *
 * Covers the hook/static/context/skip data-source types: resolution of
 * registered hooks, static passthrough, the not-yet-implemented context
 * error, and the skip option's EMPTY_RESULT short-circuit.
 *
 * Registry behaviour lives in useDataSource.registry.test.ts; the api type
 * (fetch, response unwrapping and polling) lives in
 * useDataSource.api.test.ts.
 */

vi.mock('../../../../../hooks/mcp/shared', () => ({
  agentFetch: (...args: unknown[]) => globalThis.fetch(...(args as [RequestInfo, RequestInit?])),
  clusterCacheRef: { clusters: [] },
  REFRESH_INTERVAL_MS: 120_000,
  CLUSTER_POLL_INTERVAL_MS: 60_000,
}))

// ---------------------------------------------------------------------------
// useDataSource — hook type
// ---------------------------------------------------------------------------

describe('useDataSource — hook type', () => {
  it('returns loading result when hook is not yet registered', () => {
    const { result } = renderHook(() =>
      useDataSource({ type: 'hook', hook: 'nonExistentHook_xyz_abc' })
    )

    expect(result.current.data).toBeUndefined()
    expect(result.current.isLoading).toBe(true)
    expect(result.current.error).toBeNull()
  })

  it('returns data from a registered hook', () => {
    const testData = [{ id: 1, name: 'test' }]
    const mockHook = vi.fn().mockReturnValue({
      data: testData,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    })
    registerDataHook('useRegisteredTest', mockHook)

    const { result } = renderHook(() =>
      useDataSource({ type: 'hook', hook: 'useRegisteredTest' })
    )

    expect(result.current.data).toEqual(testData)
    expect(result.current.isLoading).toBe(false)
    expect(result.current.error).toBeNull()
  })

  it('passes params to the registered hook', () => {
    const mockHook = vi.fn().mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
    })
    registerDataHook('useParamsTest', mockHook)

    const params = { namespace: 'kube-system', limit: 100 }
    renderHook(() =>
      useDataSource({ type: 'hook', hook: 'useParamsTest', params })
    )

    expect(mockHook).toHaveBeenCalledWith(params)
  })

  it('provides a no-op refetch when hook does not return refetch', () => {
    const mockHook = vi.fn().mockReturnValue({
      data: [1],
      isLoading: false,
      error: null,
      // no refetch property
    })
    registerDataHook('useNoRefetchTest', mockHook)

    const { result } = renderHook(() =>
      useDataSource({ type: 'hook', hook: 'useNoRefetchTest' })
    )

    expect(typeof result.current.refetch).toBe('function')
    // Should not throw
    result.current.refetch()
  })

  // Issues 9356 and 9357: hooks that report demo-fallback state must
  // propagate that through useDataSource so UnifiedCard can show the Demo
  // badge only for actual demo output.
  it('propagates isDemoData: true from hook return value', () => {
    const mockHook = vi.fn().mockReturnValue({
      data: [{ id: 'demo' }],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
      isDemoData: true,
    })
    registerDataHook('useDemoDataTrueTest', mockHook)

    const { result } = renderHook(() =>
      useDataSource({ type: 'hook', hook: 'useDemoDataTrueTest' })
    )

    expect(result.current.isDemoData).toBe(true)
  })

  it('propagates isDemoData: false from hook return value', () => {
    const mockHook = vi.fn().mockReturnValue({
      data: [{ id: 'live' }],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
      isDemoData: false,
    })
    registerDataHook('useDemoDataFalseTest', mockHook)

    const { result } = renderHook(() =>
      useDataSource({ type: 'hook', hook: 'useDemoDataFalseTest' })
    )

    expect(result.current.isDemoData).toBe(false)
  })

  it('returns isDemoData: undefined when hook does not report it', () => {
    const mockHook = vi.fn().mockReturnValue({
      data: [{ id: 1 }],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
      // no isDemoData property - hook doesn't know its demo status
    })
    registerDataHook('useNoDemoDataTest', mockHook)

    const { result } = renderHook(() =>
      useDataSource({ type: 'hook', hook: 'useNoDemoDataTest' })
    )

    // When undefined, UnifiedCard falls back to the card config's isDemoData.
    expect(result.current.isDemoData).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// useDataSource — static type
// ---------------------------------------------------------------------------

describe('useDataSource — static type', () => {
  it('returns static data immediately with no loading', () => {
    const staticData = [{ id: 1 }, { id: 2 }]
    const { result } = renderHook(() =>
      useDataSource({ type: 'static', data: staticData })
    )

    expect(result.current.data).toEqual(staticData)
    expect(result.current.isLoading).toBe(false)
    expect(result.current.error).toBeNull()
  })

  it('returns EMPTY_RESULT when static data is undefined (optional data)', () => {
    const { result } = renderHook(() =>
      useDataSource({ type: 'static' })
    )

    // data is undefined → config.data ?? null → null → EMPTY_RESULT
    expect(result.current.data).toBeUndefined()
    expect(result.current.isLoading).toBe(false)
    expect(result.current.error).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// useDataSource — context type
// ---------------------------------------------------------------------------

describe('useDataSource — context type', () => {
  it('returns error for context data source (not yet implemented)', () => {
    const { result } = renderHook(() =>
      useDataSource({ type: 'context', contextKey: 'myContext' })
    )

    expect(result.current.data).toBeUndefined()
    expect(result.current.isLoading).toBe(false)
    expect(result.current.error).toBeInstanceOf(Error)
    expect(result.current.error?.message).toContain('Context data source not yet implemented')
    expect(result.current.error?.message).toContain('myContext')
  })
})

// ---------------------------------------------------------------------------
// useDataSource — skip option
// ---------------------------------------------------------------------------

describe('useDataSource — skip option', () => {
  it('returns EMPTY_RESULT when skip is true for hook type', () => {
    const mockHook = vi.fn().mockReturnValue({
      data: [1, 2, 3],
      isLoading: false,
      error: null,
    })
    registerDataHook('useSkipTest', mockHook)

    const { result } = renderHook(() =>
      useDataSource({ type: 'hook', hook: 'useSkipTest' }, { skip: true })
    )

    expect(result.current.data).toBeUndefined()
    expect(result.current.isLoading).toBe(false)
    expect(result.current.error).toBeNull()
  })

  it('returns EMPTY_RESULT when skip is true for static type', () => {
    const { result } = renderHook(() =>
      useDataSource({ type: 'static', data: [1, 2] }, { skip: true })
    )

    expect(result.current.data).toBeUndefined()
    expect(result.current.isLoading).toBe(false)
  })

  it('returns EMPTY_RESULT when skip is true for api type', () => {
    const { result } = renderHook(() =>
      useDataSource({ type: 'api', endpoint: '/test' }, { skip: true })
    )

    expect(result.current.data).toBeUndefined()
    expect(result.current.isLoading).toBe(false)
    expect(result.current.error).toBeNull()
  })

  it('returns EMPTY_RESULT when skip is true for context type', () => {
    const { result } = renderHook(() =>
      useDataSource({ type: 'context', contextKey: 'key' }, { skip: true })
    )

    expect(result.current.data).toBeUndefined()
    expect(result.current.isLoading).toBe(false)
    expect(result.current.error).toBeNull()
  })
})

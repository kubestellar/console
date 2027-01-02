import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'

/**
 * Tests for the useKyverno hook — Part 3 of the split.
 *
 * Covers persistence and lifecycle: the localStorage cache (save on
 * completion, synchronous load on mount), the auto-refresh interval for
 * reachable clusters (and its absence in demo mode) plus cleanup on unmount,
 * and registration/unregistration of the mode-transition refetch and
 * cache-reset callbacks.
 *
 * Status building lives in useKyverno.statuses.test.ts; PolicyReports
 * violation counting lives in useKyverno.reports.test.ts; error handling and
 * fallback defaults live in useKyverno.test.ts.
 */

// ---------------------------------------------------------------------------
// Mock control variables -- toggled from individual tests
// ---------------------------------------------------------------------------

let mockDemoMode = false
let mockAllClusters: Array<{ name: string; reachable?: boolean }> = []
const mockExec = vi.fn()

// ---------------------------------------------------------------------------
// Mocks -- prevent real WebSocket/fetch activity
// ---------------------------------------------------------------------------

vi.mock('../useMCP', () => ({
  useClusters: () => ({
    clusters: mockAllClusters,
    deduplicatedClusters: mockAllClusters,
  }),
}))

vi.mock('../../lib/kubectlProxy', () => ({
  kubectlProxy: { exec: (...args: unknown[]) => mockExec(...args) },
}))

vi.mock('../useDemoMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../useDemoMode')>()),
  useDemoMode: () => ({
    isDemoMode: mockDemoMode,
    toggleDemoMode: vi.fn(),
    setDemoMode: vi.fn(),
  }),
}))

vi.mock('../../lib/modeTransition', () => ({
  registerRefetch: vi.fn(() => vi.fn()),
  registerCacheReset: vi.fn(),
  unregisterCacheReset: vi.fn(),
}))

// settledWithConcurrency: execute all task functions immediately and resolve
vi.mock('../../lib/utils/concurrency', () => ({
  settledWithConcurrency: vi.fn(
    async (tasks: Array<() => Promise<unknown>>) => {
      const results = []
      for (const task of tasks) {
        try {
          const value = await task()
          results.push({ status: 'fulfilled', value })
        } catch (reason: unknown) {
          results.push({ status: 'rejected', reason })
        }
      }
      return results
    },
  ),
}))

// ---------------------------------------------------------------------------
// Import the hook under test AFTER mocks are defined
// ---------------------------------------------------------------------------

import { useKyverno } from '../useKyverno'
import {
  registerRefetch,
  registerCacheReset,
  unregisterCacheReset,
} from '../../lib/modeTransition'
import { STORAGE_KEY_KYVERNO_CACHE, STORAGE_KEY_KYVERNO_CACHE_TIME } from '../../lib/constants/storage'

// ---------------------------------------------------------------------------
// Setup / Teardown
//
// shouldAdvanceTime: true lets real wall-clock drive timer ticks so that
// waitFor() (which uses setTimeout internally) works normally, while still
// intercepting setInterval/clearInterval for spying & cleanup assertions.
// The 120 000 ms polling interval will never fire during these sub-second
// tests, so there is no timer-hang risk.
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  localStorage.clear()
  mockDemoMode = false
  mockAllClusters = []
  mockExec.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function kubectlOk(output: string) {
  return { exitCode: 0, output }
}

function kubectlFail(output = '') {
  return { exitCode: 1, output }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useKyverno', () => {
  // ── 11. Cache: saves to localStorage ───────────────────────────────────

  it('saves completed statuses to localStorage cache', async () => {
    mockDemoMode = false
    mockAllClusters = [{ name: 'cached-cluster', reachable: true }]

    let callIdx = 0
    mockExec.mockImplementation(() => {
      callIdx++
      switch (callIdx) {
        case 1: return Promise.resolve(kubectlOk('crd/clusterpolicies.kyverno.io'))
        case 2: return Promise.resolve(kubectlOk(JSON.stringify({ items: [] })))
        case 3: return Promise.resolve(kubectlOk(JSON.stringify({ items: [] })))
        case 4: return Promise.resolve(kubectlOk(JSON.stringify({ items: [] })))
        case 5: return Promise.resolve(kubectlOk(JSON.stringify({ items: [] })))
        default: return Promise.resolve(kubectlFail())
      }
    })

    const { result, unmount } = renderHook(() => useKyverno())

    await waitFor(() => {
      expect(result.current.lastRefresh).not.toBeNull()
    })

    const cachedStr = localStorage.getItem(STORAGE_KEY_KYVERNO_CACHE)
    expect(cachedStr).not.toBeNull()
    const cached = JSON.parse(cachedStr!)
    expect(cached).toHaveProperty('cached-cluster')

    const cacheTime = localStorage.getItem(STORAGE_KEY_KYVERNO_CACHE_TIME)
    expect(cacheTime).not.toBeNull()

    unmount()
  })

  // ── 12. Cache: loads from localStorage on mount ────────────────────────

  it('loads cached data on mount and skips initial loading state', () => {
    const cachedStatuses = {
      'pre-cached': {
        cluster: 'pre-cached',
        installed: true,
        loading: false,
        policies: [],
        reports: [],
        totalPolicies: 5,
        totalViolations: 3,
        enforcingCount: 2,
        auditCount: 3,
      },
    }
    const cacheTimestamp = Date.now() - 30_000
    localStorage.setItem(STORAGE_KEY_KYVERNO_CACHE, JSON.stringify(cachedStatuses))
    localStorage.setItem(STORAGE_KEY_KYVERNO_CACHE_TIME, cacheTimestamp.toString())

    const { result, unmount } = renderHook(() => useKyverno())

    // Cached data is loaded synchronously via useRef(loadFromCache())
    expect(result.current.isLoading).toBe(false)
    expect(result.current.statuses).toHaveProperty('pre-cached')
    expect(result.current.lastRefresh).toBeInstanceOf(Date)

    unmount()
  })

  // #26907 — a corrupted kyverno cache must be surfaced to the user
  // (critical storage-error event ErrorToastListener toasts), not
  // console-only.
  it('dispatches a critical storage-error when the cache fails to parse', () => {
    localStorage.setItem(STORAGE_KEY_KYVERNO_CACHE, 'NOT_VALID_JSON')
    localStorage.setItem(STORAGE_KEY_KYVERNO_CACHE_TIME, Date.now().toString())

    const onStorageError = vi.fn()
    window.addEventListener('storage-error', onStorageError)
    try {
      const { result } = renderHook(() => useKyverno())

      // Should fall back to empty state, not crash
      expect(result.current.statuses).toEqual({})
      expect(onStorageError).toHaveBeenCalledTimes(1)
      const detail = (onStorageError.mock.calls[0][0] as CustomEvent).detail
      expect(detail.severity).toBe('critical')
      expect(detail.operation).toBe('parse')
    } finally {
      window.removeEventListener('storage-error', onStorageError)
    }
  })

  // ── 13. Auto-refresh interval ──────────────────────────────────────────

  it('sets up auto-refresh interval for reachable clusters and clears on unmount', () => {
    mockDemoMode = false
    mockAllClusters = [{ name: 'auto-ref', reachable: true }]
    mockExec.mockResolvedValue(kubectlFail())

    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval')

    const { unmount } = renderHook(() => useKyverno())

    expect(setIntervalSpy).toHaveBeenCalled()

    unmount()

    expect(clearIntervalSpy).toHaveBeenCalled()
  })

  it('does NOT set up polling auto-refresh in demo mode', () => {
    mockDemoMode = true
    mockAllClusters = []

    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')

    const { unmount } = renderHook(() => useKyverno())

    // The polling useEffect returns early in demo mode
    /** Refresh interval = 120 000 ms */
    const REFRESH_INTERVAL_MS = 120_000
    const pollingCalls = setIntervalSpy.mock.calls.filter(
      call => call[1] === REFRESH_INTERVAL_MS,
    )
    expect(pollingCalls).toHaveLength(0)

    unmount()
  })

  // ── 14. Mode transition registration ───────────────────────────────────

  it('registers and unregisters cache reset and refetch on mount/unmount', () => {
    const { unmount } = renderHook(() => useKyverno())

    expect(registerCacheReset).toHaveBeenCalledWith('kyverno', expect.any(Function))
    expect(registerRefetch).toHaveBeenCalledWith('kyverno', expect.any(Function))

    unmount()

    expect(unregisterCacheReset).toHaveBeenCalledWith('kyverno')
  })
})

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'

/**
 * Tests for the useKyverno hook — error handling and fallback defaults
 * (Part 4 of the split, kept in the original file path so existing
 * references keep working).
 *
 * Covers kubectlProxy.exec rejection handling, filtering of unreachable
 * clusters, error status when the CRD exists but the ClusterPolicies fetch
 * fails, and the default category/description/status/background values used
 * when policy annotations are missing.
 *
 * Status building lives in useKyverno.statuses.test.ts; PolicyReports
 * violation counting lives in useKyverno.reports.test.ts; caching, polling
 * and mode-transition registration live in useKyverno.cache-polling.test.ts.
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
  // ── 15. Error handling ─────────────────────────────────────────────────

  it('handles kubectlProxy.exec rejection gracefully and sets hasErrors', async () => {
    mockDemoMode = false
    mockAllClusters = [{ name: 'err-cluster', reachable: true }]

    mockExec.mockRejectedValue(new Error('Connection refused'))

    const { result, unmount } = renderHook(() => useKyverno())

    await waitFor(() => {
      expect(result.current.lastRefresh).not.toBeNull()
    })

    const status = result.current.statuses['err-cluster']
    expect(status).toBeDefined()
    expect(status.installed).toBe(false)
    expect(status.error).toBe('Connection refused')
    expect(result.current.hasErrors).toBe(true)

    unmount()
  })

  // ── 16. Filters out unreachable clusters ───────────────────────────────

  it('only processes reachable clusters', async () => {
    mockDemoMode = false
    mockAllClusters = [
      { name: 'reachable', reachable: true },
      { name: 'unreachable', reachable: false },
    ]
    mockExec.mockResolvedValue(kubectlFail())

    const { result, unmount } = renderHook(() => useKyverno())

    await waitFor(() => {
      expect(result.current.lastRefresh).not.toBeNull()
    })

    expect(result.current.totalClusters).toBe(1)
    expect(result.current.statuses).toHaveProperty('reachable')
    expect(result.current.statuses).not.toHaveProperty('unreachable')

    unmount()
  })

  // ── 17. ClusterPolicy fetch failure returns error status ───────────────

  it('returns error when CRD exists but ClusterPolicies fetch fails', async () => {
    mockDemoMode = false
    mockAllClusters = [{ name: 'fetch-fail', reachable: true }]

    let callIdx = 0
    mockExec.mockImplementation(() => {
      callIdx++
      if (callIdx === 1) return Promise.resolve(kubectlOk('crd/clusterpolicies.kyverno.io'))
      if (callIdx === 2) return Promise.resolve(kubectlFail('forbidden'))
      return Promise.resolve(kubectlFail())
    })

    const { result, unmount } = renderHook(() => useKyverno())

    await waitFor(() => {
      expect(result.current.lastRefresh).not.toBeNull()
    })

    const status = result.current.statuses['fetch-fail']
    expect(status).toBeDefined()
    expect(status.installed).toBe(true)
    expect(status.error).toBe('forbidden')

    unmount()
  })

  // ── 18. Default category and description when annotations missing ──────

  it('defaults category to "Other" when annotations are missing', async () => {
    mockDemoMode = false
    mockAllClusters = [{ name: 'no-annot', reachable: true }]

    const cpData = {
      items: [
        {
          metadata: { name: 'plain-policy' },
          spec: {},
        },
      ],
    }

    let callIdx = 0
    mockExec.mockImplementation(() => {
      callIdx++
      switch (callIdx) {
        case 1: return Promise.resolve(kubectlOk('crd/clusterpolicies.kyverno.io'))
        case 2: return Promise.resolve(kubectlOk(JSON.stringify(cpData)))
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

    const status = result.current.statuses['no-annot']
    expect(status.policies[0].category).toBe('Other')
    expect(status.policies[0].description).toBe('')
    // Default validationFailureAction is Audit
    expect(status.policies[0].status).toBe('audit')
    // Default background is true (spec.background !== false)
    expect(status.policies[0].background).toBe(true)

    unmount()
  })
})

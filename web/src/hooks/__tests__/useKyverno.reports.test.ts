import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'

/**
 * Tests for the useKyverno hook — Part 2 of the split.
 *
 * Covers violation reporting: aggregation of PolicyReports and
 * ClusterPolicyReports into per-policy violation counts, totalViolations and
 * the per-cluster report summaries.
 *
 * Status building lives in useKyverno.statuses.test.ts; caching, polling and
 * mode-transition registration live in useKyverno.cache-polling.test.ts;
 * error handling and fallback defaults live in useKyverno.test.ts.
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
  // ── 9. PolicyReports -- violation counting ─────────────────────────────

  it('populates violation counts from PolicyReports', async () => {
    mockDemoMode = false
    mockAllClusters = [{ name: 'report-cluster', reachable: true }]

    const cpData = {
      items: [
        {
          metadata: { name: 'require-labels', annotations: {} },
          spec: { validationFailureAction: 'Audit' },
        },
      ],
    }

    const reportData = {
      items: [
        {
          metadata: { name: 'polr-default', namespace: 'default' },
          summary: { pass: 10, fail: 3, warn: 1, error: 0, skip: 2 },
          results: [
            { policy: 'require-labels', rule: 'check-labels', result: 'fail' },
            { policy: 'require-labels', rule: 'check-labels', result: 'fail' },
            { policy: 'unknown-policy', rule: 'r1', result: 'fail' },
          ],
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
        case 4: return Promise.resolve(kubectlOk(JSON.stringify(reportData)))
        case 5: return Promise.resolve(kubectlOk(JSON.stringify({ items: [] })))
        default: return Promise.resolve(kubectlFail())
      }
    })

    const { result, unmount } = renderHook(() => useKyverno())

    await waitFor(() => {
      expect(result.current.lastRefresh).not.toBeNull()
    })

    const status = result.current.statuses['report-cluster']
    expect(status.totalViolations).toBe(3)
    const policy = status.policies.find(p => p.name === 'require-labels')
    expect(policy).toBeDefined()
    expect(policy!.violations).toBe(2)

    expect(status.reports).toHaveLength(1)
    expect(status.reports[0].pass).toBe(10)
    expect(status.reports[0].fail).toBe(3)

    unmount()
  })

  // ── 10. ClusterPolicyReports also contribute to violations ─────────────

  it('counts violations from ClusterPolicyReports', async () => {
    mockDemoMode = false
    mockAllClusters = [{ name: 'cpr-cluster', reachable: true }]

    const cpData = {
      items: [
        {
          metadata: { name: 'disallow-priv', annotations: {} },
          spec: { validationFailureAction: 'Enforce' },
        },
      ],
    }

    const clusterReportData = {
      items: [
        {
          metadata: { name: 'cpolr-1', namespace: '' },
          summary: { pass: 5, fail: 4, warn: 0, error: 0, skip: 0 },
          results: [
            { policy: 'disallow-priv', rule: 'r1', result: 'fail' },
            { policy: 'disallow-priv', rule: 'r2', result: 'fail' },
            { policy: 'disallow-priv', rule: 'r3', result: 'fail' },
          ],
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
        case 5: return Promise.resolve(kubectlOk(JSON.stringify(clusterReportData)))
        default: return Promise.resolve(kubectlFail())
      }
    })

    const { result, unmount } = renderHook(() => useKyverno())

    await waitFor(() => {
      expect(result.current.lastRefresh).not.toBeNull()
    })

    const status = result.current.statuses['cpr-cluster']
    expect(status.totalViolations).toBe(4)
    const policy = status.policies.find(p => p.name === 'disallow-priv')
    expect(policy!.violations).toBe(3)

    unmount()
  })
})

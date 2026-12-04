import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'

/**
 * Tests for the useKyverno hook — Part 1 of the split.
 *
 * Covers status building: the returned shape, demo mode (with and without
 * clusters), the loading state, real-mode detection of the Kyverno CRD, and
 * parsing of ClusterPolicies and namespaced Policies into per-cluster
 * statuses.
 *
 * PolicyReports violation counting lives in useKyverno.reports.test.ts;
 * caching, polling and mode-transition registration live in
 * useKyverno.cache-polling.test.ts; error handling and fallback defaults
 * live in useKyverno.test.ts.
 */

// ---------------------------------------------------------------------------
// Mock control variables -- toggled from individual tests
// ---------------------------------------------------------------------------

let mockDemoMode = false
let mockClustersLoading = false
let mockAllClusters: Array<{ name: string; reachable?: boolean }> = []
const mockExec = vi.fn()

// ---------------------------------------------------------------------------
// Mocks -- prevent real WebSocket/fetch activity
// ---------------------------------------------------------------------------

vi.mock('../useMCP', () => ({
  useClusters: () => ({
    clusters: mockAllClusters,
    deduplicatedClusters: mockAllClusters,
    isLoading: mockClustersLoading,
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
  mockClustersLoading = false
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
  // ── 1. Shape / exports ──────────────────────────────────────────────────

  it('returns expected shape with all fields', () => {
    const { result, unmount } = renderHook(() => useKyverno())

    expect(result.current).toHaveProperty('statuses')
    expect(result.current).toHaveProperty('isLoading')
    expect(result.current).toHaveProperty('isRefreshing')
    expect(result.current).toHaveProperty('lastRefresh')
    expect(result.current).toHaveProperty('installed')
    expect(result.current).toHaveProperty('hasErrors')
    expect(result.current).toHaveProperty('isDemoData')
    expect(result.current).toHaveProperty('clustersChecked')
    expect(result.current).toHaveProperty('totalClusters')
    expect(result.current).toHaveProperty('refetch')
    expect(typeof result.current.refetch).toBe('function')

    unmount()
  })

  // ── 2. Demo mode -- no clusters ────────────────────────────────────────

  it('returns demo data with default cluster names when no clusters exist in demo mode', async () => {
    mockDemoMode = true
    mockAllClusters = []

    const { result, unmount } = renderHook(() => useKyverno())

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    // Default demo clusters: us-east-1, eu-central-1, us-west-2
    const keys = Object.keys(result.current.statuses)
    expect(keys).toEqual(
      expect.arrayContaining(['us-east-1', 'eu-central-1', 'us-west-2']),
    )
    expect(result.current.isDemoData).toBe(true)
    expect(result.current.lastRefresh).toBeInstanceOf(Date)

    // Demo statuses should have policies
    for (const status of Object.values(result.current.statuses)) {
      expect(status.installed).toBe(true)
      expect(status.loading).toBe(false)
      expect(status.policies.length).toBeGreaterThan(0)
      expect(status.totalPolicies).toBeGreaterThan(0)
    }

    unmount()
  })

  // ── 3. Demo mode -- with clusters ──────────────────────────────────────

  it('uses actual cluster names for demo data when reachable clusters exist', async () => {
    mockDemoMode = true
    mockAllClusters = [
      { name: 'prod-east', reachable: true },
      { name: 'prod-west', reachable: true },
    ]

    const { result, unmount } = renderHook(() => useKyverno())

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(Object.keys(result.current.statuses)).toEqual(
      expect.arrayContaining(['prod-east', 'prod-west']),
    )
    expect(result.current.clustersChecked).toBe(2)

    unmount()
  })

  it('refreshes demo statuses when cluster names change but the count stays the same', async () => {
    mockDemoMode = true
    mockAllClusters = [
      { name: 'live-east', reachable: true },
      { name: 'live-west', reachable: true },
    ]

    const { result, rerender, unmount } = renderHook(() => useKyverno())

    await waitFor(() => {
      expect(Object.keys(result.current.statuses)).toEqual(
        expect.arrayContaining(['live-east', 'live-west']),
      )
    })

    mockAllClusters = [
      { name: 'demo-east', reachable: true },
      { name: 'demo-west', reachable: true },
    ]
    rerender()

    await waitFor(() => {
      expect(Object.keys(result.current.statuses)).toEqual(
        expect.arrayContaining(['demo-east', 'demo-west']),
      )
    })
    expect(result.current.statuses['live-east']).toBeUndefined()
    expect(result.current.statuses['live-west']).toBeUndefined()

    unmount()
  })

  // ── 4. No clusters, not demo mode -- clusters still loading ────────────

  it('stays in loading state while clusters are still loading', () => {
    mockDemoMode = false
    mockAllClusters = []
    mockClustersLoading = true

    const { result, unmount } = renderHook(() => useKyverno())

    // When no cached data and clusters still loading, isLoading stays true
    expect(result.current.isLoading).toBe(true)

    unmount()
  })

  // ── 5. No clusters, not demo mode, clusters done loading ───────────────

  it('returns empty statuses when no clusters exist and not in demo mode', async () => {
    mockDemoMode = false
    mockAllClusters = []
    mockClustersLoading = false

    const { result, unmount } = renderHook(() => useKyverno())

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(Object.keys(result.current.statuses)).toHaveLength(0)

    unmount()
  })

  // ── 6. Real mode -- kyverno not installed ──────────────────────────────

  it('marks installed=false when Kyverno CRD is not found', async () => {
    mockDemoMode = false
    mockAllClusters = [{ name: 'no-kyverno', reachable: true }]

    mockExec.mockResolvedValue(kubectlFail())

    const { result, unmount } = renderHook(() => useKyverno())

    await waitFor(() => {
      expect(result.current.lastRefresh).not.toBeNull()
    })

    const status = result.current.statuses['no-kyverno']
    expect(status).toBeDefined()
    expect(status.installed).toBe(false)
    expect(status.policies).toHaveLength(0)
    expect(result.current.installed).toBe(false)

    unmount()
  })

  // ── 7. Real mode -- kyverno installed, fetch ClusterPolicies ───────────

  it('fetches and parses ClusterPolicies when Kyverno is installed', async () => {
    mockDemoMode = false
    mockAllClusters = [{ name: 'live-cluster', reachable: true }]

    const clusterPoliciesData = {
      items: [
        {
          metadata: {
            name: 'disallow-privileged',
            annotations: {
              'policies.kyverno.io/category': 'Pod Security',
              'policies.kyverno.io/description': 'Disallow privileged containers',
            },
          },
          spec: {
            validationFailureAction: 'Enforce',
            background: true,
          },
        },
        {
          metadata: {
            name: 'require-labels',
            annotations: {
              'policies.kyverno.io/category': 'Best Practices',
              'policies.kyverno.io/description': 'Require app labels',
            },
          },
          spec: {
            validationFailureAction: 'Audit',
            background: false,
          },
        },
      ],
    }

    let callIdx = 0
    mockExec.mockImplementation(() => {
      callIdx++
      switch (callIdx) {
        case 1: // CRD check
          return Promise.resolve(kubectlOk('crd/clusterpolicies.kyverno.io'))
        case 2: // ClusterPolicies fetch
          return Promise.resolve(kubectlOk(JSON.stringify(clusterPoliciesData)))
        case 3: // Namespaced Policies fetch
          return Promise.resolve(kubectlOk(JSON.stringify({ items: [] })))
        case 4: // PolicyReports
          return Promise.resolve(kubectlOk(JSON.stringify({ items: [] })))
        case 5: // ClusterPolicyReports
          return Promise.resolve(kubectlOk(JSON.stringify({ items: [] })))
        default:
          return Promise.resolve(kubectlFail())
      }
    })

    const { result, unmount } = renderHook(() => useKyverno())

    await waitFor(() => {
      expect(result.current.lastRefresh).not.toBeNull()
    })

    const status = result.current.statuses['live-cluster']
    expect(status).toBeDefined()
    expect(status.installed).toBe(true)
    expect(status.totalPolicies).toBe(2)
    expect(status.enforcingCount).toBe(1)
    expect(status.auditCount).toBe(1)

    const enforcePolicy = status.policies.find(p => p.name === 'disallow-privileged')
    expect(enforcePolicy).toBeDefined()
    expect(enforcePolicy!.status).toBe('enforcing')
    expect(enforcePolicy!.kind).toBe('ClusterPolicy')
    expect(enforcePolicy!.category).toBe('Pod Security')
    expect(enforcePolicy!.background).toBe(true)

    const auditPolicy = status.policies.find(p => p.name === 'require-labels')
    expect(auditPolicy).toBeDefined()
    expect(auditPolicy!.status).toBe('audit')
    expect(auditPolicy!.background).toBe(false)

    unmount()
  })

  // ── 8. Namespaced policies ─────────────────────────────────────────────

  it('fetches namespaced Policies alongside ClusterPolicies', async () => {
    mockDemoMode = false
    mockAllClusters = [{ name: 'ns-cluster', reachable: true }]

    const nsPolicy = {
      items: [
        {
          metadata: {
            name: 'ns-restrict',
            namespace: 'production',
            annotations: {},
          },
          spec: { validationFailureAction: 'Enforce', background: true },
        },
      ],
    }

    let callIdx = 0
    mockExec.mockImplementation(() => {
      callIdx++
      switch (callIdx) {
        case 1: return Promise.resolve(kubectlOk('crd/clusterpolicies.kyverno.io'))
        case 2: return Promise.resolve(kubectlOk(JSON.stringify({ items: [] }))) // ClusterPolicies
        case 3: return Promise.resolve(kubectlOk(JSON.stringify(nsPolicy))) // Namespaced
        case 4: return Promise.resolve(kubectlOk(JSON.stringify({ items: [] }))) // PolicyReports
        case 5: return Promise.resolve(kubectlOk(JSON.stringify({ items: [] }))) // ClusterPolicyReports
        default: return Promise.resolve(kubectlFail())
      }
    })

    const { result, unmount } = renderHook(() => useKyverno())

    await waitFor(() => {
      expect(result.current.lastRefresh).not.toBeNull()
    })

    const status = result.current.statuses['ns-cluster']
    expect(status.policies).toHaveLength(1)
    expect(status.policies[0].kind).toBe('Policy')
    expect(status.policies[0].namespace).toBe('production')
    expect(status.policies[0].status).toBe('enforcing')

    unmount()
  })
})

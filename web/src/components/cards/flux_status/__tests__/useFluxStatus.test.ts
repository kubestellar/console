import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'

const mockUseCache = vi.fn()
const mockUseCardLoadingState = vi.fn()
const mockAuthFetch = vi.fn()

vi.mock('../../../../lib/cache', () => ({
  useCache: (args: Record<string, unknown>) => mockUseCache(args),
}))

vi.mock('../../../../lib/api', () => ({
  authFetch: (...args: unknown[]) => mockAuthFetch(...args),
}))

vi.mock('../../CardDataContext', () => ({
  useCardLoadingState: (args: Record<string, unknown>) => mockUseCardLoadingState(args),
}))

import { useFluxStatus, __testables } from '../useFluxStatus'
import { FLUX_DEMO_DATA } from '../demoData'
import type { FluxResourceStatus } from '../demoData'

const refetch = vi.fn(async () => {})

const syncedSource: FluxResourceStatus = {
  kind: 'GitRepository',
  name: 'flux-system',
  namespace: 'flux-system',
  cluster: 'dev',
  ready: true,
  revision: 'main@sha1:abc',
}

const syncedKustomization: FluxResourceStatus = {
  kind: 'Kustomization',
  name: 'apps',
  namespace: 'flux-system',
  cluster: 'dev',
  ready: true,
  revision: 'main@sha1:abc',
}

const failedKustomization: FluxResourceStatus = {
  kind: 'Kustomization',
  name: 'monitoring',
  namespace: 'flux-system',
  cluster: 'dev',
  ready: false,
  reason: 'ReconciliationFailed',
}

const HEALTHY_DATA = __testables.buildFluxStatus(
  [syncedSource],
  [syncedKustomization],
  [],
)

const DEGRADED_DATA = __testables.buildFluxStatus(
  [syncedSource],
  [syncedKustomization, failedKustomization],
  [],
)

const NOT_INSTALLED_DATA = __testables.buildFluxStatus([], [], [])

function lastLoadingStateCall() {
  const calls = mockUseCardLoadingState.mock.calls
  return calls[calls.length - 1][0] as Record<string, unknown>
}

describe('useFluxStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUseCache.mockReturnValue({
      data: HEALTHY_DATA,
      isLoading: false,
      isRefreshing: false,
      isFailed: false,
      consecutiveFailures: 0,
      isDemoFallback: false,
      refetch,
    })
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: false })
  })

  it('uses gitops cache category for Flux status', () => {
    renderHook(() => useFluxStatus())

    expect(mockUseCache).toHaveBeenCalledWith(expect.objectContaining({
      key: 'flux-status',
      category: 'gitops',
    }))
  })

  it('returns healthy data when all resources are ready', () => {
    const { result } = renderHook(() => useFluxStatus())

    expect(result.current.data.health).toBe('healthy')
    expect(result.current.data.kustomizations.notReady).toBe(0)
  })

  it('returns degraded data when kustomization sync failed', () => {
    mockUseCache.mockReturnValue({
      data: DEGRADED_DATA,
      isLoading: false,
      isRefreshing: false,
      isFailed: false,
      consecutiveFailures: 0,
      isDemoFallback: false,
      refetch,
    })

    const { result } = renderHook(() => useFluxStatus())

    expect(result.current.data.health).toBe('degraded')
    expect(result.current.data.kustomizations.notReady).toBe(1)
  })

  it('returns not-installed health when no Flux resources exist', () => {
    mockUseCache.mockReturnValue({
      data: NOT_INSTALLED_DATA,
      isLoading: false,
      isRefreshing: false,
      isFailed: false,
      consecutiveFailures: 0,
      isDemoFallback: false,
      refetch,
    })

    const { result } = renderHook(() => useFluxStatus())

    expect(result.current.data.health).toBe('not-installed')
  })

  it('exposes isDemoData when cache reports demo fallback and not loading', () => {
    mockUseCache.mockReturnValue({
      data: FLUX_DEMO_DATA,
      isLoading: false,
      isRefreshing: false,
      isFailed: false,
      consecutiveFailures: 0,
      isDemoFallback: true,
      refetch,
    })

    const { result } = renderHook(() => useFluxStatus())

    expect(result.current.isDemoData).toBe(true)
    expect(lastLoadingStateCall().isDemoData).toBe(true)
  })

  it('isDemoData is false during loading even when isDemoFallback is true', () => {
    mockUseCache.mockReturnValue({
      data: FLUX_DEMO_DATA,
      isLoading: true,
      isRefreshing: false,
      isFailed: false,
      consecutiveFailures: 0,
      isDemoFallback: true,
      refetch,
    })

    const { result } = renderHook(() => useFluxStatus())

    expect(result.current.isDemoData).toBe(false)
    expect(lastLoadingStateCall().isDemoData).toBe(false)
  })

  it('treats not-installed as hasAnyData to avoid infinite skeleton', () => {
    mockUseCache.mockReturnValue({
      data: NOT_INSTALLED_DATA,
      isLoading: true,
      isRefreshing: false,
      isFailed: false,
      consecutiveFailures: 0,
      isDemoFallback: false,
      refetch,
    })

    renderHook(() => useFluxStatus())

    expect(lastLoadingStateCall().hasAnyData).toBe(true)
    expect(lastLoadingStateCall().isLoading).toBe(false)
  })

  it('surfaces showSkeleton from useCardLoadingState', () => {
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: true, showEmptyState: false })

    const { result } = renderHook(() => useFluxStatus())

    expect(result.current.showSkeleton).toBe(true)
  })

  it('forwards consecutiveFailures from cache', () => {
    mockUseCache.mockReturnValue({
      data: HEALTHY_DATA,
      isLoading: false,
      isRefreshing: false,
      isFailed: true,
      consecutiveFailures: 3,
      isDemoFallback: false,
      refetch,
    })

    const { result } = renderHook(() => useFluxStatus())

    expect(result.current.consecutiveFailures).toBe(3)
  })
})

describe('Flux source fetchers', () => {
  function mockFetchResponse(items: unknown[], ok = true, status = 200) {
    mockAuthFetch.mockResolvedValue({
      ok,
      status,
      json: async () => ({ items }),
    })
  }

  function expectedUrl(resource: string, version: string) {
    const params = new URLSearchParams({
      group: 'source.toolkit.fluxcd.io',
      version,
      resource,
    })
    return `/api/mcp/custom-resources?${params.toString()}`
  }

  const readySourceItem = {
    name: 'team-charts',
    namespace: 'flux-system',
    cluster: 'prod',
    status: {
      conditions: [{ type: 'Ready', status: 'True', reason: 'Succeeded' }],
      artifact: { revision: 'sha256:abc123' },
    },
  }

  const notReadySourceItem = {
    name: 'stale-team-charts',
    namespace: 'flux-system',
    cluster: 'prod',
    status: {
      conditions: [{ type: 'Ready', status: 'False', reason: 'FetchFailed' }],
    },
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('fetchHelmRepositories queries helmrepositories at v1', async () => {
    mockFetchResponse([readySourceItem])

    const result = await __testables.fetchHelmRepositories()

    expect(mockAuthFetch).toHaveBeenCalledWith(
      expectedUrl('helmrepositories', 'v1'),
      expect.anything(),
    )
    expect(result.failed).toBe(false)
    expect(result.data).toHaveLength(1)
    expect(result.data[0]).toMatchObject({
      kind: 'HelmRepository',
      name: 'team-charts',
      ready: true,
      reason: 'Succeeded',
      revision: 'sha256:abc123',
    })
  })

  it('fetchOCIRepositories queries ocirepositories at v1beta2', async () => {
    mockFetchResponse([readySourceItem])

    const result = await __testables.fetchOCIRepositories()

    expect(mockAuthFetch).toHaveBeenCalledWith(
      expectedUrl('ocirepositories', 'v1beta2'),
      expect.anything(),
    )
    expect(result.failed).toBe(false)
    expect(result.data[0]).toMatchObject({
      kind: 'OCIRepository',
      name: 'team-charts',
      ready: true,
    })
  })

  it('fetchBuckets queries buckets at v1', async () => {
    mockFetchResponse([notReadySourceItem])

    const result = await __testables.fetchBuckets()

    expect(mockAuthFetch).toHaveBeenCalledWith(
      expectedUrl('buckets', 'v1'),
      expect.anything(),
    )
    expect(result.failed).toBe(false)
    expect(result.data[0]).toMatchObject({
      kind: 'Bucket',
      name: 'stale-team-charts',
      ready: false,
      reason: 'FetchFailed',
    })
  })

  it('treats a 404 as an empty non-failed list (CRD not installed)', async () => {
    mockFetchResponse([], false, 404)

    const result = await __testables.fetchOCIRepositories()

    expect(result.failed).toBe(false)
    expect(result.data).toEqual([])
  })

  it('treats a 500 as a failed fetch', async () => {
    mockFetchResponse([], false, 500)

    const result = await __testables.fetchHelmRepositories()

    expect(result.failed).toBe(true)
    expect(result.data).toEqual([])
  })

  it('defaults missing namespace and cluster', async () => {
    mockFetchResponse([{ name: 'bare-source' }])

    const result = await __testables.fetchBuckets()

    expect(result.data[0]).toMatchObject({
      namespace: 'default',
      cluster: 'default',
    })
  })

  it('buildFluxStatus aggregates all four source kinds into one summary', () => {
    const sources = [
      { kind: 'GitRepository', name: 'a', namespace: 'ns', cluster: 'c', ready: true },
      { kind: 'HelmRepository', name: 'b', namespace: 'ns', cluster: 'c', ready: true },
      { kind: 'OCIRepository', name: 'c', namespace: 'ns', cluster: 'c', ready: true },
      { kind: 'Bucket', name: 'd', namespace: 'ns', cluster: 'c', ready: false },
    ] as FluxResourceStatus[]

    const data = __testables.buildFluxStatus(sources, [], [])

    expect(data.sources.total).toBe(4)
    expect(data.sources.ready).toBe(3)
    expect(data.sources.notReady).toBe(1)
    expect(data.health).toBe('degraded')
    expect(data.resources.sources.map(s => s.kind)).toEqual([
      'GitRepository',
      'HelmRepository',
      'OCIRepository',
      'Bucket',
    ])
  })
})

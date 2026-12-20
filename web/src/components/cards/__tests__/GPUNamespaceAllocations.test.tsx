import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent, screen } from '@testing-library/react'

// Standard mocks
vi.mock('../../../lib/demoMode', () => ({
  isDemoMode: () => true, getDemoMode: () => true, isNetlifyDeployment: false,
  isDemoModeForced: false, canToggleDemoMode: () => true, setDemoMode: vi.fn(),
  toggleDemoMode: vi.fn(), subscribeDemoMode: () => () => {},
  isDemoToken: () => true, hasRealToken: () => false, setDemoToken: vi.fn(),
  isFeatureEnabled: () => true,
}))

const mockUseDemoMode = vi.fn(() => ({ isDemoMode: false, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() }))
vi.mock('../../../hooks/useDemoMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useDemoMode')>()),
  getDemoMode: () => true, default: () => true,
  useDemoMode: () => mockUseDemoMode(),
  hasRealToken: () => false, isDemoModeForced: false, isNetlifyDeployment: false,
  canToggleDemoMode: () => true, isDemoToken: () => true, setDemoToken: vi.fn(),
  setGlobalDemoMode: vi.fn(),
}
))

vi.mock('../../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/analytics')>()),
  emitNavigate: vi.fn(), emitLogin: vi.fn(), emitEvent: vi.fn(), analyticsReady: Promise.resolve(),
  emitAddCardModalOpened: vi.fn(), emitCardExpanded: vi.fn(), emitCardRefreshed: vi.fn(), markErrorReported: vi.fn(),
}
))

vi.mock('../../../hooks/useTokenUsage', () => ({
  useTokenUsage: () => ({ usage: { total: 0, remaining: 0, used: 0 }, isLoading: false }),
  tokenUsageTracker: { getUsage: () => ({ total: 0, remaining: 0, used: 0 }), trackRequest: vi.fn(), getSettings: () => ({ enabled: false }) },
}))

vi.mock('react-i18next', async () => {
  const actual = await vi.importActual<typeof import('react-i18next')>('react-i18next')
  return {
    initReactI18next: { type: '3rdParty', init: () => {} },
    ...actual,
    useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', changeLanguage: vi.fn() } }),
    Trans: ({ children }: { children: React.ReactNode }) => children,
  }
})

const mockUseCardLoadingState = vi.fn()
vi.mock('../CardDataContext', () => ({
  useReportCardDataState: vi.fn(),
  useCardLoadingState: (opts: unknown) => mockUseCardLoadingState(opts),
}))

const mockGPUNodes = vi.fn()
const mockAllPods = vi.fn()
vi.mock('../../../hooks/useCachedData', () => ({
  useCachedGPUNodes: () => mockGPUNodes(),
  useCachedAllPods: () => mockAllPods(),
}))

const mockDrillDown = vi.fn()
const mockDrillToGPUNamespace = vi.fn()
vi.mock('../../../hooks/useDrillDown', () => ({
  useDrillDownActions: () => mockDrillDown(),
}))

const mockGlobalFilters = vi.fn()
vi.mock('../../../hooks/useGlobalFilters', () => ({
  useGlobalFilters: () => mockGlobalFilters(),
}))

const mockClusters = vi.fn()
vi.mock('../../../hooks/mcp/clusters', () => ({
  useClusters: () => mockClusters(),
}))

vi.mock('../../../lib/cards/cardHooks', () => ({
  // Pass rows through so tests can observe what the card renders
  useCardData: (items: unknown[]) => ({
    items, totalItems: 0, currentPage: 1, totalPages: 0, itemsPerPage: 5,
    goToPage: vi.fn(), needsPagination: false, setItemsPerPage: vi.fn(),
    filters: { search: '', setSearch: vi.fn(), localClusterFilter: [], toggleClusterFilter: vi.fn(), clearClusterFilter: vi.fn(), availableClusters: [], showClusterFilter: false, setShowClusterFilter: vi.fn(), clusterFilterRef: { current: null }, clusterFilterBtnRef: { current: null }, dropdownStyle: null },
    sorting: { sortBy: '', setSortBy: vi.fn(), sortDirection: 'asc' as const, setSortDirection: vi.fn(), toggleSortDirection: vi.fn() },
    containerRef: { current: null }, containerStyle: undefined,
  }),
  commonComparators: { string: () => () => 0, number: () => () => 0, statusOrder: () => () => 0, date: () => () => 0, boolean: () => () => 0 },
}))

import { GPUNamespaceAllocations } from '../GPUNamespaceAllocations'

describe('GPUNamespaceAllocations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUseDemoMode.mockReturnValue({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() })
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: false, hasData: true, isRefreshing: false })
    mockGPUNodes.mockReturnValue({ nodes: [], isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: Date.now() })
    mockAllPods.mockReturnValue({ pods: [], isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: Date.now() })
    mockDrillDown.mockReturnValue({ drillToGPUNamespace: mockDrillToGPUNamespace })
    mockGlobalFilters.mockReturnValue({ filterByCluster: <T,>(items: T[]) => items, selectedClusters: [], isAllClustersSelected: true })
    mockClusters.mockReturnValue({ deduplicatedClusters: [] })
  })

  it('renders without crashing', () => {
    const { container } = render(<GPUNamespaceAllocations />)
    expect(container).toBeTruthy()
  })

  it('calls useCardLoadingState during render', () => {
    render(<GPUNamespaceAllocations />)
    expect(mockUseCardLoadingState).toHaveBeenCalled()
  })

  it('renders correctly in demo mode', () => {
    mockUseDemoMode.mockReturnValue({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() })
    const { container } = render(<GPUNamespaceAllocations />)
    expect(container).toBeTruthy()
  })

  it('renders correctly in non-demo mode', () => {
    mockUseDemoMode.mockReturnValue({ isDemoMode: false, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() })
    const { container } = render(<GPUNamespaceAllocations />)
    expect(container).toBeTruthy()
  })

  it('handles GPU data fetch failure', () => {
    mockGPUNodes.mockReturnValue({ nodes: [], isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: true, consecutiveFailures: 3, error: 'Network error', lastRefresh: null })
    const { container } = render(<GPUNamespaceAllocations />)
    expect(container).toBeTruthy()
  })

  it('renders during background refresh with cached data', () => {
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: false, hasData: true, isRefreshing: true })
    mockGPUNodes.mockReturnValue({ nodes: [], isLoading: false, isRefreshing: true, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: Date.now() })
    const { container } = render(<GPUNamespaceAllocations />)
    expect(container).toBeTruthy()
  })

  it('reports GPU demo fallback state', () => {
    mockGPUNodes.mockReturnValue({ nodes: [], isLoading: false, isRefreshing: false, isDemoFallback: true, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: Date.now() })
    render(<GPUNamespaceAllocations />)
    expect(mockUseCardLoadingState).toHaveBeenCalled()
  })

  it('narrows a shared namespace row to the selected cluster', () => {
    // Same namespace, GPU pods in two clusters; only cluster-a is in scope
    mockGlobalFilters.mockReturnValue({
      filterByCluster: <T extends { cluster?: string }>(items: T[]) => items.filter(i => i.cluster === 'cluster-a'),
      selectedClusters: ['cluster-a'],
      isAllClustersSelected: false,
    })
    const gpuContainers = [{ name: 'trainer', gpuRequested: 1 }]
    mockAllPods.mockReturnValue({
      pods: [
        { name: 'trainer-a', namespace: 'ml', cluster: 'cluster-a', node: 'node-a', containers: gpuContainers },
        { name: 'trainer-b', namespace: 'ml', cluster: 'cluster-b', node: 'node-b', containers: gpuContainers },
      ],
      isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: Date.now(),
    })
    const { container } = render(<GPUNamespaceAllocations />)
    const row = container.querySelector('[role="button"]') as HTMLElement
    // ClusterBadge nests spans, so dedupe the rendered cluster names
    const clusterNames = Array.from(new Set(
      Array.from(row.querySelectorAll('span'))
        .map(span => span.textContent ?? '')
        .filter(text => text.startsWith('cluster-'))
    ))
    expect(clusterNames).toEqual(['cluster-a'])
    // Counts must reflect the narrowed pods: 1 GPU, 1 pod (not 2 and 2)
    fireEvent.click(row)
    expect(mockDrillToGPUNamespace).toHaveBeenCalledWith('ml', {
      gpuRequested: 1, podCount: 1, clusters: ['cluster-a'] })
  })

  it('narrows a shared namespace row when a cluster is picked in the card dropdown', () => {
    const gpuContainers = [{ name: 'trainer', gpuRequested: 1 }]
    mockClusters.mockReturnValue({ deduplicatedClusters: [{ name: 'cluster-a' }, { name: 'cluster-b' }] })
    mockAllPods.mockReturnValue({
      pods: [
        { name: 'trainer-a', namespace: 'ml', cluster: 'cluster-a', node: 'node-a', containers: gpuContainers },
        { name: 'trainer-b', namespace: 'ml', cluster: 'cluster-b', node: 'node-b', containers: gpuContainers },
      ],
      isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: Date.now(),
    })
    const { container } = render(<GPUNamespaceAllocations />)
    fireEvent.click(screen.getByRole('button', { name: 'Filter by cluster' }))
    fireEvent.click(screen.getByRole('button', { name: 'cluster-b' }))
    const row = container.querySelector('[role="button"]') as HTMLElement
    fireEvent.click(row)
    expect(mockDrillToGPUNamespace).toHaveBeenCalledWith('ml', {
      gpuRequested: 1, podCount: 1, clusters: ['cluster-b'] })
    // The card-local selection is persisted under the card's storage key
    expect(localStorage.getItem('kubestellar-card-filter:gpu-namespace-allocations')).toBe('["cluster-b"]')
    localStorage.removeItem('kubestellar-card-filter:gpu-namespace-allocations')
  })

  it('keeps the cluster filter when the selected cluster has no GPU pods', () => {
    mockClusters.mockReturnValue({ deduplicatedClusters: [{ name: 'cluster-a' }, { name: 'cluster-b' }] })
    mockAllPods.mockReturnValue({
      pods: [{ name: 'trainer-a', namespace: 'ml', cluster: 'cluster-a', node: 'node-a', containers: [{ name: 'trainer', gpuRequested: 1 }] }],
      isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: Date.now(),
    })
    render(<GPUNamespaceAllocations />)
    fireEvent.click(screen.getByRole('button', { name: 'Filter by cluster' }))
    fireEvent.click(screen.getByRole('button', { name: 'cluster-b' }))

    expect(screen.getByText('common:common.noMatchingItems')).toBeInTheDocument()
    expect(screen.queryByText('gpuNamespaceAllocations.noGPUWorkloads')).not.toBeInTheDocument()

    // Clearing the selection brings the row back
    fireEvent.click(screen.getByRole('button', { name: 'cluster-b' }))
    expect(screen.getByText('ml')).toBeInTheDocument()
    localStorage.removeItem('kubestellar-card-filter:gpu-namespace-allocations')
  })

})
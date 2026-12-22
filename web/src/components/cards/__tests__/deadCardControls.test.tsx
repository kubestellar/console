import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { GPUOverview } from '../GPUOverview'
import { KustomizationStatus } from '../KustomizationStatus'
import { ProactiveGPUNodeHealthMonitor } from '../ProactiveGPUNodeHealthMonitor'

const clusters = vi.hoisted(() => ['c1', 'c2'].map(name => ({ name, reachable: true, healthy: true, nodeCount: 1 })))
vi.mock('../../../hooks/useMCP', () => ({ useClusters: () => ({ deduplicatedClusters: clusters, clusters, isLoading: false }) }))
vi.mock('../../../hooks/mcp/clusters', () => ({ useClusters: () => ({ deduplicatedClusters: clusters, clusters, isLoading: false }) }))
vi.mock('../../../hooks/useDemoMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useDemoMode')>()),
  useDemoMode: () => ({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() }),
}))
vi.mock('../../../hooks/useGlobalFilters', () => ({
  useGlobalFilters: () => ({
    selectedClusters: [], isAllClustersSelected: true, customFilter: '',
    filterByCluster: <T,>(items: T[]) => items, filterByStatus: <T,>(items: T[]) => items,
  }),
}))
vi.mock('../../../hooks/useDrillDown', () => ({
  useDrillDownActions: () => ({ drillToNode: vi.fn(), drillToKustomization: vi.fn(), drillToResources: vi.fn() }),
}))
vi.mock('../CardDataContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../CardDataContext')>()),
  useCardLoadingState: () => ({ showSkeleton: false, showEmptyState: false }),
}))
vi.mock('../../../hooks/useCachedData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useCachedData')>()),
  useCachedGPUNodes: () => ({
    nodes: [{ name: 'n1', cluster: 'c1', gpuType: 'A100', gpuCount: 8, gpuAllocated: 4 }],
    isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: false, consecutiveFailures: 0,
  }),
  useCachedGPUNodeHealth: () => ({
    nodes: Array.from({ length: 12 }, (_, i) => ({
      nodeName: `gpu-node-${i}`, cluster: 'c1', status: 'healthy', gpuCount: 8, gpuType: 'A100', checks: [], issues: [], checkedAt: '2026-01-01T00:00:00Z',
    })),
    isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, lastRefresh: null,
  }),
}))

describe('card controls that had no effect', () => {
  beforeEach(() => { localStorage.clear() })

  it('GPU Node Health shows as many nodes as the limit dropdown says', () => {
    render(<ProactiveGPUNodeHealthMonitor />, { wrapper: MemoryRouter })
    expect(screen.getAllByText(/^gpu-node-\d+$/)).toHaveLength(5)

    fireEvent.click(screen.getByRole('button', { name: 'Show: 5' }))
    fireEvent.click(screen.getByRole('option', { name: '10' }))
    expect(screen.getAllByText(/^gpu-node-\d+$/)).toHaveLength(10)

    fireEvent.click(screen.getByRole('button', { name: 'Show: 10' }))
    fireEvent.click(screen.getByRole('option', { name: 'All' }))
    expect(screen.getAllByText(/^gpu-node-\d+$/)).toHaveLength(12)
  })

  it('GPU Overview has no limit dropdown, because it always shows every GPU type', () => {
    render(<GPUOverview />, { wrapper: MemoryRouter })
    expect(screen.getByText('A100')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Show:/ })).not.toBeInTheDocument()
  })

  it('Kustomization Status has only its own cluster selector', () => {
    render(<KustomizationStatus />, { wrapper: MemoryRouter })
    expect(screen.getAllByRole('combobox')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Filter by cluster' })).not.toBeInTheDocument()
  })
})

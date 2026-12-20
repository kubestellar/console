import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { HelmHistory } from '../HelmHistory'
import { NamespaceRBAC } from '../NamespaceRBAC'
import { OpenCostOverview } from '../OpenCostOverview'

const clusters = vi.hoisted(() => ['c1', 'c2'].map(name => ({ name, reachable: true, healthy: true, nodeCount: 1 })))
const useClusters = vi.hoisted(() => () => ({ deduplicatedClusters: clusters, clusters, isLoading: false }))
vi.mock('../../../hooks/useMCP', () => ({ useClusters }))
vi.mock('../../../hooks/mcp/clusters', () => ({ useClusters }))
vi.mock('../../../hooks/useGlobalFilters', () => ({
  useGlobalFilters: () => ({
    selectedClusters: [], isAllClustersSelected: true, customFilter: '',
    filterByCluster: <T,>(items: T[]) => items, filterByStatus: <T,>(items: T[]) => items,
  }),
}))
vi.mock('../../../hooks/useDrillDown', () => ({
  useDrillDownActions: () => ({ drillToHelm: vi.fn(), drillToRBAC: vi.fn(), drillToCost: vi.fn() }),
}))
vi.mock('../CardDataContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../CardDataContext')>()),
  useCardLoadingState: () => ({ showSkeleton: false, showEmptyState: false }),
}))

describe('cards without a per-cluster list have no cluster filter button', () => {
  beforeEach(() => { localStorage.clear() })

  it.each([
    ['Helm History', HelmHistory],
    ['Namespace RBAC', NamespaceRBAC],
    ['OpenCost Overview', OpenCostOverview],
  ])('%s', (_name, Card) => {
    render(<Card />, { wrapper: MemoryRouter })
    // The other controls are there, so the card has rendered its header
    expect(screen.getByRole('button', { name: /^Show:/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Filter by cluster' })).not.toBeInTheDocument()
  })
})

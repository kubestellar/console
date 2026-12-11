import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ClustersBeforeCards } from './Clusters.parts'
import type { ClusterInfo } from '../../hooks/mcp/types'
import type { ClusterStats } from './useClusterStats'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key }),
}))

// Clusters.parts re-renders heavy child trees; the units under test here are
// the header/banner wiring, so the grid children are stubbed out.
vi.mock('./components', () => ({
  FilterTabs: () => <div data-testid="filter-tabs-stub" />,
  ClusterGrid: ({ clusters }: { clusters: ClusterInfo[] }) => (
    <div data-testid="cluster-grid-stub">{clusters.map((c) => <span key={c.name}>{c.name}</span>)}</div>
  ),
}))
vi.mock('./ClusterGroupsSection', () => ({
  ClusterGroupsSection: () => <div data-testid="cluster-groups-stub" />,
}))
vi.mock('../ui/ClusterCardSkeleton', () => ({
  ClusterCardSkeleton: () => <div data-testid="card-skeleton-stub" />,
}))
vi.mock('../../hooks/useMCP', () => ({
  refreshSingleCluster: vi.fn(),
}))
vi.mock('../../hooks/useBackendHealth', () => ({
  isInClusterMode: () => false,
}))
vi.mock('../cards/multi-tenancy/missionLoader', () => ({
  loadMissionPrompt: vi.fn(async () => 'prune prompt'),
}))

const cluster = (name: string): ClusterInfo => ({ name, context: name }) as ClusterInfo

const stats = (overrides: Partial<ClusterStats> = {}): ClusterStats => ({
  total: 2,
  loading: 0,
  healthy: 2,
  unhealthy: 0,
  unreachable: 0,
  staleContexts: 0,
  healthyNodes: 4,
  totalNodes: 5,
  totalCPUs: 16,
  totalMemoryGB: 64,
  totalStorageGB: 512,
  totalPods: 40,
  totalGPUs: 0,
  allocatedGPUs: 0,
  hasResourceData: true,
  ...overrides,
})

const t = ((key: string) => key) as unknown as Parameters<typeof ClustersBeforeCards>[0]['t']

/** Fresh props for one ClustersBeforeCards render (the doMock re-import tests
 *  build their own instance after vi.resetModules(), so they cannot reuse the
 *  module-scope mocks captured in a prior render call). */
function setupProps(overrides: Partial<Parameters<typeof ClustersBeforeCards>[0]> = {}) {
  return {
    clusters: [cluster('a'), cluster('b')],
    filteredClusters: [cluster('a'), cluster('b')],
    stats: stats(),
    clusterGroundtruthFields: { 'clusters-total': 2 },
    showClusterGrid: true,
    setShowClusterGrid: vi.fn(),
    showSkeletonContent: false,
    filter: 'all',
    setFilter: vi.fn(),
    sortBy: 'name',
    setSortBy: vi.fn(),
    sortAsc: true,
    setSortAsc: vi.fn(),
    layoutMode: 'grid',
    setLayoutMode: vi.fn(),
    gpuByCluster: {},
    isConnected: true,
    isDegraded: false,
    isLoading: false,
    permissionsLoading: false,
    isClusterAdmin: vi.fn(() => false),
    clusterGroups: [],
    addClusterGroup: vi.fn(),
    deleteClusterGroup: vi.fn(),
    selectClusterGroup: vi.fn(),
    setSelectedCluster: vi.fn(),
    setRenamingCluster: vi.fn(),
    setRemovingCluster: vi.fn(),
    handleReorder: vi.fn(),
    setShowAddCluster: vi.fn(),
    pruneCheckKeyAndRun: vi.fn(),
    createCheckKeyAndRun: vi.fn(),
    startMission: vi.fn(),
    openSidebar: vi.fn(),
    t,
    ...overrides,
  }
}

function setup(overrides: Partial<Parameters<typeof ClustersBeforeCards>[0]> = {}) {
  const props = setupProps(overrides)
  const view = render(<ClustersBeforeCards {...props} />)
  return { props, unmount: view.unmount }
}

describe('ClustersBeforeCards', () => {
  it('renders sr-only groundtruth fields for the a11y scan', () => {
    setup({ clusterGroundtruthFields: { 'clusters-total': 2, 'gpus-total': 0 } })
    expect(screen.getByText('2')).toBeInTheDocument()
    expect(screen.getByText('0')).toBeInTheDocument()
  })

  it('toggles the cluster info cards section', async () => {
    const user = userEvent.setup()
    const { props } = setup()
    expect(screen.getByTestId('cluster-grid-stub')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Cluster Info Cards/ }))
    expect(props.setShowClusterGrid).toHaveBeenCalledWith(false)
  })

  it('shows the grid heading count and grid contents when not skeleton/loading', () => {
    setup()
    expect(screen.getByRole('button', { name: /Cluster Info Cards \(2\)/ })).toBeInTheDocument()
    expect(screen.getByTestId('cluster-grid-stub')).toHaveTextContent('a')
    expect(screen.getByTestId('cluster-grid-stub')).toHaveTextContent('b')
  })

  it('renders skeletons instead of the grid while loading', () => {
    setup({ showSkeletonContent: true })
    expect(screen.getAllByTestId('card-skeleton-stub')).toHaveLength(3)
    expect(screen.queryByTestId('cluster-grid-stub')).not.toBeInTheDocument()
  })

  it('hides the info-cards region contents when collapsed', () => {
    setup({ showClusterGrid: false })
    expect(screen.queryByTestId('cluster-grid-stub')).not.toBeInTheDocument()
    expect(screen.queryByTestId('filter-tabs-stub')).not.toBeInTheDocument()
  })

  it('shows the stale-kubeconfig banner with prune action only when stale contexts exist', async () => {
    const user = userEvent.setup()
    const view = setup({ stats: stats({ staleContexts: 2 }) })
    expect(screen.getByText(/2 kubeconfig contexts never connected/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Prune Kubeconfig/ }))
    expect(view.props.pruneCheckKeyAndRun).toHaveBeenCalledTimes(1)
    view.unmount()

    const { props: clean } = setup()
    expect(screen.queryByText(/never connected/)).not.toBeInTheDocument()
    expect(clean.pruneCheckKeyAndRun).not.toHaveBeenCalled()
  })

  it('a render error inside FilterTabs is caught by the section boundary and the page region survives (#25692)', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.resetModules()
    vi.doMock('./components', () => ({
      FilterTabs: (): React.ReactElement => {
        throw new Error('filter tabs render exploded')
      },
      ClusterGrid: () => <div data-testid="cluster-grid-stub" />,
    }))
    try {
      const { ClustersBeforeCards: RegionWithCrashingTabs } = await import('./Clusters.parts')
      const { container } = render(<RegionWithCrashingTabs {...setupProps()} />)
      // The crashing section is swallowed by its CompactErrorBoundary...
      expect(screen.queryByTestId('filter-tabs-stub')).not.toBeInTheDocument()
      // ...while the region header, the cluster grid below it, and the
      // cluster-groups section stay mounted.
      expect(screen.getByRole('button', { name: /Cluster Info Cards \(2\)/ })).toBeInTheDocument()
      expect(screen.getByTestId('cluster-grid-stub')).toBeInTheDocument()
      expect(screen.getByTestId('cluster-groups-stub')).toBeInTheDocument()
      expect(container).toBeInTheDocument()
    } finally {
      vi.doUnmock('./components')
      vi.resetModules()
      consoleError.mockRestore()
    }
  })

  it('a render error inside ClusterGrid is caught by the section boundary and the filter tabs survive (#25692)', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.resetModules()
    vi.doMock('./components', () => ({
      FilterTabs: () => <div data-testid="filter-tabs-stub" />,
      ClusterGrid: (): React.ReactElement => {
        throw new Error('cluster grid render exploded')
      },
    }))
    try {
      const { ClustersBeforeCards: RegionWithCrashingGrid } = await import('./Clusters.parts')
      render(<RegionWithCrashingGrid {...setupProps()} />)
      expect(screen.queryByTestId('cluster-grid-stub')).not.toBeInTheDocument()
      expect(screen.getByTestId('filter-tabs-stub')).toBeInTheDocument()
      expect(screen.getByTestId('cluster-groups-stub')).toBeInTheDocument()
    } finally {
      vi.doUnmock('./components')
      vi.resetModules()
      consoleError.mockRestore()
    }
  })
})

import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ClusterResourceMetrics, ClusterWorkloadsSection } from './ClusterDetailModal.parts'
import type { ClusterHealth, NamespaceStats } from '../../hooks/useMCP'

// Local i18n mock (same recipe as __tests__/ClusterDetailModal.test.tsx): bare
// keys, except count-carrying keys expose their count so the pod/workload
// numbers are assertable.
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (opts && typeof opts === 'object' && 'count' in opts) {
        return `${key} (${opts.count})`
      }
      return key
    },
  }),
}))

// ClusterWorkloadsSection renders the real NamespaceResources tree when a
// namespace is expanded; its units are covered by its own test file, and
// pulling it in here would drag the whole data-hook stack along.
vi.mock('./components', () => ({
  NamespaceResources: ({ namespace, clusterName }: { namespace: string; clusterName: string }) => (
    <div data-testid="namespace-resources-stub" data-namespace={namespace} data-cluster={clusterName} />
  ),
}))

const health = (overrides: Partial<ClusterHealth> = {}): ClusterHealth => ({
  cluster: 'prod-cluster',
  healthy: true,
  nodeCount: 3,
  readyNodes: 3,
  ...overrides,
})

const ns = (name: string, overrides: Partial<NamespaceStats> = {}): NamespaceStats => ({
  name,
  podCount: 4,
  runningPods: 3,
  pendingPods: 1,
  failedPods: 0,
  ...overrides,
})

describe('ClusterResourceMetrics', () => {
  function setup(overrides: Partial<Parameters<typeof ClusterResourceMetrics>[0]> = {}) {
    const props = {
      isUnreachable: false,
      isLoading: false,
      health: health({ cpuCores: 12, memoryGB: 2048, storageGB: 512 }),
      setShowCPUDetail: vi.fn(),
      setShowMemoryDetail: vi.fn(),
      setShowStorageDetail: vi.fn(),
      ...overrides,
    }
    const view = render(<ClusterResourceMetrics {...props} />)
    return { props, container: view.container }
  }

  it('renders CPU cores and TB/GB-formatted memory and storage from health', () => {
    setup()
    expect(screen.getByText('12')).toBeInTheDocument()
    expect(screen.getByText('2.0 TB')).toBeInTheDocument()
    expect(screen.getByText('512 GB')).toBeInTheDocument()
  })

  it('formats sub-terabyte memory as rounded GB and falls back to 0 GB when absent', () => {
    setup({ health: health({ memoryGB: 7.57, storageGB: undefined }) })
    expect(screen.getByText('8 GB')).toBeInTheDocument()
    expect(screen.getByText('0 GB')).toBeInTheDocument()
  })

  it('shows dashes instead of metrics when the cluster is unreachable', () => {
    setup({ isUnreachable: true })
    expect(screen.getAllByText('-')).toHaveLength(3)
    expect(screen.queryByText(/clickForDetails/)).not.toBeInTheDocument()
  })

  it('shows skeletons while loading', () => {
    setup({ isLoading: true })
    expect(document.querySelectorAll('.animate-pulse')).toHaveLength(6)
  })

  it('opens the detail modals from the three metric buttons', async () => {
    const user = userEvent.setup()
    const { props } = setup()
    await user.click(screen.getByTitle('clusterDetail.clickToViewCPU'))
    await user.click(screen.getByTitle('clusterDetail.clickToViewMemory'))
    await user.click(screen.getByTitle('clusterDetail.clickToViewStorage'))
    expect(props.setShowCPUDetail).toHaveBeenCalledWith(true)
    expect(props.setShowMemoryDetail).toHaveBeenCalledWith(true)
    expect(props.setShowStorageDetail).toHaveBeenCalledWith(true)
  })

  it('disables the metric buttons while loading', async () => {
    const user = userEvent.setup()
    const { props } = setup({ isLoading: true })
    const cpu = screen.getByRole('button', { name: /common\.cpu/ })
    expect(cpu).toBeDisabled()
    await user.click(cpu)
    expect(props.setShowCPUDetail).not.toHaveBeenCalled()
  })
})

describe('ClusterWorkloadsSection', () => {
  function setup(overrides: Partial<Parameters<typeof ClusterWorkloadsSection>[0]> = {}) {
    const props = {
      isUnreachable: false,
      showPodsByNamespace: true,
      namespaceStats: [ns('default'), ns('kube-system'), ns('monitoring')],
      showAllNamespaces: false,
      setShowAllNamespaces: vi.fn(),
      expandedNamespace: null,
      setExpandedNamespace: vi.fn(),
      clusterName: 'prod-cluster',
      onClose: vi.fn(),
      nsLoading: false,
      ...overrides,
    }
    const view = render(<ClusterWorkloadsSection {...props} />)
    return { props, container: view.container }
  }

  it('renders nothing when unreachable, toggled off, or without namespaces', () => {
    const { container } = setup({ isUnreachable: true })
    expect(container).toBeEmptyDOMElement()
    const { container: off } = setup({ showPodsByNamespace: false })
    expect(off).toBeEmptyDOMElement()
    const { container: empty } = setup({ namespaceStats: [] })
    expect(empty).toBeEmptyDOMElement()
  })

  it('lists namespaces with their pod counts', () => {
    setup({ namespaceStats: [ns('default', { podCount: 9, runningPods: 8, pendingPods: 1 })] })
    expect(screen.getByText('clusterDetail.workloadsCount (1)')).toBeInTheDocument()
    expect(screen.getByText('default')).toBeInTheDocument()
    expect(screen.getByText('clusterDetail.podsCount (9)')).toBeInTheDocument()
    expect(screen.getByText('clusterDetail.runningPods (8)')).toBeInTheDocument()
    expect(screen.getByText('clusterDetail.pendingPods (1)')).toBeInTheDocument()
  })

  it('omits zero-count pod status lines', () => {
    setup({ namespaceStats: [ns('default', { pendingPods: 0, failedPods: 2 })] })
    expect(screen.queryByText(/clusterDetail\.pendingPods/)).not.toBeInTheDocument()
    expect(screen.getByText('clusterDetail.failedPods (2)')).toBeInTheDocument()
  })

  it('renders NamespaceResources for the expanded namespace', () => {
    setup({ expandedNamespace: 'default' })
    const stub = screen.getByTestId('namespace-resources-stub')
    expect(stub).toHaveAttribute('data-namespace', 'default')
    expect(stub).toHaveAttribute('data-cluster', 'prod-cluster')
  })

  it('expands a collapsed namespace when its row is clicked', async () => {
    const user = userEvent.setup()
    const { props } = setup()
    await user.click(screen.getByRole('button', { name: /kube-system/ }))
    expect(props.setExpandedNamespace).toHaveBeenCalledWith('kube-system')
  })

  it('collapses the expanded namespace on a second click', async () => {
    const user = userEvent.setup()
    const { props } = setup({ expandedNamespace: 'default' })
    await user.click(screen.getByRole('button', { name: /default/ }))
    expect(props.setExpandedNamespace).toHaveBeenCalledWith(null)
  })

  it('caps the list at five namespaces with a show-all toggle', () => {
    const six = Array.from({ length: 6 }, (_, i) => ns(`ns-${i + 1}`))
    setup({ namespaceStats: six })
    for (let i = 1; i <= 5; i++) expect(screen.getByText(`ns-${i}`)).toBeInTheDocument()
    expect(screen.queryByText('ns-6')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /clusterDetail\.showAllNamespaces \(6\)/ })).toBeInTheDocument()
  })

  it('shows every namespace once show-all is on', () => {
    const six = Array.from({ length: 6 }, (_, i) => ns(`ns-${i + 1}`))
    setup({ namespaceStats: six, showAllNamespaces: true })
    expect(screen.getByText('ns-6')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'clusterDetail.showLess' })).toBeInTheDocument()
  })

  it('hides the show-all toggle at five or fewer namespaces', () => {
    const five = Array.from({ length: 5 }, (_, i) => ns(`ns-${i + 1}`))
    setup({ namespaceStats: five })
    expect(screen.queryByText(/clusterDetail\.showLess/)).not.toBeInTheDocument()
    expect(screen.queryByText(/clusterDetail\.showAllNamespaces/)).not.toBeInTheDocument()
  })

  it('flips showAllNamespaces from the toggle button', async () => {
    const user = userEvent.setup()
    const six = Array.from({ length: 6 }, (_, i) => ns(`ns-${i + 1}`))
    const { props } = setup({ namespaceStats: six })
    await user.click(screen.getByRole('button', { name: /clusterDetail\.showAllNamespaces \(6\)/ }))
    expect(props.setShowAllNamespaces).toHaveBeenCalledWith(true)
  })

  it('shows the namespace-loading hint while nsLoading', () => {
    setup({ nsLoading: true })
    expect(screen.getByText('clusterDetail.loadingNamespaceData')).toBeInTheDocument()
  })
})

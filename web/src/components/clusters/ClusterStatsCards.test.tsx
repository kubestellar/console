import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ClusterStatsCards } from './ClusterStatsCards'
import type { ClusterHealth, NamespaceStats, Deployment, GPUNode } from '../../hooks/useMCP'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key }),
}))

const health = (overrides: Partial<ClusterHealth> = {}): ClusterHealth => ({
  cluster: 'c1',
  healthy: true,
  nodeCount: 5,
  readyNodes: 4,
  podCount: 42,
  ...overrides,
})

const ns = (overrides: Partial<NamespaceStats> = {}): NamespaceStats => ({
  name: 'default',
  podCount: 3,
  runningPods: 2,
  pendingPods: 1,
  failedPods: 0,
  ...overrides,
})

const deployment = (overrides: Partial<Deployment> = {}): Deployment => ({
  name: 'web',
  namespace: 'default',
  status: 'running',
  replicas: 2,
  readyReplicas: 2,
  updatedReplicas: 2,
  availableReplicas: 2,
  progress: 100,
  ...overrides,
})

const gpuNode = (overrides: Partial<GPUNode> = {}): GPUNode => ({
  name: 'gpu-a',
  cluster: 'c1',
  gpuType: 'NVIDIA A100',
  gpuCount: 8,
  gpuAllocated: 3,
  ...overrides,
})

function setup(overrides: Partial<Parameters<typeof ClusterStatsCards>[0]> = {}) {
  const props = {
    isUnreachable: false,
    isLoading: false,
    health: health(),
    namespaceStats: [ns(), ns({ name: 'kube-system' })],
    clusterDeployments: [deployment()],
    stableClusterGPUs: [gpuNode()],
    showNodeDetails: false,
    setShowNodeDetails: vi.fn(),
    showPodsByNamespace: false,
    setShowPodsByNamespace: vi.fn(),
    setShowGPUDetail: vi.fn(),
    ...overrides,
  }
  const view = render(<ClusterStatsCards {...props} />)
  return { props, unmount: view.unmount }
}

describe('ClusterStatsCards', () => {
  it('renders node, workload and GPU totals from health and props', () => {
    setup()
    // Nodes card: bold nodeCount plus the "N ready" summary line
    expect(screen.getByText('5').tagName).toBe('DIV')
    expect(screen.getByText(/clusterDetail.ready/)).toHaveTextContent('4')
    // Workloads card: namespace/deployment/pod rows (2 namespaces, 1 deployment, 42 pods)
    expect(screen.getByText('42')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
    expect(screen.getByText('1')).toBeInTheDocument()
    // GPU card: total count and allocated summary
    expect(screen.getByText('8').tagName).toBe('DIV')
    expect(screen.getByText(/clusterDetail.allocated/)).toHaveTextContent('3')
  })

  it('toggles node details and workload sections through the card buttons', async () => {
    const user = userEvent.setup()
    const { props } = setup()
    await user.click(screen.getByTitle('clusterDetail.clickToViewNode'))
    expect(props.setShowNodeDetails).toHaveBeenCalledWith(true)
    await user.click(screen.getByTitle('clusterDetail.clickToViewWorkloads'))
    expect(props.setShowPodsByNamespace).toHaveBeenCalledWith(true)
  })

  it('opens the GPU detail dialog when GPUs are present', async () => {
    const user = userEvent.setup()
    const { props } = setup()
    await user.click(screen.getByTitle('clusterDetail.clickToViewGPU'))
    expect(props.setShowGPUDetail).toHaveBeenCalledWith(true)
  })

  it('disables every card while loading or unreachable', () => {
    const view = setup({ isLoading: true })
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(3)
    for (const b of buttons) expect(b).toBeDisabled()
    view.unmount()

    setup({ isUnreachable: true, health: undefined, stableClusterGPUs: [], namespaceStats: [], clusterDeployments: [] })
    for (const b of screen.getAllByRole('button')) expect(b).toBeDisabled()
    expect(screen.getAllByText('-').length).toBeGreaterThanOrEqual(2)
  })

  it('disables the GPU card when the cluster reports no GPUs', () => {
    setup({ stableClusterGPUs: [] })
    const gpuButton = screen.getAllByRole('button')[2]
    expect(gpuButton).toBeDisabled()
    expect(screen.queryByTitle('clusterDetail.clickToViewGPU')).not.toBeInTheDocument()
    expect(screen.getByText('0')).toBeInTheDocument()
  })
})

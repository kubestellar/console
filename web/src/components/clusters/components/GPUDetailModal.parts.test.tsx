import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { GPUSummaryStats, GPUMetricsChart, ClusterBreakdownPanel, ProcessTable } from './GPUDetailModal.parts'
import { GPU_UTIL_HIGH, GPU_UTIL_WARN, type GPUTypeInfo, type ClusterGPUInfo } from './GPUDetailModal.utils'
import type { GPUNode } from '../../../hooks/useMCP'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key }),
}))

const gpuNode = (overrides: Partial<GPUNode> = {}): GPUNode => ({
  name: 'gpu-a',
  cluster: 'c1',
  gpuType: 'NVIDIA A100',
  gpuCount: 8,
  gpuAllocated: 2,
  ...overrides,
})

describe('GPUSummaryStats', () => {
  it('renders total, allocated, available and utilization with color thresholds', () => {
    const { container, rerender } = render(<GPUSummaryStats total={8} allocated={2} available={6} utilizationPercent={25} />)
    expect(container.textContent).toContain('8')
    expect(container.textContent).toContain('25%')
    expect(screen.getByText('common.totalGpus')).toBeInTheDocument()
    // low utilization is green
    expect(screen.getByText('25%').className).toContain('text-green-400')

    rerender(<GPUSummaryStats total={8} allocated={6} available={2} utilizationPercent={GPU_UTIL_WARN} />)
    expect(screen.getByText('70%').className).toContain('text-yellow-400')

    rerender(<GPUSummaryStats total={8} allocated={8} available={0} utilizationPercent={GPU_UTIL_HIGH} />)
    expect(screen.getByText('90%').className).toContain('text-red-400')
  })
})

const typeInfo = (overrides: Partial<GPUTypeInfo> = {}): GPUTypeInfo => ({
  type: 'NVIDIA A100',
  manufacturer: 'NVIDIA',
  totalGPUs: 8,
  allocatedGPUs: 2,
  availableGPUs: 6,
  nodeCount: 2,
  clusters: ['c1', 'c2'],
  ...overrides,
})

describe('GPUMetricsChart', () => {
  it('renders one bar per GPU type with utilization and node/cluster counts', () => {
    render(<GPUMetricsChart gpuTypeInfo={[typeInfo(), typeInfo({ type: 'AMD MI300X', manufacturer: 'AMD', totalGPUs: 4, allocatedGPUs: 4, availableGPUs: 0, nodeCount: 1, clusters: ['c1'] })]} />)
    expect(screen.getByText('NVIDIA A100')).toBeInTheDocument()
    expect(screen.getByText('2/8 (25%)')).toBeInTheDocument()
    expect(screen.getByText('2 nodes')).toBeInTheDocument()
    expect(screen.getByText('2 clusters: c1, c2')).toBeInTheDocument()
    expect(screen.getByText('4/4 (100%)')).toBeInTheDocument()
  })

  it('renders nothing without GPU types', () => {
    const { container } = render(<GPUMetricsChart gpuTypeInfo={[]} />)
    expect(container.textContent).toBe('')
  })
})

describe('ClusterBreakdownPanel', () => {
  it('renders per-cluster allocation rows and hides when empty', () => {
    const info: ClusterGPUInfo[] = [{ cluster: 'prod', totalGPUs: 8, allocatedGPUs: 8, availableGPUs: 0, nodeCount: 3, gpuTypes: ['A100', 'H100'] }]
    render(<ClusterBreakdownPanel clusterInfo={info} />)
    expect(screen.getByText('prod')).toBeInTheDocument()
    expect(screen.getByText('8/8 allocated')).toBeInTheDocument()
    expect(screen.getByText('3 GPU nodes')).toBeInTheDocument()
    expect(screen.getByText('A100, H100')).toBeInTheDocument()

    const { container } = render(<ClusterBreakdownPanel clusterInfo={[]} />)
    expect(container.textContent).toBe('')
  })
})

describe('ProcessTable', () => {
  it('renders one row per node with memory in GB and used/available/total counts', () => {
    render(<ProcessTable gpuNodes={[gpuNode({ gpuMemoryMB: 81920, gpuFamily: 'ampere', migCapable: true })]} />)
    const header = screen.getByText('GPU Nodes (1)')
    expect(header).toBeInTheDocument()
    const row = screen.getByText('gpu-a').closest('tr') as HTMLElement
    const cells = within(row).getAllByRole('cell')
    expect(cells[1]).toHaveTextContent('c1')
    expect(cells[2]).toHaveTextContent('NVIDIA A100(ampere)')
    expect(cells[3]).toHaveTextContent('80GB')
    expect(cells[4]).toHaveTextContent('2')
    expect(cells[5]).toHaveTextContent('6')
    expect(cells[6]).toHaveTextContent('8')
    expect(within(row).getByText('MIG')).toBeInTheDocument()
  })

  it('renders nothing without GPU nodes and dashes unknown memory', () => {
    const { container } = render(<ProcessTable gpuNodes={[]} />)
    expect(container.textContent).toBe('')

    render(<ProcessTable gpuNodes={[gpuNode({})]} />)
    const row = screen.getByText('gpu-a').closest('tr') as HTMLElement
    expect(within(row).getAllByRole('cell')[3]).toHaveTextContent('-')
  })
})

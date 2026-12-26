import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { Deployment } from '../../../../hooks/mcp/types'
import type { MultiClusterInsight } from '../../../../types/insights'
import { detectConfigDrift } from '../../../../lib/insights'

const { mockUseInsights, mockSelectedClusters } = vi.hoisted(() => ({
  mockUseInsights: vi.fn(),
  mockSelectedClusters: { current: [] as string[] },
}))

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))
vi.mock('../../../../hooks/useMultiClusterInsights', () => ({ useMultiClusterInsights: () => mockUseInsights() }))
vi.mock('../../../../hooks/useGlobalFilters', () => ({
  useGlobalFilters: () => ({ selectedClusters: mockSelectedClusters.current }),
}))
vi.mock('../../CardDataContext', () => ({ useCardLoadingState: () => undefined }))
vi.mock('../../../../lib/cards/CardComponents', () => ({ CardControlsRow: () => null }))
vi.mock('../InsightDetailModal', () => ({ InsightDetailModal: () => null }))

import { ConfigDriftHeatmap } from '../ConfigDriftHeatmap'

const REPLICAS = 2

function deployment(cluster: string, image: string | undefined, overrides: Partial<Deployment> = {}): Deployment {
  return {
    name: 'api', namespace: 'prod', cluster, image, status: 'running', progress: 100,
    replicas: REPLICAS, readyReplicas: REPLICAS, updatedReplicas: REPLICAS, availableReplicas: REPLICAS,
    ...overrides,
  }
}

function renderHeatmap(insights: MultiClusterInsight[]) {
  mockUseInsights.mockReturnValue({
    insightsByCategory: { 'config-drift': insights },
    isLoading: false, isRefreshing: false, isDemoData: false, isFailed: false, consecutiveFailures: 0,
  })
  render(<ConfigDriftHeatmap />)
}

/** Drift count shown for a pair of clusters, read from the cell's tooltip. */
function expectDrift(row: string, column: string, count: number) {
  expect(screen.getByTitle(`${row} ↔ ${column}: ${count} drift items`)).toBeInTheDocument()
}

describe('ConfigDriftHeatmap', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSelectedClusters.current = []
  })

  it('shows no drift between clusters with the same configuration', () => {
    renderHeatmap(detectConfigDrift([
      deployment('alpha', 'api:v1'),
      deployment('beta', 'api:v2'),
      deployment('gamma', 'api:v2'),
    ]))

    expectDrift('alpha', 'beta', 1)
    expectDrift('alpha', 'gamma', 1)
    expectDrift('beta', 'gamma', 0)
    expectDrift('gamma', 'beta', 0)
  })

  it('counts a workload once per pair when both image and replicas differ', () => {
    renderHeatmap(detectConfigDrift([
      deployment('alpha', 'api:v1'),
      deployment('beta', 'api:v2', { replicas: REPLICAS + 1 }),
    ]))

    expectDrift('alpha', 'beta', 1)
  })

  it('adds up the workloads that differ, whatever order the clusters come in', () => {
    renderHeatmap(detectConfigDrift([
      deployment('alpha', 'api:v1'),
      deployment('beta', 'api:v2'),
      deployment('beta', 'web:v2', { name: 'web' }),
      deployment('alpha', 'web:v1', { name: 'web' }),
    ]))

    expectDrift('alpha', 'beta', 2)
    expectDrift('beta', 'alpha', 2)
  })

  it('does not treat an unknown image as different', () => {
    renderHeatmap(detectConfigDrift([
      deployment('alpha', undefined),
      deployment('beta', 'api:v2'),
      deployment('gamma', 'api:v2', { replicas: REPLICAS + 1 }),
    ]))

    expectDrift('alpha', 'beta', 0)
    expectDrift('alpha', 'gamma', 1)
  })

  it('leaves out clusters that are not selected', () => {
    mockSelectedClusters.current = ['alpha', 'beta']
    renderHeatmap(detectConfigDrift([
      deployment('alpha', 'api:v1'),
      deployment('beta', 'api:v2'),
      deployment('gamma', 'api:v3'),
    ]))

    expectDrift('alpha', 'beta', 1)
    expect(screen.queryByTitle(/gamma/)).not.toBeInTheDocument()
  })

  it('compares all affected clusters when an insight does not list pairs', () => {
    renderHeatmap([{
      id: 'demo', category: 'config-drift', source: 'heuristic', severity: 'warning', title: 'Config drift',
      description: '', affectedClusters: ['alpha', 'beta', 'gamma'], detectedAt: '2025-01-01T00:00:00.000Z',
    }])

    expectDrift('beta', 'gamma', 1)
  })
})

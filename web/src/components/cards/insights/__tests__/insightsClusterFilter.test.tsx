import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { InsightCategory, MultiClusterInsight } from '../../../../types/insights'

const { mockUseInsights, mockFilters } = vi.hoisted(() => ({ mockUseInsights: vi.fn(), mockFilters: vi.fn() }))

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))
vi.mock('../../../../hooks/useMultiClusterInsights', () => ({ useMultiClusterInsights: () => mockUseInsights() }))
vi.mock('../../../../hooks/useCachedData', () => ({ useCachedWarningEvents: () => ({ events: [], lastRefresh: null }) }))
vi.mock('../../../../hooks/useGlobalFilters', () => ({ useGlobalFilters: () => mockFilters() }))
vi.mock('../../CardDataContext', () => ({ useCardLoadingState: () => undefined }))
vi.mock('../../../../lib/cards/CardComponents', () => ({ CardControlsRow: () => null }))
vi.mock('../../../charts/LazyEChart', () => ({ LazyEChart: () => null }))
vi.mock('../InsightDetailModal', () => ({ InsightDetailModal: () => null }))

import { ClusterDeltaDetector } from '../ClusterDeltaDetector'
import { ConfigDriftHeatmap } from '../ConfigDriftHeatmap'
import { CrossClusterEventCorrelation } from '../CrossClusterEventCorrelation'
import { ResourceImbalanceDetector } from '../ResourceImbalanceDetector'

function insight(category: InsightCategory, name: string, affectedClusters: string[]): MultiClusterInsight {
  return {
    id: `${category}:${name}`, category, source: 'heuristic', severity: 'warning', title: `${name} title`,
    description: `${name} description`, affectedClusters, relatedResources: [`${name} title`],
    detectedAt: '2025-01-01T00:00:00.000Z',
  }
}

describe.each([
  { category: 'event-correlation', Card: CrossClusterEventCorrelation },
  { category: 'cluster-delta', Card: ClusterDeltaDetector },
  { category: 'config-drift', Card: ConfigDriftHeatmap },
  { category: 'resource-imbalance', Card: ResourceImbalanceDetector },
] as const)('cluster filter in the $category card', ({ category, Card }) => {
  const FIRST = /^first (title|description)$/
  const SECOND = /^second (title|description)$/

  beforeEach(() => {
    vi.clearAllMocks()
    mockUseInsights.mockReturnValue({
      insightsByCategory: {
        [category]: [insight(category, 'first', ['alpha', 'beta']), insight(category, 'second', ['gamma', 'delta'])],
      },
      isLoading: false, isRefreshing: false, isDemoData: false, isFailed: false, consecutiveFailures: 0,
    })
  })

  it('leaves out insights that affect none of the selected clusters', () => {
    mockFilters.mockReturnValue({ selectedClusters: ['gamma'], isAllClustersSelected: false })
    render(<Card />)

    expect(screen.queryAllByText(FIRST)).toHaveLength(0)
    expect(screen.queryAllByText(SECOND).length).toBeGreaterThan(0)
  })

  it('shows every insight when all clusters are selected', () => {
    // With no filter the hook returns the known clusters, which may miss some.
    mockFilters.mockReturnValue({ selectedClusters: ['gamma'], isAllClustersSelected: true })
    render(<Card />)

    expect(screen.queryAllByText(FIRST).length).toBeGreaterThan(0)
    expect(screen.queryAllByText(SECOND).length).toBeGreaterThan(0)
  })
})

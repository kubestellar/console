import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const { mockUseClusters } = vi.hoisted(() => ({ mockUseClusters: vi.fn() }))

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))
vi.mock('../../../../hooks/useMCP', () => ({ useClusters: () => mockUseClusters() }))
vi.mock('../../../../hooks/useCachedData', () => ({
  useCachedGPUNodes: () => ({ nodes: [], isRefreshing: false, isDemoFallback: false, lastRefresh: null }),
}))
vi.mock('../../../../hooks/useGlobalFilters', () => ({
  useGlobalFilters: () => ({ selectedClusters: [], isAllClustersSelected: true }),
}))
vi.mock('../../CardDataContext', () => ({
  useCardDemoState: () => ({ showDemoBadge: false }),
  useCardLoadingState: () => ({ showSkeleton: false, showEmptyState: false }),
}))
vi.mock('../../../../lib/cards/cardHooks', () => ({
  useChartFilters: () => ({
    localClusterFilter: [], toggleClusterFilter: vi.fn(), clearClusterFilter: vi.fn(),
    availableClusters: [], showClusterFilter: false, setShowClusterFilter: vi.fn(),
    clusterFilterRef: { current: null },
  }),
}))
vi.mock('../../../../lib/cards/CardComponents', () => ({ CardControlsRow: () => null }))
vi.mock('../../../shared/TechnicalAcronym', () => ({
  TechnicalAcronym: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

import { RightSizeAdvisor } from '../RightSizeAdvisor'

const CAPACITY = { name: 'c1', nodeCount: 3, cpuCores: 10, memoryGB: 100 }

/** Renders the card with one cluster and expands its row. */
function renderCluster(fields: Record<string, unknown>) {
  mockUseClusters.mockReturnValue({
    deduplicatedClusters: [{ ...CAPACITY, ...fields }],
    isLoading: false, isRefreshing: false, isFailed: false, consecutiveFailures: 0, error: null, lastRefresh: null,
  })
  render(<RightSizeAdvisor />)
  fireEvent.click(screen.getByRole('button', { name: /c1/ }))
}

describe('RightSizeAdvisor', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows "No data" when usage and requests are missing', () => {
    renderCluster({})
    expect(screen.getByText('No data')).toBeInTheDocument()
    expect(screen.getByText('1 no data')).toBeInTheDocument()
    expect(screen.queryByText(/reclaimable/)).not.toBeInTheDocument()
  })

  it('treats requests of 0 as missing data', () => {
    renderCluster({ cpuRequestsCores: 0, memoryRequestsGB: 0 })
    expect(screen.getByText('No data')).toBeInTheDocument()
    expect(screen.queryByText(/reclaimable/)).not.toBeInTheDocument()
  })

  it('uses requests when the metrics API is not available', () => {
    renderCluster({ metricsAvailable: false, cpuUsageCores: 0, memoryUsageGB: 0, cpuRequestsCores: 6, memoryRequestsGB: 60 })
    expect(screen.getByText('Right-sized')).toBeInTheDocument()
    expect(screen.getByText('6/10 cores (60%)')).toBeInTheDocument()
    expect(screen.getByText('60/100 GB (60%)')).toBeInTheDocument()
  })

  it('prefers actual usage when the metrics API is available', () => {
    renderCluster({ metricsAvailable: true, cpuUsageCores: 9, memoryUsageGB: 90, cpuRequestsCores: 6, memoryRequestsGB: 60 })
    expect(screen.getByText('Under-provisioned')).toBeInTheDocument()
    expect(screen.getByText('9/10 cores (90%)')).toBeInTheDocument()
  })

  it('keeps the verdict of the resource that has data', () => {
    renderCluster({ cpuRequestsCores: 6 })
    expect(screen.getByText('Right-sized')).toBeInTheDocument()
    expect(screen.getByText('1 right-sized')).toBeInTheDocument()
    expect(screen.queryByText(/GB/)).not.toBeInTheDocument()
  })

  it('still reports low requests as over-provisioned', () => {
    renderCluster({ cpuRequestsCores: 1, memoryRequestsGB: 10 })
    expect(screen.getByText('Over-provisioned')).toBeInTheDocument()
    expect(screen.getByText(/~6 cores reclaimable/)).toBeInTheDocument()
  })
})

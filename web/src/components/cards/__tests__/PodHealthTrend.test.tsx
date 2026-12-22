import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'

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
  useCardDemoState: () => {
    const { isDemoMode } = mockUseDemoMode()
    return { shouldUseDemoData: isDemoMode, reason: isDemoMode ? 'global-demo-mode' : null, showDemoBadge: isDemoMode }
  },
}))

const mockPodIssues = vi.fn()
vi.mock('../../../hooks/useCachedData', () => ({
  useCachedPodIssues: () => mockPodIssues(),
}))

const mockUseClusters = vi.fn()
vi.mock('../../../hooks/useMCP', () => ({
  useClusters: () => mockUseClusters(),
}))

vi.mock('../../../hooks/useGlobalFilters', () => ({
  useGlobalFilters: () => ({ selectedClusters: [], isAllClustersSelected: true, selectedSeverities: [], isAllSeveritiesSelected: true, customFilter: '' }),
}))

// series[2] is Healthy
vi.mock('../../charts/LazyEChart', () => ({
  LazyEChart: ({ option }: { option: { series: Array<{ data: number[] }> } }) =>
    <div data-testid="trend">{option.series[2].data.join(',')}</div>,
}))

import { PodHealthTrend } from '../PodHealthTrend'

describe('PodHealthTrend', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUseDemoMode.mockReturnValue({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() })
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: false, hasData: true, isRefreshing: false })
    mockPodIssues.mockReturnValue({ issues: [], isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: Date.now() })
    mockUseClusters.mockReturnValue({ clusters: [], deduplicatedClusters: [], isLoading: false, isRefreshing: false, error: false, lastRefresh: Date.now() })
  })

  it('renders without crashing', () => {
    const { container } = render(<PodHealthTrend />)
    expect(container).toBeTruthy()
  })

  it('calls useCardLoadingState during render', () => {
    render(<PodHealthTrend />)
    expect(mockUseCardLoadingState).toHaveBeenCalled()
  })

  it('renders skeleton UI when data is loading', () => {
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: true, showEmptyState: false, hasData: false, isRefreshing: false })
    mockPodIssues.mockReturnValue({ issues: [], isLoading: true, isRefreshing: false, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: null })
    mockUseClusters.mockReturnValue({ clusters: [], deduplicatedClusters: [], isLoading: true, isRefreshing: false, error: false, lastRefresh: null })
    const { container } = render(<PodHealthTrend />)
    // Skeleton renders animate-pulse elements or similar loading indicators
    expect(container.innerHTML.length).toBeGreaterThan(0)
  })

  it('handles empty data state gracefully', () => {
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: true, hasData: false, isRefreshing: false })
    const { container } = render(<PodHealthTrend />)
    expect(container.innerHTML.length).toBeGreaterThan(0)
  })

  it('renders correctly in demo mode', () => {
    mockUseDemoMode.mockReturnValue({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() })
    const { container } = render(<PodHealthTrend />)
    expect(container).toBeTruthy()
  })

  it('renders correctly in non-demo mode', () => {
    mockUseDemoMode.mockReturnValue({ isDemoMode: false, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() })
    const { container } = render(<PodHealthTrend />)
    expect(container).toBeTruthy()
  })

  it('handles data fetch failure', () => {
    mockPodIssues.mockReturnValue({ issues: [], isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: true, consecutiveFailures: 3, error: 'Network error', lastRefresh: null })
    const { container } = render(<PodHealthTrend />)
    expect(container).toBeTruthy()
  })

  it('renders during background refresh with cached data', () => {
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: false, hasData: true, isRefreshing: true })
    mockPodIssues.mockReturnValue({ issues: [], isLoading: false, isRefreshing: true, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: Date.now() })
    const { container } = render(<PodHealthTrend />)
    expect(container).toBeTruthy()
  })

  it('renders with cluster data available', () => {
    mockUseClusters.mockReturnValue({
      clusters: [{ name: 'prod-cluster', healthy: true, reachable: true, nodeCount: 3, podCount: 10, cpuCores: 8, memoryGB: 16, cpuRequestsCores: 4, memoryRequestsGB: 8 }], deduplicatedClusters: [{ name: 'prod-cluster', healthy: true, reachable: true, nodeCount: 3, podCount: 10, cpuCores: 8, memoryGB: 16, cpuRequestsCores: 4, memoryRequestsGB: 8 }],
      isLoading: false, isRefreshing: false, error: false, lastRefresh: Date.now(),
    })
    const { container } = render(<PodHealthTrend />)
    expect(container).toBeTruthy()
  })

  it('reports demo fallback state', () => {
    mockPodIssues.mockReturnValue({ issues: [], isLoading: false, isRefreshing: false, isDemoFallback: true, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: Date.now() })
    render(<PodHealthTrend />)
    expect(mockUseCardLoadingState).toHaveBeenCalled()
  })

  describe('time range selector', () => {
    const MINUTE = 60_000
    const NOW = new Date('2026-01-15T12:00:00Z').getTime()
    const setPods = (podCount: number) => {
      const clusters = [{ name: 'c1', healthy: true, reachable: true, nodeCount: 1, podCount }]
      mockUseClusters.mockReturnValue({ clusters, deduplicatedClusters: clusters, isLoading: false, isRefreshing: false, isFailed: false, consecutiveFailures: 0 })
    }
    const plotted = () => screen.getByTestId('trend').textContent
    const selectRange = (value: string) => {
      const select = screen.getAllByRole('combobox').find(el => el.textContent?.includes('15 min')) as HTMLSelectElement
      fireEvent.change(select, { target: { value } })
    }
    const renderCard = () => {
      // The changing prop makes the memoized card render again with the new pod count
      const { rerender } = render(<PodHealthTrend />)
      return (minutes: number, podCount: number) => act(() => {
        vi.setSystemTime(NOW + minutes * MINUTE)
        setPods(podCount)
        rerender(<PodHealthTrend {...{ tick: minutes }} />)
      })
    }

    beforeEach(() => {
      localStorage.clear()
      mockUseDemoMode.mockReturnValue({ isDemoMode: false, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() })
      setPods(1)
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(NOW)
    })
    afterEach(() => { vi.useRealTimers() })

    it('changes the data that the chart plots', () => {
      const at = renderCard()
      at(100, 2)
      at(200, 3)

      selectRange('15m')
      expect(plotted()).toBe('2,3')
      selectRange('6h')
      expect(plotted()).toBe('1,2,3')
    })

    it('shows more than 20 changes', () => {
      const at = renderCard()
      for (let i = 1; i <= 30; i++) at(i, i + 1)
      expect(plotted()?.split(',')).toHaveLength(31)
    })

    it('drops saved points that have no timestamp', () => {
      localStorage.setItem('pod-health-trend-history', JSON.stringify({
        data: [{ time: '11:50', healthy: 9, issues: 0, pending: 0 }],
        timestamp: NOW,
      }))
      render(<PodHealthTrend />)
      expect(plotted()).toBe('1')
    })
  })
})

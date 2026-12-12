import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts?.count !== undefined ? `${key}:${opts.count}` : key,
  }),
}))

const mockUseCardLoadingState = vi.fn()
vi.mock('../../CardDataContext', () => ({
  useCardLoadingState: (opts: unknown) => mockUseCardLoadingState(opts),
}))

const mockUseCachedOperatorFramework = vi.fn()
vi.mock('../../../../hooks/useCachedData', () => ({
  useCachedOperatorFramework: (...args: unknown[]) => mockUseCachedOperatorFramework(...args),
}))

vi.mock('../../../../hooks/useMCP', () => ({
  useClusters: () => ({
    clusters: [{ name: 'cluster-1' }],
    deduplicatedClusters: [{ name: 'cluster-1' }],
    isLoading: false,
  }),
}))

vi.mock('../../../../lib/cards/cardHooks', () => ({
  useCardData: (items: unknown[]) => ({
    items,
    totalItems: (items as unknown[]).length,
    currentPage: 1,
    totalPages: 1,
    itemsPerPage: 5,
    goToPage: vi.fn(),
    needsPagination: false,
    setItemsPerPage: vi.fn(),
    filters: {
      search: '',
      setSearch: vi.fn(),
      localClusterFilter: [],
      toggleClusterFilter: vi.fn(),
      clearClusterFilter: vi.fn(),
      availableClusters: [{ name: 'cluster-1' }],
      showClusterFilter: false,
      setShowClusterFilter: vi.fn(),
      clusterFilterRef: { current: null },
    },
    sorting: {
      sortBy: 'kind',
      setSortBy: vi.fn(),
      sortDirection: 'asc',
      setSortDirection: vi.fn(),
    },
    containerRef: { current: null },
    containerStyle: {},
  }),
  useCardFilters: (items: unknown[]) => ({ filtered: items }),
  commonComparators: {
    string: () => () => 0,
  },
}))

vi.mock('../../../../lib/cards/CardComponents', () => ({
  // eslint-disable-next-line no-restricted-syntax -- test mock for CardSearchInput; raw <input> never renders in the app
  CardSearchInput: () => <input data-testid="search" />,
  CardControlsRow: () => <div data-testid="controls-row" />,
  CardPaginationFooter: () => <div data-testid="pagination" />,
}))

vi.mock('../../../../ui/Skeleton', () => ({
  Skeleton: () => <div data-testid="skeleton" />,
  SkeletonCardWithRefresh: () => <div data-testid="skeleton-card-with-refresh" />,
}))

vi.mock('../../../../ui/ClusterBadge', () => ({
  ClusterBadge: ({ cluster }: { cluster: string }) => <span>{cluster}</span>,
}))

vi.mock('../../../../ui/StatusBadge', () => ({
  StatusBadge: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}))

import { OperatorFrameworkStatus } from '../OperatorFrameworkStatus'

function makeResource(overrides: Record<string, unknown> = {}) {
  return {
    kind: 'InstallPlan',
    name: 'install-abc',
    namespace: 'operators',
    cluster: 'cluster-1',
    phase: 'Complete',
    source: 'community-operators',
    ...overrides,
  }
}

function defaultHookResult(overrides: Record<string, unknown> = {}) {
  return {
    operatorFramework: [makeResource()],
    isLoading: false,
    isRefreshing: false,
    isDemoFallback: false,
    isFailed: false,
    consecutiveFailures: 0,
    refetch: vi.fn(),
    ...overrides,
  }
}

describe('OperatorFrameworkStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUseCachedOperatorFramework.mockReturnValue(defaultHookResult())
    mockUseCardLoadingState.mockReturnValue({
      showSkeleton: false,
      showEmptyState: false,
      hasData: true,
      isRefreshing: false,
      loadingTimedOut: false,
    })
  })

  it('suppresses failure state when cached data exists', () => {
    mockUseCachedOperatorFramework.mockReturnValue(
      defaultHookResult({ isFailed: true, consecutiveFailures: 3 }),
    )

    render(<OperatorFrameworkStatus />)
    expect(mockUseCardLoadingState).toHaveBeenCalledWith(
      expect.objectContaining({
        hasAnyData: true,
        isFailed: false,
        consecutiveFailures: 3,
      }),
    )
  })

  it('preserves failure state when no data exists', () => {
    mockUseCachedOperatorFramework.mockReturnValue(
      defaultHookResult({ operatorFramework: [], isFailed: true, consecutiveFailures: 3 }),
    )

    render(<OperatorFrameworkStatus />)
    expect(mockUseCardLoadingState).toHaveBeenCalledWith(
      expect.objectContaining({
        hasAnyData: false,
        isFailed: true,
        consecutiveFailures: 3,
      }),
    )
  })

  it('passes isDemoData through to the loading-state report', () => {
    mockUseCachedOperatorFramework.mockReturnValue(
      defaultHookResult({ isDemoFallback: true }),
    )

    render(<OperatorFrameworkStatus />)
    expect(mockUseCardLoadingState).toHaveBeenCalledWith(
      expect.objectContaining({
        isDemoData: true,
      }),
    )
  })

  it('renders both install plan and catalog source rows with kind labels', () => {
    mockUseCachedOperatorFramework.mockReturnValue(
      defaultHookResult({
        operatorFramework: [
          makeResource(),
          makeResource({ kind: 'CatalogSource', name: 'operatorhubio-catalog', namespace: 'olm', phase: 'READY', source: 'quay.io/operatorhubio/catalog:latest' }),
        ],
      }),
    )

    const { container } = render(<OperatorFrameworkStatus />)
    const text = container.textContent || ''
    expect(text).toContain('install-abc')
    expect(text).toContain('operatorhubio-catalog')
    expect(text).toContain('InstallPlan')
    expect(text).toContain('CatalogSource')
    expect(text).toContain('Complete')
    expect(text).toContain('READY')
  })

  it('flags install plans requiring approval with the attention count', () => {
    mockUseCachedOperatorFramework.mockReturnValue(
      defaultHookResult({
        operatorFramework: [
          makeResource({ phase: 'RequiresApproval' }),
          makeResource({ name: 'install-def', phase: 'Complete' }),
          makeResource({ kind: 'CatalogSource', name: 'operatorhubio-catalog', namespace: 'olm', phase: 'READY' }),
        ],
      }),
    )

    const { container } = render(<OperatorFrameworkStatus />)
    const text = container.textContent || ''
    expect(text).toContain('operatorFramework.nNeedsAttention:1')
  })
})

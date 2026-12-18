import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { CRDHealth } from './CRDHealth'

vi.mock('./CardDataContext', () => ({
  useCardLoadingState: vi.fn(),
  useReportCardDataState: vi.fn(),
}))

vi.mock('../../hooks/useCRDs', () => ({
  useCRDs: vi.fn(),
}))

vi.mock('../../lib/cards/CardComponents', () => ({
  CardSearchInput: ({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) => (
    // eslint-disable-next-line no-restricted-syntax
    <input data-testid="card-search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
  ),
  CardControlsRow: () => null,
  CardPaginationFooter: () => null,
  CardAIActions: () => null,
  CardBody: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CardBodyLoaded: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CardBodyEmpty: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CardStatGrid: ({ children }: { children: React.ReactNode }) => <div data-testid="stat-grid">{children}</div>,
}))

vi.mock('../../lib/cards/cardHooks', () => ({
  useCardData: vi.fn(),
  commonComparators: {
    string: () => () => 0,
  },
}))

vi.mock('../ui/Skeleton', () => ({
  Skeleton: () => <div data-testid="skeleton" />,
}))

vi.mock('../ui/ClusterBadge', () => ({
  ClusterBadge: ({ cluster }: { cluster: string }) => <span data-testid="cluster-badge">{cluster}</span>,
}))

vi.mock('../../lib/cards/statusMappers', () => ({
  crdStatusIcons: { Established: () => null, NotEstablished: () => null, Terminating: () => null },
  crdStatusColors: { Established: 'green', NotEstablished: 'red', Terminating: 'yellow' },
}))

import { useCardLoadingState } from './CardDataContext'
import { useCRDs } from '../../hooks/useCRDs'
import { useCardData } from '../../lib/cards/cardHooks'

const mockLoadingState = vi.mocked(useCardLoadingState)
const mockUseCRDs = vi.mocked(useCRDs)
const mockUseCardData = vi.mocked(useCardData)

const baseLoadingState = {
  showSkeleton: false,
  showEmptyState: false,
  hasData: true,
  isRefreshing: false,
  loadingTimedOut: false,
}

const baseCRDs = {
  crds: [],
  isLoading: false,
  isRefreshing: false,
  isDemoFallback: false,
  isFailed: false,
  consecutiveFailures: 0,
}

const baseCardData = {
  items: [],
  totalItems: 0,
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
    availableClusters: [],
    showClusterFilter: false,
    setShowClusterFilter: vi.fn(),
    clusterFilterRef: { current: null },
  },
  sorting: {
    sortBy: 'status',
    setSortBy: vi.fn(),
    sortDirection: 'asc',
    setSortDirection: vi.fn(),
  },
  containerRef: { current: null },
  containerStyle: {},
}

describe('CRDHealth', () => {
  beforeEach(() => {
    mockLoadingState.mockReturnValue(baseLoadingState)
    mockUseCRDs.mockReturnValue(baseCRDs as unknown as ReturnType<typeof useCRDs>)
    mockUseCardData.mockReturnValue(baseCardData as unknown as ReturnType<typeof useCardData>)
  })

  it('renders skeleton while loading', () => {
    mockLoadingState.mockReturnValue({ ...baseLoadingState, showSkeleton: true, hasData: false })
    const { container } = render(<CRDHealth />)
    expect(container.firstChild).toBeTruthy()
    expect(container.querySelector('[data-testid="skeleton"]')).toBeInTheDocument()
  })

  it('renders empty state when no CRDs found', () => {
    mockLoadingState.mockReturnValue({ ...baseLoadingState, showEmptyState: true, hasData: false })
    render(<CRDHealth />)
    expect(screen.getByText('crdHealth.noCRDs')).toBeInTheDocument()
  })

  it('renders error state when no clusters available', () => {
    render(<CRDHealth />)
    expect(screen.getByText('common:common.noClustersAvailable')).toBeInTheDocument()
  })

  it('renders happy-path with CRD data', () => {
    const crds = [
      { name: 'widgets.example.com', group: 'example.com', version: 'v1', cluster: 'prod', status: 'Established', instances: 3, scope: 'Namespaced' },
      { name: 'gadgets.example.com', group: 'example.com', version: 'v1beta1', cluster: 'prod', status: 'Established', instances: 1, scope: 'Cluster' },
    ]
    mockUseCRDs.mockReturnValue({ ...baseCRDs, crds } as unknown as ReturnType<typeof useCRDs>)
    mockUseCardData.mockReturnValue({ ...baseCardData, items: crds, totalItems: 2, filters: { ...baseCardData.filters, availableClusters: ['prod'] } } as unknown as ReturnType<typeof useCardData>)
    const { container } = render(<CRDHealth />)
    expect(container.firstChild).toBeTruthy()
  })

  it('says so when the filters hide every CRD', () => {
    mockUseCRDs.mockReturnValue({ ...baseCRDs, crds: [
      { name: 'certs', cluster: 'prod', group: 'cert-manager.io', version: 'v1', scope: 'Namespaced', status: 'Established', instances: 3 },
    ] } as unknown as ReturnType<typeof useCRDs>)
    mockUseCardData.mockReturnValue({ ...baseCardData, items: [], totalItems: 0, filters: { ...baseCardData.filters, search: 'zzz', availableClusters: ['prod'] } } as unknown as ReturnType<typeof useCardData>)
    render(<CRDHealth />)
    expect(screen.getByText(/noMatchingCRDs/)).toBeTruthy()
  })

  it('renders without crashing', () => {
    const { container } = render(<CRDHealth />)
    expect(container.firstChild).toBeTruthy()
  })
})

import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, fallback?: string | Record<string, unknown>) =>
      typeof fallback === 'string' ? fallback : key,
  }),
}))

const mockUseCachedKarpenterStatus = vi.fn()
vi.mock('../../../../hooks/useCachedKarpenterStatus', () => ({
  useCachedKarpenterStatus: () => mockUseCachedKarpenterStatus(),
}))

const mockUseCardLoadingState = vi.fn()
vi.mock('../../CardDataContext', () => ({
  useCardLoadingState: (opts: unknown) => mockUseCardLoadingState(opts),
}))

vi.mock('../../../../lib/cards/CardComponents', () => ({}))

import { KarpenterStatus } from '../index'
import type { KarpenterStatus as KarpenterStatusData } from '../../../../types/karpenter'

const HEALTHY_DATA: KarpenterStatusData = {
  status: 'Degraded',
  nodePools: [
    { name: 'default', status: 'True', nodeClaims: 2, disruptionBudget: '10%' },
    { name: 'gpu', status: 'True', nodeClaims: 1, disruptionBudget: '20%' },
  ],
  nodeClaims: [
    { name: 'default-abc12', nodeName: 'ip-10-0-1-42', status: 'Launched', pool: 'default', zone: 'us-east-1a', instanceType: 'm5.large' },
    { name: 'default-def34', status: 'Pending', pool: 'default', zone: 'us-east-1b' },
    { name: 'gpu-xyz98', status: 'Launched', pool: 'gpu', instanceType: 'g5.xlarge' },
  ],
  pendingCount: 1,
  launchedCount: 2,
}

function setup(overrides?: Record<string, unknown>) {
  mockUseCachedKarpenterStatus.mockReturnValue({
    data: HEALTHY_DATA,
    isLoading: false,
    isRefreshing: false,
    isDemoFallback: false,
    isFailed: false,
    consecutiveFailures: 0,
    lastRefresh: Date.now(),
    ...overrides,
  })
  mockUseCardLoadingState.mockReturnValue({
    showSkeleton: false,
    showEmptyState: false,
  })
}

describe('KarpenterStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setup()
  })

  it('renders node pools and their disruption budgets', () => {
    render(<KarpenterStatus />)
    expect(screen.getByText('default')).toBeInTheDocument()
    expect(screen.getByText('gpu')).toBeInTheDocument()
    expect(screen.getByText('10%')).toBeInTheDocument()
    expect(screen.getByText('20%')).toBeInTheDocument()
  })

  it('renders node claims with their lifecycle phases', () => {
    render(<KarpenterStatus />)
    expect(screen.getByText('default-abc12')).toBeInTheDocument()
    expect(screen.getByText('default-def34')).toBeInTheDocument()
    expect(screen.getByText('gpu-xyz98')).toBeInTheDocument()
    expect(screen.getByText('m5.large')).toBeInTheDocument()
  })

  it('shows the not-detected empty state when NotInstalled and not demo', () => {
    mockUseCachedKarpenterStatus.mockReturnValue({
      data: { status: 'NotInstalled', nodePools: [], nodeClaims: [], pendingCount: 0, launchedCount: 0 },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: false,
      consecutiveFailures: 0,
      lastRefresh: Date.now(),
    })
    render(<KarpenterStatus />)
    expect(screen.getByText('karpenter.notDetected')).toBeInTheDocument()
  })

  it('renders the fetch-error state when the live fetch failed with no data', () => {
    mockUseCachedKarpenterStatus.mockReturnValue({
      data: { status: 'NotInstalled', nodePools: [], nodeClaims: [], pendingCount: 0, launchedCount: 0 },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: true,
      consecutiveFailures: 2,
      lastRefresh: Date.now(),
    })
    render(<KarpenterStatus />)
    expect(screen.getByText('karpenter.fetchError')).toBeInTheDocument()
  })

  it('marks the demo badge when serving demo data', () => {
    setup({ isDemoFallback: true })
    const { container } = render(<KarpenterStatus />)
    expect(container.querySelector('[data-demo="true"]')).not.toBeNull()
  })
})

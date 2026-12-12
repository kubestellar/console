import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}))

const mockUseCachedNotaryStatus = vi.fn()
vi.mock('../../../../hooks/useCachedNotaryStatus', () => ({
  useCachedNotaryStatus: () => mockUseCachedNotaryStatus(),
}))

const mockUseCardLoadingState = vi.fn()
vi.mock('../../CardDataContext', () => ({
  useCardLoadingState: (opts: unknown) => mockUseCardLoadingState(opts),
}))

vi.mock('../../../../lib/cards/CardComponents', () => ({}))

import { NotaryStatus } from '../index'
import type { NotaryStatus as NotaryStatusData } from '../../../../types/notary'

const HEALTHY_DATA: NotaryStatusData = {
  status: 'Healthy',
  pods: [
    { name: 'notary-signer-abc', namespace: 'notary', status: 'Running', ready: '2/2', component: 'signer' },
    { name: 'notary-server-xyz', namespace: 'notary', status: 'Running', ready: '1/1', component: 'server' },
  ],
  signerCount: 1,
}

function setup(overrides?: Record<string, unknown>) {
  mockUseCachedNotaryStatus.mockReturnValue({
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

describe('NotaryStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setup()
  })

  it('renders component pods from live data', () => {
    render(<NotaryStatus />)
    expect(screen.getByText('notary-signer-abc')).toBeInTheDocument()
    expect(screen.getByText('notary-server-xyz')).toBeInTheDocument()
  })

  it('shows the not-detected empty state when NotInstalled and not demo', () => {
    mockUseCachedNotaryStatus.mockReturnValue({
      data: { status: 'NotInstalled', pods: [], signerCount: 0 },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: false,
      consecutiveFailures: 0,
      lastRefresh: Date.now(),
    })
    render(<NotaryStatus />)
    expect(screen.getByText('notary.notDetected')).toBeInTheDocument()
    expect(screen.getByText('notary.notDetectedHint')).toBeInTheDocument()
  })

  it('shows the fetch error state when the live fetch failed with no data', () => {
    mockUseCachedNotaryStatus.mockReturnValue({
      data: { status: 'NotInstalled', pods: [], signerCount: 0 },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: true,
      consecutiveFailures: 2,
      lastRefresh: Date.now(),
    })
    render(<NotaryStatus />)
    expect(screen.getByText('notary.fetchError')).toBeInTheDocument()
    expect(screen.queryByText('notary.notDetected')).not.toBeInTheDocument()
  })

  it('renders signer count', () => {
    render(<NotaryStatus />)
    expect(screen.getByText('1')).toBeInTheDocument()
  })

  it('passes isDemoData and consecutiveFailures through to useCardLoadingState', () => {
    render(<NotaryStatus />)
    const opts = mockUseCardLoadingState.mock.calls[0][0] as Record<string, unknown>
    expect(opts.isDemoData).toBe(false)
    expect(opts.consecutiveFailures).toBe(0)
  })
})

import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}))

const mockUseCachedMetal3Status = vi.fn()
vi.mock('../../../../hooks/useCachedMetal3Status', () => ({
  useCachedMetal3Status: () => mockUseCachedMetal3Status(),
}))

const mockUseCardLoadingState = vi.fn()
vi.mock('../../CardDataContext', () => ({
  useCardLoadingState: (opts: unknown) => mockUseCardLoadingState(opts),
}))

vi.mock('../../../../lib/cards/CardComponents', () => ({}))

import { Metal3Status } from '../index'
import type { Metal3Status as Metal3StatusData } from '../../../../types/metal3'

const HEALTHY_DATA: Metal3StatusData = {
  status: 'Healthy',
  hosts: [
    { name: 'node-a', namespace: 'metal3', provisioningState: 'provisioned', bmcPowered: 'true', online: true },
    { name: 'node-b', namespace: 'metal3', provisioningState: 'available', bmcPowered: 'false', online: false },
  ],
}

function setup(overrides?: Record<string, unknown>) {
  mockUseCachedMetal3Status.mockReturnValue({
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

describe('Metal3Status', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setup()
  })

  it('renders bare metal hosts from live data', () => {
    render(<Metal3Status />)
    expect(screen.getByText('node-a')).toBeInTheDocument()
    expect(screen.getByText('node-b')).toBeInTheDocument()
  })

  it('shows the not-detected empty state when NotInstalled and not demo', () => {
    mockUseCachedMetal3Status.mockReturnValue({
      data: { status: 'NotInstalled', hosts: [] },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: false,
      consecutiveFailures: 0,
      lastRefresh: Date.now(),
    })
    render(<Metal3Status />)
    expect(screen.getByText('metal3.notDetected')).toBeInTheDocument()
    expect(screen.getByText('metal3.notDetectedHint')).toBeInTheDocument()
  })

  it('shows the fetch error state when the live fetch failed with no data', () => {
    mockUseCachedMetal3Status.mockReturnValue({
      data: { status: 'NotInstalled', hosts: [] },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: true,
      consecutiveFailures: 2,
      lastRefresh: Date.now(),
    })
    render(<Metal3Status />)
    expect(screen.getByText('metal3.fetchError')).toBeInTheDocument()
    expect(screen.queryByText('metal3.notDetected')).not.toBeInTheDocument()
  })

  it('renders provisioning state badges', () => {
    render(<Metal3Status />)
    // The badge renders t(`metal3.state_${state}`, state); the i18n mock
    // returns the fallback, which is the raw state string.
    expect(screen.getByText('provisioned')).toBeInTheDocument()
    expect(screen.getByText('available')).toBeInTheDocument()
  })

  it('passes isDemoData and consecutiveFailures through to useCardLoadingState', () => {
    render(<Metal3Status />)
    const opts = mockUseCardLoadingState.mock.calls[0][0] as Record<string, unknown>
    expect(opts.isDemoData).toBe(false)
    expect(opts.consecutiveFailures).toBe(0)
  })
})

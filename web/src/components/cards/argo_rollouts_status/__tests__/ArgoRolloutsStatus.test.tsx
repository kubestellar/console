import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    // Interpolation calls pass an options object as the second argument;
    // returning it verbatim makes React choke on a non-child object.
    t: (key: string, opts?: string | Record<string, unknown>) =>
      typeof opts === 'string' ? opts : key,
  }),
}))

const mockUseCachedArgoRolloutsStatus = vi.fn()
vi.mock('../../../../hooks/useCachedArgoRolloutsStatus', () => ({
  useCachedArgoRolloutsStatus: () => mockUseCachedArgoRolloutsStatus(),
}))

const mockUseCardLoadingState = vi.fn()
vi.mock('../../CardDataContext', () => ({
  useCardLoadingState: (opts: unknown) => mockUseCardLoadingState(opts),
}))

vi.mock('../../../../lib/cards/CardComponents', () => ({}))

import { ArgoRolloutsStatus } from '../index'
import type { ArgoRolloutsStatus as ArgoRolloutsStatusData } from '../../../../types/argo_rollouts'

const HEALTHY_DATA: ArgoRolloutsStatusData = {
  status: 'Healthy',
  rollouts: [
    // Live data carries the Ready condition status vocabulary and the
    // strategy/step progress fields.
    { name: 'web-canary', namespace: 'rollouts', status: 'True', strategy: 'canary', currentStep: 1, totalSteps: 3 },
    { name: 'api-bluegreen', namespace: 'rollouts', status: 'True', strategy: 'blueGreen', currentStep: 0, totalSteps: 0 },
  ],
  analysisRuns: [
    { name: 'success-rate-check', namespace: 'rollouts', status: 'Successful' },
    { name: 'latency-check', namespace: 'rollouts', status: 'Running' },
  ],
  experiments: 2,
}

function setup(overrides?: Record<string, unknown>) {
  mockUseCachedArgoRolloutsStatus.mockReturnValue({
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

describe('ArgoRolloutsStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setup()
  })

  it('renders rollouts with strategy labels', () => {
    render(<ArgoRolloutsStatus />)
    expect(screen.getByText('web-canary')).toBeInTheDocument()
    expect(screen.getByText('api-bluegreen')).toBeInTheDocument()
    expect(screen.getByText('canary')).toBeInTheDocument()
    expect(screen.getByText('blueGreen')).toBeInTheDocument()
  })

  it('renders analysis run and experiment counts', () => {
    render(<ArgoRolloutsStatus />)
    // Analysis runs (2) and experiments (2) both render a "2" tile.
    expect(screen.getAllByText('2').length).toBeGreaterThanOrEqual(1)
  })

  it('shows the not-detected empty state when NotInstalled and not demo', () => {
    mockUseCachedArgoRolloutsStatus.mockReturnValue({
      data: { status: 'NotInstalled', rollouts: [], analysisRuns: [], experiments: 0 },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: false,
      consecutiveFailures: 0,
      lastRefresh: Date.now(),
    })
    render(<ArgoRolloutsStatus />)
    expect(screen.getByText('argoRollouts.notDetected')).toBeInTheDocument()
  })

  it('renders the skeleton when loading with no data', () => {
    mockUseCardLoadingState.mockReturnValue({
      showSkeleton: true,
      showEmptyState: false,
    })
    const { container } = render(<ArgoRolloutsStatus />)
    expect(container.firstChild).toBeTruthy()
  })

  it('marks the card as demo data when the hook falls back', () => {
    mockUseCachedArgoRolloutsStatus.mockReturnValue({
      data: HEALTHY_DATA,
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: true,
      isFailed: false,
      consecutiveFailures: 0,
      lastRefresh: Date.now(),
    })
    const { container } = render(<ArgoRolloutsStatus />)
    expect(container.firstChild).toHaveAttribute('data-demo', 'true')
  })

  it('shows the fetch error when the live fetch failed with no data', () => {
    mockUseCachedArgoRolloutsStatus.mockReturnValue({
      data: { status: 'NotInstalled', rollouts: [], analysisRuns: [], experiments: 0 },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: true,
      consecutiveFailures: 3,
      lastRefresh: Date.now(),
    })
    render(<ArgoRolloutsStatus />)
    expect(screen.getByText('argoRollouts.fetchError')).toBeInTheDocument()
  })
})

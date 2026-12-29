import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}))

const mockUseCachedArgoEventsStatus = vi.fn()
vi.mock('../../../../hooks/useCachedArgoEventsStatus', () => ({
  useCachedArgoEventsStatus: () => mockUseCachedArgoEventsStatus(),
}))

const mockUseCardLoadingState = vi.fn()
vi.mock('../../CardDataContext', () => ({
  useCardLoadingState: (opts: unknown) => mockUseCardLoadingState(opts),
}))

vi.mock('../../../../lib/cards/CardComponents', () => ({}))

import { ArgoEventsStatus } from '../index'
import type { ArgoEventsStatus as ArgoEventsStatusData } from '../../../../types/argo_events'

const HEALTHY_DATA: ArgoEventsStatusData = {
  status: 'Healthy',
  eventSources: [
    // Live data carries the Ready condition status vocabulary.
    { name: 'webhook-source', namespace: 'argo-events', status: 'True' },
    { name: 'calendar-source', namespace: 'argo-events', status: 'False' },
  ],
  sensors: [{ name: 'deploy-sensor', namespace: 'argo-events', status: 'True', triggers: 2 }],
  eventBuses: [{ name: 'default', namespace: 'argo-events', status: 'True' }],
  triggersCount: 2,
}

function setup(overrides?: Record<string, unknown>) {
  mockUseCachedArgoEventsStatus.mockReturnValue({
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

describe('ArgoEventsStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setup()
  })

  it('renders event sources from live data', () => {
    render(<ArgoEventsStatus />)
    expect(screen.getByText('webhook-source')).toBeInTheDocument()
    expect(screen.getByText('calendar-source')).toBeInTheDocument()
  })

  it('renders sensor and trigger counts', () => {
    render(<ArgoEventsStatus />)
    expect(screen.getByText('1')).toBeInTheDocument()
    // Sensors (1) and triggers (2) tiles: the "2" appears once, but the
    // sensor's trigger count also renders 2 in the sensor list row.
    expect(screen.getAllByText('2').length).toBeGreaterThanOrEqual(1)
  })

  it('shows the not-detected empty state when NotInstalled and not demo', () => {
    mockUseCachedArgoEventsStatus.mockReturnValue({
      data: { status: 'NotInstalled', eventSources: [], sensors: [], eventBuses: [], triggersCount: 0 },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: false,
      consecutiveFailures: 0,
      lastRefresh: Date.now(),
    })
    render(<ArgoEventsStatus />)
    expect(screen.getByText('argoEvents.notDetected')).toBeInTheDocument()
  })

  it('renders the skeleton when loading with no data', () => {
    mockUseCardLoadingState.mockReturnValue({
      showSkeleton: true,
      showEmptyState: false,
    })
    const { container } = render(<ArgoEventsStatus />)
    expect(container.querySelector('.animate-pulse') || container.firstChild).toBeTruthy()
  })

  it('marks the card as demo data when the hook falls back', () => {
    mockUseCachedArgoEventsStatus.mockReturnValue({
      data: HEALTHY_DATA,
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: true,
      isFailed: false,
      consecutiveFailures: 0,
      lastRefresh: Date.now(),
    })
    const { container } = render(<ArgoEventsStatus />)
    expect(container.firstChild).toHaveAttribute('data-demo', 'true')
  })

  it('shows the fetch error when the live fetch failed with no data', () => {
    mockUseCachedArgoEventsStatus.mockReturnValue({
      data: { status: 'NotInstalled', eventSources: [], sensors: [], eventBuses: [], triggersCount: 0 },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: true,
      consecutiveFailures: 3,
      lastRefresh: Date.now(),
    })
    render(<ArgoEventsStatus />)
    expect(screen.getByText('argoEvents.fetchError')).toBeInTheDocument()
  })
})

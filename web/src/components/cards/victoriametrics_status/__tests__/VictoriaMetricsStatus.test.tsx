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

const mockUseCachedVictoriaMetricsStatus = vi.fn()
vi.mock('../../../../hooks/useCachedVictoriaMetricsStatus', () => ({
  useCachedVictoriaMetricsStatus: () => mockUseCachedVictoriaMetricsStatus(),
}))

const mockUseCardLoadingState = vi.fn()
vi.mock('../../CardDataContext', () => ({
  useCardLoadingState: (opts: unknown) => mockUseCardLoadingState(opts),
}))

vi.mock('../../../../lib/cards/CardComponents', () => ({}))

import { VictoriaMetricsStatus } from '../index'
import type { VictoriaMetricsStatus as VictoriaMetricsStatusData } from '../../../../types/victoriametrics'

const HEALTHY_DATA: VictoriaMetricsStatusData = {
  status: 'Healthy',
  singles: [
    { name: 'vmsingle-demo', namespace: 'monitoring', status: 'operational', replicas: 1, storage: '/storage' },
  ],
  clusters: [
    { name: 'vmcluster-demo', namespace: 'monitoring', status: 'operational', replicas: 2, selects: 2, storages: 3, inserts: 2 },
  ],
  alerts: [
    { name: 'vmalert-demo', namespace: 'monitoring', status: 'operational', replicas: 2 },
  ],
  replicas: 2,
}

function setup(overrides?: Record<string, unknown>) {
  mockUseCachedVictoriaMetricsStatus.mockReturnValue({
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

describe('VictoriaMetricsStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setup()
  })

  it('renders singles, clusters, and alert components from live data', () => {
    render(<VictoriaMetricsStatus />)
    expect(screen.getByText('vmsingle-demo')).toBeInTheDocument()
    expect(screen.getByText('vmcluster-demo')).toBeInTheDocument()
    expect(screen.getByText('vmalert-demo')).toBeInTheDocument()
  })

  it('renders component statuses', () => {
    render(<VictoriaMetricsStatus />)
    expect(screen.getAllByText('operational').length).toBeGreaterThanOrEqual(3)
  })

  it('shows the not-detected empty state when NotInstalled and not demo', () => {
    mockUseCachedVictoriaMetricsStatus.mockReturnValue({
      data: { status: 'NotInstalled', singles: [], clusters: [], alerts: [], replicas: 0 },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: false,
      consecutiveFailures: 0,
      lastRefresh: Date.now(),
    })
    render(<VictoriaMetricsStatus />)
    expect(screen.getByText('victoriaMetrics.notDetected')).toBeInTheDocument()
  })

  it('renders the fetch-error state when the live fetch failed with no data', () => {
    mockUseCachedVictoriaMetricsStatus.mockReturnValue({
      data: { status: 'NotInstalled', singles: [], clusters: [], alerts: [], replicas: 0 },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: true,
      consecutiveFailures: 2,
      lastRefresh: Date.now(),
    })
    render(<VictoriaMetricsStatus />)
    expect(screen.getByText('victoriaMetrics.fetchError')).toBeInTheDocument()
  })

  it('marks the demo badge when serving demo data', () => {
    setup({ isDemoFallback: true })
    const { container } = render(<VictoriaMetricsStatus />)
    expect(container.querySelector('[data-demo="true"]')).not.toBeNull()
  })
})

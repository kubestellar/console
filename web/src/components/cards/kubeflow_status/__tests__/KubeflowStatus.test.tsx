import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}))

const mockUseCachedKubeflowStatus = vi.fn()
vi.mock('../../../../hooks/useCachedKubeflowStatus', () => ({
  useCachedKubeflowStatus: () => mockUseCachedKubeflowStatus(),
}))

const mockUseCardLoadingState = vi.fn()
vi.mock('../../CardDataContext', () => ({
  useCardLoadingState: (opts: unknown) => mockUseCardLoadingState(opts),
}))

vi.mock('../../../../lib/cards/CardComponents', () => ({}))

import { KubeflowStatus } from '../index'
import type { KubeflowStatus as KubeflowStatusData } from '../../../../types/kubeflow'

const HEALTHY_DATA: KubeflowStatusData = {
  status: 'Healthy',
  runs: [
    // Live data carries the Ready/Succeeded condition status vocabulary.
    { name: 'training-run-1', namespace: 'kubeflow', status: 'True' },
    { name: 'training-run-2', namespace: 'kubeflow', status: 'Running' },
  ],
  notebooks: [{ name: 'jupyter-user-1', namespace: 'kubeflow', status: 'True' }],
  experiments: 4,
}

function setup(overrides?: Record<string, unknown>) {
  mockUseCachedKubeflowStatus.mockReturnValue({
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

describe('KubeflowStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setup()
  })

  it('renders pipeline runs from live data', () => {
    render(<KubeflowStatus />)
    expect(screen.getByText('training-run-1')).toBeInTheDocument()
    expect(screen.getByText('training-run-2')).toBeInTheDocument()
  })

  it('renders notebook and experiment counts', () => {
    render(<KubeflowStatus />)
    expect(screen.getByText('4')).toBeInTheDocument()
    expect(screen.getByText('1')).toBeInTheDocument()
  })

  it('shows the not-detected empty state when NotInstalled and not demo', () => {
    mockUseCachedKubeflowStatus.mockReturnValue({
      data: { status: 'NotInstalled', runs: [], notebooks: [], experiments: 0 },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: false,
      consecutiveFailures: 0,
      lastRefresh: Date.now(),
    })
    render(<KubeflowStatus />)
    expect(screen.getByText('kubeflow.notDetected')).toBeInTheDocument()
    expect(screen.getByText('kubeflow.notDetectedHint')).toBeInTheDocument()
  })

  it('shows the fetch error state when the live fetch failed with no data', () => {
    mockUseCachedKubeflowStatus.mockReturnValue({
      data: { status: 'NotInstalled', runs: [], notebooks: [], experiments: 0 },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: true,
      consecutiveFailures: 2,
      lastRefresh: Date.now(),
    })
    render(<KubeflowStatus />)
    expect(screen.getByText('kubeflow.fetchError')).toBeInTheDocument()
    expect(screen.queryByText('kubeflow.notDetected')).not.toBeInTheDocument()
  })

  it('keeps showing data when a refresh fails but data exists', () => {
    mockUseCachedKubeflowStatus.mockReturnValue({
      data: HEALTHY_DATA,
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: true,
      consecutiveFailures: 1,
      lastRefresh: Date.now(),
    })
    render(<KubeflowStatus />)
    expect(screen.getByText('training-run-1')).toBeInTheDocument()
    expect(screen.queryByText('kubeflow.fetchError')).not.toBeInTheDocument()
  })

  it('renders demo data when in demo fallback', () => {
    mockUseCachedKubeflowStatus.mockReturnValue({
      data: HEALTHY_DATA,
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: true,
      isFailed: false,
      consecutiveFailures: 0,
      lastRefresh: Date.now(),
    })
    render(<KubeflowStatus />)
    expect(screen.getByText('training-run-1')).toBeInTheDocument()
  })

  it('passes isDemoData through to useCardLoadingState', () => {
    render(<KubeflowStatus />)
    const opts = mockUseCardLoadingState.mock.calls[0][0] as Record<string, unknown>
    expect(opts.isDemoData).toBe(false)
    expect(opts.consecutiveFailures).toBe(0)
  })
})

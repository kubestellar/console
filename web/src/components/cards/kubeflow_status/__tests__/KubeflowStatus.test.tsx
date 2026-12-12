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
    { name: 'training-run-1', namespace: 'kubeflow', status: 'Succeeded' },
    { name: 'training-run-2', namespace: 'kubeflow', status: 'Running' },
  ],
  notebooks: [{ name: 'jupyter-user-1', namespace: 'kubeflow', status: 'Running' }],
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
    expect(screen.getByText('Kubeflow Not Detected')).toBeInTheDocument()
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

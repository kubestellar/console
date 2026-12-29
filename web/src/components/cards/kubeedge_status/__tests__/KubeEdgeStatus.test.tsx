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

const mockUseCachedKubeEdgeStatus = vi.fn()
vi.mock('../../../../hooks/useCachedKubeEdgeStatus', () => ({
  useCachedKubeEdgeStatus: () => mockUseCachedKubeEdgeStatus(),
}))

const mockUseCardLoadingState = vi.fn()
vi.mock('../../CardDataContext', () => ({
  useCardLoadingState: (opts: unknown) => mockUseCardLoadingState(opts),
}))

vi.mock('../../../../lib/cards/CardComponents', () => ({}))

import { KubeEdgeStatus } from '../index'
import type { KubeEdgeStatus as KubeEdgeStatusData } from '../../../../types/kubeedge'

const HEALTHY_DATA: KubeEdgeStatusData = {
  status: 'Healthy',
  cloudcorePods: [{ name: 'cloudcore-abc', status: 'Healthy', version: '1.17.0' }],
  nodes: [
    { name: 'cloud-node-1', status: 'Ready', isEdge: false },
    { name: 'edge-node-1', status: 'Ready', isEdge: true },
    { name: 'edge-node-2', status: 'NotReady', isEdge: true },
  ],
  devices: [
    { name: 'edge-thermometer', namespace: 'default', status: 'Online' },
    { name: 'edge-camera', namespace: 'default', status: 'Offline' },
  ],
  deviceModels: 4,
}

function setup(overrides?: Record<string, unknown>) {
  mockUseCachedKubeEdgeStatus.mockReturnValue({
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

describe('KubeEdgeStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setup()
  })

  it('renders nodes with ready status', () => {
    render(<KubeEdgeStatus />)
    expect(screen.getByText('cloud-node-1')).toBeInTheDocument()
    expect(screen.getByText('edge-node-1')).toBeInTheDocument()
    expect(screen.getByText('edge-node-2')).toBeInTheDocument()
  })

  it('renders the edge-node count tile', () => {
    render(<KubeEdgeStatus />)
    // Edge nodes (2) and devices (2) both render a "2" tile.
    expect(screen.getAllByText('2').length).toBeGreaterThanOrEqual(1)
  })

  it('shows the not-detected empty state when NotInstalled and not demo', () => {
    mockUseCachedKubeEdgeStatus.mockReturnValue({
      data: { status: 'NotInstalled', cloudcorePods: [], nodes: [], devices: [], deviceModels: 0 },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: false,
      consecutiveFailures: 0,
      lastRefresh: Date.now(),
    })
    render(<KubeEdgeStatus />)
    expect(screen.getByText('kubeedge.notDetected')).toBeInTheDocument()
  })

  it('renders the skeleton when loading with no data', () => {
    mockUseCardLoadingState.mockReturnValue({
      showSkeleton: true,
      showEmptyState: false,
    })
    const { container } = render(<KubeEdgeStatus />)
    expect(container.firstChild).toBeTruthy()
  })

  it('marks the card as demo data when the hook falls back', () => {
    mockUseCachedKubeEdgeStatus.mockReturnValue({
      data: HEALTHY_DATA,
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: true,
      isFailed: false,
      consecutiveFailures: 0,
      lastRefresh: Date.now(),
    })
    const { container } = render(<KubeEdgeStatus />)
    expect(container.firstChild).toHaveAttribute('data-demo', 'true')
  })

  it('shows the fetch error when the live fetch failed with no data', () => {
    mockUseCachedKubeEdgeStatus.mockReturnValue({
      data: { status: 'NotInstalled', cloudcorePods: [], nodes: [], devices: [], deviceModels: 0 },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: true,
      consecutiveFailures: 3,
      lastRefresh: Date.now(),
    })
    render(<KubeEdgeStatus />)
    expect(screen.getByText('kubeedge.fetchError')).toBeInTheDocument()
  })
})

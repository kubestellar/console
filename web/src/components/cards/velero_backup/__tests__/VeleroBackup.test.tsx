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

const mockUseCachedVeleroBackupStatus = vi.fn()
vi.mock('../../../../hooks/useCachedVeleroBackupStatus', () => ({
  useCachedVeleroBackupStatus: () => mockUseCachedVeleroBackupStatus(),
}))

const mockUseCardLoadingState = vi.fn()
vi.mock('../../CardDataContext', () => ({
  useCardLoadingState: (opts: unknown) => mockUseCardLoadingState(opts),
}))

vi.mock('../../../../lib/cards/CardComponents', () => ({}))

import { VeleroBackup } from '../index'
import type { VeleroBackupStatus as VeleroBackupStatusData } from '../../../../types/velero'

const HEALTHY_DATA: VeleroBackupStatusData = {
  status: 'Healthy',
  backups: [
    { name: 'daily-20261230', namespace: 'velero', phase: 'Completed', completedAt: '2026-12-30T02:15:30Z', errors: 0, warnings: 2 },
    { name: 'daily-20261229', namespace: 'velero', phase: 'Failed', completedAt: '2026-12-29T02:10:00Z', errors: 3, warnings: 0 },
  ],
  locations: [
    { name: 'default', namespace: 'velero', phase: 'Available', lastSynced: '2026-12-30T02:09:00Z' },
  ],
  completedCount: 1,
  failedCount: 1,
}

function setup(overrides?: Record<string, unknown>) {
  mockUseCachedVeleroBackupStatus.mockReturnValue({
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

describe('VeleroBackup', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setup()
  })

  it('renders backups from live data', () => {
    render(<VeleroBackup />)
    expect(screen.getByText('daily-20261230')).toBeInTheDocument()
    expect(screen.getByText('daily-20261229')).toBeInTheDocument()
  })

  it('renders the storage location and its phase', () => {
    render(<VeleroBackup />)
    expect(screen.getByText('default')).toBeInTheDocument()
    expect(screen.getByText('Available')).toBeInTheDocument()
  })

  it('shows the not-detected empty state when NotInstalled and not demo', () => {
    mockUseCachedVeleroBackupStatus.mockReturnValue({
      data: { status: 'NotInstalled', backups: [], locations: [], completedCount: 0, failedCount: 0 },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: false,
      consecutiveFailures: 0,
      lastRefresh: Date.now(),
    })
    render(<VeleroBackup />)
    expect(screen.getByText('veleroBackup.notDetected')).toBeInTheDocument()
  })

  it('renders the fetch-error state when the live fetch failed with no data', () => {
    mockUseCachedVeleroBackupStatus.mockReturnValue({
      data: { status: 'NotInstalled', backups: [], locations: [], completedCount: 0, failedCount: 0 },
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      isFailed: true,
      consecutiveFailures: 2,
      lastRefresh: Date.now(),
    })
    render(<VeleroBackup />)
    expect(screen.getByText('veleroBackup.fetchError')).toBeInTheDocument()
  })

  it('marks the demo badge when serving demo data', () => {
    setup({ isDemoFallback: true })
    const { container } = render(<VeleroBackup />)
    expect(container.querySelector('[data-demo="true"]')).not.toBeNull()
  })
})

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { MultiClusterInsight } from '../../../../types/insights'

const { mockShowToast, mockStartMission, mockOpenSidebar } = vi.hoisted(() => ({
  mockShowToast: vi.fn(),
  mockStartMission: vi.fn(),
  mockOpenSidebar: vi.fn(),
}))

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))

vi.mock('../../../ui/Toast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}))

vi.mock('../../../../hooks/useMissions', () => ({
  useMissions: () => ({
    startMission: mockStartMission,
    openSidebar: mockOpenSidebar,
  }),
}))

vi.mock('../../../../lib/analytics', () => ({
  emitModalOpened: vi.fn(),
  emitModalTabViewed: vi.fn(),
  emitModalClosed: vi.fn(),
  emitInsightAcknowledged: vi.fn(),
  emitInsightDismissed: vi.fn(),
  emitActionClicked: vi.fn(),
  emitAISuggestionViewed: vi.fn(),
}))

import { InsightDetailModal } from '../InsightDetailModal'

function makeInsight(overrides: Partial<MultiClusterInsight> = {}): MultiClusterInsight {
  return {
    id: 'insight-1',
    category: 'cluster-delta',
    source: 'heuristic',
    severity: 'warning',
    title: 'Config drift detected',
    description: 'Deployment replicas differ across clusters',
    affectedClusters: ['cluster-a', 'cluster-b'],
    detectedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('InsightDetailModal / runInsightAction mission dispatch', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    mockShowToast.mockClear()
    mockStartMission.mockReset()
    mockOpenSidebar.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('starts mission, closes modal, and opens sidebar via runInsightAction on success', async () => {
    const onClose = vi.fn()
    mockStartMission.mockReturnValue('mission-123')

    render(<InsightDetailModal isOpen onClose={onClose} insight={makeInsight()} />)

    fireEvent.click(screen.getByRole('button', { name: /Create Mission/i }))

    await waitFor(() => {
      expect(mockStartMission).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Fix: Config drift detected',
          cluster: 'cluster-a',
          type: 'troubleshoot',
        }),
      )
      expect(onClose).toHaveBeenCalledTimes(1)
      expect(mockOpenSidebar).toHaveBeenCalledTimes(1)
    })

    expect(mockShowToast).not.toHaveBeenCalled()
  })

  it('shows failedToRunAction error toast and keeps modal open when startMission throws', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onClose = vi.fn()
    mockStartMission.mockImplementation(() => {
      throw new Error('Mission service unavailable')
    })

    render(<InsightDetailModal isOpen onClose={onClose} insight={makeInsight()} />)

    fireEvent.click(screen.getByRole('button', { name: /Create Mission/i }))

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('insights.failedToRunAction', 'error')
    })

    expect(errSpy).toHaveBeenCalledWith(
      '[useInsightActions] Failed to execute insight action:',
      expect.any(Error),
    )
    expect(onClose).not.toHaveBeenCalled()
    expect(mockOpenSidebar).not.toHaveBeenCalled()
  })

  it('catches async rejection from startMission without closing modal or opening sidebar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const onClose = vi.fn()
    mockStartMission.mockRejectedValue(new Error('Agent disconnected'))

    render(<InsightDetailModal isOpen onClose={onClose} insight={makeInsight()} />)

    fireEvent.click(screen.getByRole('button', { name: /Create Mission/i }))

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('insights.failedToRunAction', 'error')
    })

    expect(onClose).not.toHaveBeenCalled()
    expect(mockOpenSidebar).not.toHaveBeenCalled()
  })
})

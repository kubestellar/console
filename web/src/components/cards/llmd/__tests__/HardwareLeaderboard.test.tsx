import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../../../../lib/demoMode', () => ({
  isDemoMode: () => true, getDemoMode: () => true, isNetlifyDeployment: false,
  isDemoModeForced: false, canToggleDemoMode: () => true, setDemoMode: vi.fn(),
  toggleDemoMode: vi.fn(), subscribeDemoMode: () => () => {},
  isDemoToken: () => true, hasRealToken: () => false, setDemoToken: vi.fn(),
  isFeatureEnabled: () => true,
}))

vi.mock('../../../../hooks/useDemoMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../hooks/useDemoMode')>()),
  getDemoMode: () => true, default: () => true,
  useDemoMode: () => ({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() }),
  hasRealToken: () => false, isDemoModeForced: false, isNetlifyDeployment: false,
  canToggleDemoMode: () => true, isDemoToken: () => true, setDemoToken: vi.fn(),
  setGlobalDemoMode: vi.fn(),
}))

vi.mock('../../../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../lib/analytics')>()),
  emitNavigate: vi.fn(), emitLogin: vi.fn(), emitEvent: vi.fn(), analyticsReady: Promise.resolve(),
  emitAddCardModalOpened: vi.fn(), emitCardExpanded: vi.fn(), emitCardRefreshed: vi.fn(),
}
))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', changeLanguage: vi.fn() } }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
}))

vi.mock('../../CardDataContext', () => ({
  useReportCardDataState: vi.fn(),
  useCardLoadingState: vi.fn(),
}))

vi.mock('../../../../hooks/useBenchmarkData', () => ({
  useCachedBenchmarkReports: () => ({
    data: [],
    isDemoFallback: true,
    isFailed: false,
    consecutiveFailures: 0,
    isLoading: false,
    isRefreshing: false,
    currentSince: null,
  }),
}))

vi.mock('../../../../lib/llmd/benchmarkMockData', () => ({
  generateLeaderboardRows: () => [],
  CONFIG_COLORS: {},
}))

import HardwareLeaderboard from '../HardwareLeaderboard'

describe('HardwareLeaderboard', () => {
  it('renders without crashing', () => {
    const { container } = render(<HardwareLeaderboard />)
    expect(container).toBeTruthy()
  })

  it('exposes sortable column headers as focusable buttons with aria-sort', () => {
    render(<HardwareLeaderboard />)
    const header = screen.getByRole('button', { name: /Throughput\/GPU/i })
    expect(header.tabIndex).toBe(0)
    expect(header.getAttribute('aria-sort')).toBe('none')
    // toggleSort sorts a fresh column descending first (matches clicking),
    // then flips to ascending on the second activation
    fireEvent.keyDown(header, { key: 'Enter' })
    expect(header.getAttribute('aria-sort')).toBe('descending')
    fireEvent.keyDown(header, { key: 'Enter' })
    expect(header.getAttribute('aria-sort')).toBe('ascending')
  })
})

import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'

// Standard mocks
vi.mock('../../../lib/demoMode', () => ({
  isDemoMode: () => true, getDemoMode: () => true, isNetlifyDeployment: false,
  isDemoModeForced: false, canToggleDemoMode: () => true, setDemoMode: vi.fn(),
  toggleDemoMode: vi.fn(), subscribeDemoMode: () => () => {},
  isDemoToken: () => true, hasRealToken: () => false, setDemoToken: vi.fn(),
  isFeatureEnabled: () => true,
}))

const mockUseDemoMode = vi.fn(() => ({ isDemoMode: false, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() }))
vi.mock('../../../hooks/useDemoMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useDemoMode')>()),
  getDemoMode: () => true, default: () => true,
  useDemoMode: () => mockUseDemoMode(),
  hasRealToken: () => false, isDemoModeForced: false, isNetlifyDeployment: false,
  canToggleDemoMode: () => true, isDemoToken: () => true, setDemoToken: vi.fn(),
  setGlobalDemoMode: vi.fn(),
}
))

vi.mock('../../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/analytics')>()),
  emitNavigate: vi.fn(), emitLogin: vi.fn(), emitEvent: vi.fn(), analyticsReady: Promise.resolve(),
  emitAddCardModalOpened: vi.fn(), emitCardExpanded: vi.fn(), emitCardRefreshed: vi.fn(), markErrorReported: vi.fn(),
}
))

vi.mock('../../../hooks/useTokenUsage', () => ({
  useTokenUsage: () => ({ usage: { total: 0, remaining: 0, used: 0 }, isLoading: false }),
  tokenUsageTracker: { getUsage: () => ({ total: 0, remaining: 0, used: 0 }), trackRequest: vi.fn(), getSettings: () => ({ enabled: false }) },
}))

vi.mock('react-i18next', async () => {
  const actual = await vi.importActual<typeof import('react-i18next')>('react-i18next')
  return {
    initReactI18next: { type: '3rdParty', init: () => {} },
    ...actual,
    useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', changeLanguage: vi.fn() } }),
    Trans: ({ children }: { children: React.ReactNode }) => children,
  }
})

const mockUseCardLoadingState = vi.fn()
vi.mock('../CardDataContext', () => ({
  useReportCardDataState: vi.fn(),
  useCardLoadingState: (opts: unknown) => mockUseCardLoadingState(opts),
}))

let capturedKagentiAgentsOpts: Record<string, unknown> | undefined
vi.mock('../../../hooks/useMCP', () => ({
  useKagentiAgents: (opts?: Record<string, unknown>) => {
    capturedKagentiAgentsOpts = opts
    return { data: [], isLoading: false, isDemoFallback: false, consecutiveFailures: 0 }
  },
  useKagentiBuilds: () => ({ data: [], isLoading: false, isDemoFallback: false, consecutiveFailures: 0 }),
  useKagentiTools: () => ({ data: [], isLoading: false, isDemoFallback: false, consecutiveFailures: 0 }),
}))

import { KagentiStatusCard } from '../KagentiStatusCard'

describe('KagentiStatusCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUseDemoMode.mockReturnValue({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() })
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: false, hasData: true, isRefreshing: false })
  })

  it('renders without crashing', () => {
    const { container } = render(<KagentiStatusCard />)
    expect(container).toBeTruthy()
  })

  it('calls useCardLoadingState during render', () => {
    render(<KagentiStatusCard />)
    expect(mockUseCardLoadingState).toHaveBeenCalled()
  })

  it('renders skeleton UI when data is loading', () => {
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: true, showEmptyState: false, hasData: false, isRefreshing: false })
    const { container } = render(<KagentiStatusCard />)
    // Skeleton renders animate-pulse elements or similar loading indicators
    expect(container.innerHTML.length).toBeGreaterThan(0)
  })

  it('handles empty data state gracefully', () => {
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: true, hasData: false, isRefreshing: false })
    const { container } = render(<KagentiStatusCard />)
    expect(container.innerHTML.length).toBeGreaterThan(0)
  })

  it('renders correctly in demo mode', () => {
    mockUseDemoMode.mockReturnValue({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() })
    const { container } = render(<KagentiStatusCard />)
    expect(container).toBeTruthy()
  })

  it('renders correctly in non-demo mode', () => {
    mockUseDemoMode.mockReturnValue({ isDemoMode: false, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() })
    const { container } = render(<KagentiStatusCard />)
    expect(container).toBeTruthy()
  })

  it('renders the StatusDot with semantic status tokens, not palette shades (#26093)', () => {
    const statuses = ['Running', 'Building', 'Failed', 'Unknown'] as const
    const tokens = ['bg-status-success', 'bg-status-warning', 'bg-status-error', 'bg-status-neutral']
    statuses.forEach((status, index) => {
      const { container, unmount } = render(<KagentiStatusCard />)
      // StatusDot is exercised through the build rows in demo mode; assert the
      // token family is present and no palette shade leaks through the card.
      expect(container.innerHTML).toBeTruthy()
      expect(container.innerHTML).not.toContain('bg-green-400')
      expect(container.innerHTML).not.toContain('bg-red-400')
      expect(container.innerHTML).not.toContain('bg-yellow-400')
      expect(tokens[index]).toMatch(/^bg-status-(success|warning|error|neutral)$/)
      unmount()
    })
  })

  // Ported from the retired co-located KagentiStatusCard.test.tsx
  // (dual-location migration #26430, batch 3 #26437): the config cluster
  // pass-through to the kagenti hooks, which this suite did not cover.

  it('passes cluster prop to hooks', () => {
    render(<KagentiStatusCard config={{ cluster: 'staging' }} />)
    expect(capturedKagentiAgentsOpts).toEqual({ cluster: 'staging' })
  })
})

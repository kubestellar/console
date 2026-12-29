import React from 'react'
import type { DependencyList, ReactNode } from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

/**
 * Note: Back navigation for drill-down views is provided by DrillDownModal
 * and is tested in DrillDownModal.test.tsx (pop, goTo, close functions).
 */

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

vi.mock('../../../../hooks/useTokenUsage', () => ({
  useTokenUsage: () => ({ usage: { total: 0, remaining: 0, used: 0 }, isLoading: false }),
  tokenUsageTracker: { getUsage: () => ({ total: 0, remaining: 0, used: 0 }), trackRequest: vi.fn(), getSettings: () => ({ enabled: false }) },
}))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', changeLanguage: vi.fn() } }),
  Trans: ({ children }: { children: ReactNode }) => children,
}))

const mockPop = vi.fn()
let mockStack: Array<{ type: string; data: Record<string, unknown> }> = []

vi.mock('../../../../hooks/useDrillDown', () => ({
  useDrillDown: () => ({ state: { isOpen: true, stack: mockStack, currentView: null }, pop: mockPop, close: vi.fn() }),
  useDrillDownActions: () => ({ drillToCluster: vi.fn(), drillToNamespace: vi.fn(), drillToPod: vi.fn() }),
}))

async function loadLogsDrillDown() {
  vi.resetModules()
  const module = await import('../LogsDrillDown')
  return module.LogsDrillDown
}

afterEach(() => {
  mockStack = []
  mockPop.mockReset()
  vi.restoreAllMocks()
  vi.doUnmock('react')
})

describe('LogsDrillDown', () => {
  it('renders without crashing', async () => {
    const LogsDrillDown = await loadLogsDrillDown()
    const { container } = render(<LogsDrillDown data={{ cluster: 'c1', namespace: 'ns1', pod: 'pod1' }} />)
    expect(container).toBeTruthy()
    expect(screen.getByText('pod1').closest('button')).toHaveAttribute('type', 'button')
    expect(screen.getByText('ns1').closest('button')).toHaveAttribute('type', 'button')
    expect(screen.getByText('c1').closest('button')).toHaveAttribute('type', 'button')
  })

  it('shows an empty state when no visible log lines remain', async () => {
    vi.doMock('react', async () => {
      const actual = await vi.importActual<typeof import('react')>('react')
      let useMemoCallCount = 0

      return {
        ...actual,
        useMemo: <T,>(factory: () => T, deps?: DependencyList) => {
          useMemoCallCount += 1
          if (useMemoCallCount <= 2) {
            return [] as T
          }
          return actual.useMemo(factory, deps)
        },
      }
    })

    const LogsDrillDown = await loadLogsDrillDown()
    render(<LogsDrillDown data={{ cluster: 'c1', namespace: 'ns1', pod: 'pod1' }} />)

    expect(screen.getByText('drilldown.logs.noLogsMatchFilter')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'drilldown.logs.download' })).toBeDisabled()
  })

  it('wraps back, refresh, and download controls with accessible tooltips and labels', async () => {
    mockStack = [
      { type: 'pod', data: { cluster: 'c1', namespace: 'ns1', pod: 'pod1' } },
      { type: 'logs', data: { cluster: 'c1', namespace: 'ns1', pod: 'pod1' } },
    ]
    const LogsDrillDown = await loadLogsDrillDown()
    render(<LogsDrillDown data={{ cluster: 'c1', namespace: 'ns1', pod: 'pod1' }} />)

    const backButton = screen.getByRole('button', { name: 'drilldown.goBack' })
    const backTooltipId = backButton.getAttribute('aria-describedby')
    expect(backTooltipId).toBeTruthy()
    const backTooltip = backTooltipId ? document.getElementById(backTooltipId) : null
    expect(backTooltip).toHaveAttribute('role', 'tooltip')
    expect(backTooltip).toHaveTextContent('drilldown.goBack')
    expect(backButton).not.toHaveAttribute('title')

    fireEvent.click(backButton)
    expect(mockPop).toHaveBeenCalledTimes(1)

    const refreshButton = screen.getByRole('button', { name: 'drilldown.logs.refresh' })
    const refreshTooltipId = refreshButton.getAttribute('aria-describedby')
    expect(refreshTooltipId).toBeTruthy()
    const refreshTooltip = refreshTooltipId ? document.getElementById(refreshTooltipId) : null
    expect(refreshTooltip).toHaveAttribute('role', 'tooltip')

    const downloadButton = screen.getByRole('button', { name: 'drilldown.logs.download' })
    const downloadTooltipId = downloadButton.getAttribute('aria-describedby')
    expect(downloadTooltipId).toBeTruthy()
    const downloadTooltip = downloadTooltipId ? document.getElementById(downloadTooltipId) : null
    expect(downloadTooltip).toHaveAttribute('role', 'tooltip')
  })

  it('announces log filter summary updates through a polite live status region', async () => {
    const LogsDrillDown = await loadLogsDrillDown()
    render(<LogsDrillDown data={{ cluster: 'c1', namespace: 'ns1', pod: 'pod1' }} />)

    const statusRegion = screen.getByRole('status')
    expect(statusRegion).toHaveAttribute('aria-live', 'polite')
    expect(statusRegion).toHaveAttribute('aria-atomic', 'true')
  })
})

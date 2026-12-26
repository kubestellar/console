import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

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
  Trans: ({ children }: { children: React.ReactNode }) => children,
}))

vi.mock('../../../../hooks/useDrillDown', () => ({
  useDrillDownActions: () => ({ drillToEvents: [], drillToCluster: vi.fn() }),
  useDrillDown: () => ({ state: { isOpen: true, stack: [], currentView: null }, pop: vi.fn(), close: vi.fn() }),
}))

vi.mock('../../../../hooks/useMissions', () => ({
  useMissions: () => ({ startMission: null }),
}))

vi.mock('../../../../lib/clipboard', () => ({
  copyToClipboard: vi.fn(),
}))

const mockNodeLoading = false
let mockNodeFailed = false
let mockNodes: Array<{ name: string; cluster: string; status: string; unschedulable: boolean; roles: string[]; kubeletVersion: string }> = []

vi.mock('../../../../hooks/useCachedData', () => ({
  useCachedNodes: () => ({ nodes: mockNodes, isLoading: mockNodeLoading, isFailed: mockNodeFailed, isDemoFallback: false, isRefreshing: false, consecutiveFailures: 0, lastRefresh: Date.now(), refetch: vi.fn() }),
}))

import { NodeDrillDown } from '../NodeDrillDown'

describe('NodeDrillDown', () => {
  it('renders without crashing', () => {
    const { container } = render(<NodeDrillDown data={{ cluster: 'c1', node: 'node1' }} />)
    expect(container).toBeTruthy()
  })

  it('shows node data error state when cached node lookup fails', () => {
    mockNodeFailed = true
    const { getByText } = render(<NodeDrillDown data={{ cluster: 'c1', node: 'node1' }} />)

    expect(getByText('drilldown.nodeDetail.unableToLoad')).toBeInTheDocument()
    mockNodeFailed = false
  })
})

// Ported from the retired co-located NodeDrillDown.test.tsx (dual-location
// migration #26430, batch 3 #26437): rendering the cached node's real
// details, which the stub-style mocks here did not exercise.
describe('NodeDrillDown node details', () => {
  it('renders node details using cached node data', () => {
    mockNodes = [
      {
        name: 'worker-1',
        cluster: 'cluster-a',
        status: 'Ready',
        unschedulable: false,
        roles: ['worker'],
        kubeletVersion: 'v1.31.0',
      },
    ]
    render(<NodeDrillDown data={{ cluster: 'cluster-a', node: 'worker-1' }} />)

    expect(screen.getByText('Node: worker-1')).toBeInTheDocument()
    expect(screen.getByText('Ready')).toBeInTheDocument()
    mockNodes = []
  })
})

import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('../../../lib/demoMode', () => ({
  isDemoMode: () => true, getDemoMode: () => true, isNetlifyDeployment: false,
  isDemoModeForced: false, canToggleDemoMode: () => true, setDemoMode: vi.fn(),
  toggleDemoMode: vi.fn(), subscribeDemoMode: () => () => {},
  isDemoToken: () => true, hasRealToken: () => false, setDemoToken: vi.fn(),
  isFeatureEnabled: () => true,
}))

vi.mock('../../../hooks/useDemoMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useDemoMode')>()),
  getDemoMode: () => true, default: () => true,
  useDemoMode: () => ({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() }),
  hasRealToken: () => false, isDemoModeForced: false, isNetlifyDeployment: false,
  canToggleDemoMode: () => true, isDemoToken: () => true, setDemoToken: vi.fn(),
  setGlobalDemoMode: vi.fn(),
}))

vi.mock('../../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/analytics')>()),
  emitNavigate: vi.fn(), emitLogin: vi.fn(), emitEvent: vi.fn(), analyticsReady: Promise.resolve(),
  emitAddCardModalOpened: vi.fn(), emitCardExpanded: vi.fn(), emitCardRefreshed: vi.fn(),
}
))

vi.mock('../../../hooks/useTokenUsage', () => ({
  useTokenUsage: () => ({ usage: { total: 0, remaining: 0, used: 0 }, isLoading: false }),
  tokenUsageTracker: { getUsage: () => ({ total: 0, remaining: 0, used: 0 }), trackRequest: vi.fn(), getSettings: () => ({ enabled: false }) },
}))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', changeLanguage: vi.fn() } }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
}))

import { EmptyClusterState } from '../EmptyClusterState'

describe('EmptyClusterState', () => {
  it('renders without crashing', () => {
    const { container } = render(<EmptyClusterState onAddCluster={vi.fn()} />)
    expect(container).toBeTruthy()
  })
})

// Ported from the retired co-located EmptyClusterState.test.tsx
// (dual-location migration #26430, batch 3 #26437): the empty-state text,
// add-cluster click, degraded state and in-cluster mode, which the previous
// stub here did not cover.
describe('EmptyClusterState states', () => {
  const mockOnAddCluster = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders default empty state with add cluster button', () => {
    render(<EmptyClusterState onAddCluster={mockOnAddCluster} />)
    expect(screen.getByText('cluster.noClusterTitle')).toBeInTheDocument()
    expect(screen.getByText('cluster.noClusterDesc')).toBeInTheDocument()
    expect(screen.getByText('cluster.addCluster')).toBeInTheDocument()
  })

  it('calls onAddCluster when button is clicked', async () => {
    const user = userEvent.setup()
    render(<EmptyClusterState onAddCluster={mockOnAddCluster} />)
    const addButton = screen.getByText('cluster.addCluster')
    await user.click(addButton)
    expect(mockOnAddCluster).toHaveBeenCalledTimes(1)
  })

  it('renders degraded state when agent is connected but no data', () => {
    render(<EmptyClusterState onAddCluster={mockOnAddCluster} agentConnected={true} />)
    expect(screen.getByTestId('cluster-degraded-state')).toBeInTheDocument()
  })

  it('renders in-cluster mode empty state', () => {
    render(<EmptyClusterState onAddCluster={mockOnAddCluster} inClusterMode={true} />)
    expect(screen.getByTestId('cluster-mode-empty-state')).toBeInTheDocument()
  })
})

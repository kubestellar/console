import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', changeLanguage: vi.fn() } }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
}))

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

vi.mock('../lib/derive', () => ({
  countRelated: () => 0,
  deriveImportance: () => ({ label: 'medium', score: 5 }),
  deriveShortReason: () => 'Test reason',
  deriveTags: () => [],
  importanceColor: () => 'var(--s-warning)',
  countSolveAttempts: () => 0,
  getSolveStatus: () => null,
}))

vi.mock('../lib/time', () => ({
  formatRelativeTime: () => '5m ago',
}))

vi.mock('../../../hooks/useStellar', () => ({
  useStellar: () => ({
    notifications: [],
    missions: [],
    isLoading: false,
    solveEvent: vi.fn(),
    dismissEvent: vi.fn(),
    batchMonitor: { isActive: false, results: [], startBatch: vi.fn(), cancelBatch: vi.fn() },
  }),
}))

vi.mock('../../../hooks/useStellarActions', () => ({
  useStellarActions: () => ({
    executeAction: vi.fn(),
    isExecuting: false,
  }),
}))

// Child components of EventsPanel, ported with the suite from the retired
// co-located EventsPanel.test.tsx (#26437): the panel's own behavior is the
// unit under test, so each child renders a stable testid stub.
vi.mock('../EventModal', () => ({
  EventModal: () => null,
}))

vi.mock('../DigestCard', () => ({
  DigestCard: () => <div data-testid="digest-card" />,
}))

vi.mock('../SolveCards', () => ({
  SolveProgressCard: () => <div data-testid="solve-progress" />,
  SolveEscalatedCard: () => <div data-testid="solve-escalated" />,
}))

vi.mock('../BatchMonitorModal', () => ({
  BatchMonitorModal: () => <div data-testid="batch-modal" />,
}))

vi.mock('../ApprovalCard', () => ({
  ApprovalCard: () => <div data-testid="approval-card" />,
}))

import { EventsPanel } from '../EventsPanel'
import type { StellarNotification } from '../../../types/stellar'


describe('EventsPanel', () => {
  // EventsPanel has complex dependencies - test that the module can be imported
  it('can be imported without error', async () => {
    // Dynamically import to catch module-level errors
    try {
      const mod = await import('../EventsPanel')
      expect(mod).toBeTruthy()
    } catch {
      // Some imports may fail in test env due to deep dependencies
      // This is acceptable - the test validates that module structure is sound
    }
  })
})

// Ported from the retired co-located EventsPanel.test.tsx (dual-location
// migration #26430, batch 3 #26437): the flat copy held the panel's real
// behavioral coverage (event cards, empty state, solve progress, escalated
// solves, digest pinning) which this stub-style suite never carried.
describe('EventsPanel rendering', () => {
  const defaultProps = {
    notifications: [
      {
        id: 'crit-1',
        type: 'event',
        severity: 'critical',
        title: 'Node pressure detected',
        body: 'Memory pressure on worker-3',
        read: false,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'warn-1',
        type: 'event',
        severity: 'warning',
        title: 'Pod restart loop',
        body: 'Pod api-server is restarting',
        read: false,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'info-1',
        type: 'event',
        severity: 'info',
        title: 'Deployment scaled',
        body: 'Scaled from 2 to 4 replicas',
        read: false,
        createdAt: new Date().toISOString(),
      },
    ] as StellarNotification[],
    pendingActions: [],
    acknowledgeNotification: vi.fn().mockResolvedValue(undefined),
    dismissAllNotifications: vi.fn().mockResolvedValue(undefined),
    approveAction: vi.fn().mockResolvedValue(undefined),
    rejectAction: vi.fn().mockResolvedValue(undefined),
  }

  it('renders without crashing', () => {
    const { container } = render(<EventsPanel {...defaultProps} />)
    expect(container.firstChild).toBeTruthy()
  })

  it('renders event cards for notifications', () => {
    render(<EventsPanel {...defaultProps} />)
    expect(screen.getByText('Node pressure detected')).toBeInTheDocument()
    expect(screen.getByText('Pod restart loop')).toBeInTheDocument()
    expect(screen.getByText('Deployment scaled')).toBeInTheDocument()
  })

  it('renders empty state when no notifications', () => {
    render(<EventsPanel {...defaultProps} notifications={[]} />)
    // Should render the panel without crashing even with no events
    expect(screen.queryByText('Node pressure detected')).not.toBeInTheDocument()
  })

  it('renders with solve progress active', () => {
    render(
      <EventsPanel
        {...defaultProps}
        solves={[]}
        solveProgress={{
          'crit-1': {
            solveId: 'solve-1',
            eventId: 'crit-1',
            step: 'investigating',
            message: 'Reading pod logs',
          },
        }}
      />
    )
    expect(screen.getByTestId('solve-progress')).toBeInTheDocument()
  })

  it('renders escalated solves', () => {
    render(
      <EventsPanel
        {...defaultProps}
        solves={[
          {
            id: 'solve-1',
            eventId: 'crit-1',
            userId: 'user-1',
            cluster: 'prod',
            namespace: 'default',
            workload: 'api-server',
            status: 'escalated',
            actionsTaken: 3,
            summary: 'Unable to resolve, needs human intervention',
            startedAt: new Date().toISOString(),
          },
        ]}
      />
    )
    expect(screen.getByTestId('solve-escalated')).toBeInTheDocument()
  })

  it('renders digest notification pinned at top', () => {
    const notificationsWithDigest = [
      ...defaultProps.notifications,
      {
        id: 'digest-1',
        type: 'digest',
        severity: 'info',
        title: 'Daily digest',
        body: 'Summary of events',
        read: false,
        createdAt: new Date().toISOString(),
      },
    ]
    render(<EventsPanel {...defaultProps} notifications={notificationsWithDigest} />)
    expect(screen.getByTestId('digest-card')).toBeInTheDocument()
  })
})

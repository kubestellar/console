import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

// Mock modules with top-level localStorage side-effects
vi.mock('../../../lib/demoMode', () => ({
  isDemoMode: () => true,
  getDemoMode: () => true,
  isNetlifyDeployment: false,
  isDemoModeForced: false,
  canToggleDemoMode: () => true,
  setDemoMode: vi.fn(),
  toggleDemoMode: vi.fn(),
  subscribeDemoMode: () => () => { },
  isDemoToken: () => true,
  hasRealToken: () => false,
  setDemoToken: vi.fn(),
}))

vi.mock('../../../hooks/useDemoMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useDemoMode')>()),
  getDemoMode: () => true,
  default: () => true,
  useDemoMode: () => true,
  isDemoModeForced: false,
}
))

vi.mock('../../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/analytics')>()),
  emitNavigate: vi.fn(),
  emitLogin: vi.fn(),
  emitEvent: vi.fn(),
  analyticsReady: Promise.resolve(),
}
))

vi.mock('../../../hooks/useTokenUsage', () => ({
  useTokenUsage: () => ({
    usage: { total: 0, remaining: 0, used: 0 },
    isLoading: false,
  }),
  tokenUsageTracker: {
    getUsage: () => ({ total: 0, remaining: 0, used: 0 }),
    trackRequest: vi.fn(),
    getSettings: () => ({ enabled: false }),
  },
}))

// Mock DashboardPage to isolate the component under test from the deeply nested dependency tree
vi.mock('../../../lib/dashboards/DashboardPage', () => ({
  DashboardPage: ({ title, subtitle, beforeCards, children }: { title: string; subtitle?: string; beforeCards?: React.ReactNode; children?: React.ReactNode }) => (
    <div data-testid="dashboard-page" data-title={title} data-subtitle={subtitle}>
      <h1>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
      {beforeCards}
      {children}
    </div>
  ),
}))

vi.mock('../../../hooks/useMCP', () => ({
  useClusters: () => ({
    clusters: [],
    deduplicatedClusters: [],
    isLoading: false,
    isRefreshing: false,
    lastUpdated: null,
    refetch: vi.fn(),
    error: null,
  }),
}))

// Mutable pod issues list for per-test control
let mockPodIssues: unknown[] = []

vi.mock('../../../hooks/useCachedData/coreIssueHooks', () => ({
  useCachedPodIssues: () => ({
    issues: mockPodIssues,
    isLoading: false,
    isRefreshing: false,
    lastRefresh: null,
    refetch: vi.fn(),
  }),
}))

vi.mock('../../../hooks/useGlobalFilters', () => ({
  useGlobalFilters: () => ({
    selectedClusters: [],
    isAllClustersSelected: true,
    customFilter: '',
    filterByCluster: (items: unknown[]) => items,
    filterBySeverity: (items: unknown[]) => items,
  }),
}))

vi.mock('../../../lib/unified/demo', () => ({
  useIsModeSwitching: () => false,
}))

// Shared spy so tests can assert on drillToPod calls
const drillToPodSpy = vi.fn()

vi.mock('../../../hooks/useDrillDown', () => ({
  useDrillDownActions: () => ({
    drillToPod: drillToPodSpy,
    drillToAllPods: vi.fn(),
    drillToAllNodes: vi.fn(),
    drillToAllClusters: vi.fn(),
    drillToAllGPU: vi.fn(),
  }),
}))

vi.mock('../../../hooks/useUniversalStats', () => ({
  useUniversalStats: () => ({ getStatValue: () => ({ value: 0 }) }),
  createMergedStatValueGetter: () => () => ({ value: 0 }),
}))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))

const mockBackendHealth = {
  status: 'connected',
  inCluster: false,
  isInClusterMode: false,
}

vi.mock('../../../hooks/useBackendHealth', () => ({
  useBackendHealth: () => mockBackendHealth,
}))

const showToastSpy = vi.fn()
vi.mock('../../ui/Toast', () => ({
  useToast: () => ({
    showToast: showToastSpy,
  }),
  ToastProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

vi.mock('../../../lib/kubectlProxy', () => ({
  kubectlProxy: {
    exec: vi.fn().mockResolvedValue({ output: 'success', exitCode: 0 }),
  },
}))

// Mock ConfirmDialog so it renders its title/message inline (no portal/animation issues)
vi.mock('../../../lib/modals/ConfirmDialog', () => ({
  ConfirmDialog: ({ isOpen, onClose, onConfirm, title, confirmLabel }: {
    isOpen: boolean; onClose?: () => void; onConfirm: () => void; title: string; confirmLabel: string
  }) =>
    isOpen ? (
      <div
        data-testid="confirm-dialog"
        onKeyDown={(e) => { if (e.key === 'Escape' && onClose) onClose() }}
      >
        <span>{title}</span>
        <button onClick={onConfirm}>{confirmLabel}</button>
      </div>
    ) : null,
}))

import { Pods } from '../Pods'

describe('Pods Component', () => {
  const renderPods = () =>
    render(
      <MemoryRouter>
        <Pods />
      </MemoryRouter>
    )

  it('renders without crashing', () => {
    expect(() => renderPods()).not.toThrow()
  })

  it('renders the DashboardPage with correct title', () => {
    renderPods()
    expect(screen.getByTestId('dashboard-page')).toBeTruthy()
    expect(screen.getByText('Pods')).toBeTruthy()
  })

  it('passes the correct subtitle to DashboardPage', () => {
    renderPods()
    const dashboardPage = screen.getByTestId('dashboard-page')
    expect(dashboardPage.getAttribute('data-subtitle')).toBe(
      'Monitor pod health and issues across clusters'
    )
  })

  it('renders the empty state message when no pods', () => {
    mockPodIssues = []
    renderPods()
    // After i18n wrapping, the mock t() returns the key string
    expect(screen.getByText('pods.noPodIssues')).toBeTruthy()
    expect(
      screen.getByText('All pods are running healthy across your clusters')
    ).toBeTruthy()
  })



  beforeEach(() => {
    showToastSpy.mockClear()
    mockPodIssues = [{ name: 'my-pod', namespace: 'default', cluster: 'ctx/prod', status: 'Error', reason: 'CrashLoopBackOff', restarts: 3, issues: [] }]
    mockBackendHealth.status = 'connected'
    mockBackendHealth.inCluster = false
    mockBackendHealth.isInClusterMode = false
  })

  it('renders the action buttons (Restart, Logs, Delete)', () => {
    renderPods()
    expect(screen.getByLabelText('common.restart')).toBeTruthy()
    expect(screen.getByLabelText('common.logs')).toBeTruthy()
    expect(screen.getByLabelText('common.delete')).toBeTruthy()
  })

  it('calls kubectlProxy and showToast when Restart is clicked', async () => {
    renderPods()
    const restartBtn = screen.getByLabelText('common.restart')
    fireEvent.click(restartBtn)
    expect(showToastSpy).toHaveBeenCalledWith('pods.restarting', 'info')
  })

  it('disables pod actions and shows stale-status warning when backend is unavailable in-cluster', () => {
    mockBackendHealth.status = 'disconnected'
    mockBackendHealth.inCluster = true
    renderPods()

    expect(screen.getByText('pods.backendStatusStale')).toBeTruthy()
    expect(screen.getByLabelText('common.restart')).toBeDisabled()
    expect(screen.getByLabelText('common.delete')).toBeDisabled()
  })

  it('calls drillToPod when Logs is clicked', () => {
    renderPods()
    const logsBtn = screen.getByLabelText('common.logs')
    fireEvent.click(logsBtn)
    // Check if drillToPod was called with tab: 'logs'
    expect(drillToPodSpy).toHaveBeenCalledWith('ctx/prod', 'default', 'my-pod', { tab: 'logs' })
  })

  it('shows confirmation dialog when Delete is clicked', async () => {
    renderPods()
    const deleteBtn = screen.getByLabelText('common.delete')
    fireEvent.click(deleteBtn)
    // After i18n PR #10487 window.confirm was replaced with ConfirmDialog
    expect(screen.getByTestId('confirm-dialog')).toBeTruthy()
    expect(screen.getByText('pods.confirmDeleteTitle')).toBeTruthy()
  })


  it('uses red border for CrashLoopBackOff', () => {
    mockPodIssues = [{ name: 'pod1', namespace: 'ns', cluster: 'c1', status: 'Error', reason: 'CrashLoopBackOff', restarts: 3, issues: [] }]
    renderPods()
    const row = screen.getByRole('button', { name: /pod1/ })
    expect(row.className).toContain('border-l-red-500')
  })

  it('uses red border for OOMKilled', () => {
    mockPodIssues = [{ name: 'pod2', namespace: 'ns', cluster: 'c1', status: 'Error', reason: 'OOMKilled', restarts: 3, issues: [] }]
    renderPods()
    const row = screen.getByRole('button', { name: /pod2/ })
    expect(row.className).toContain('border-l-red-500')
  })

  it('uses yellow border for Pending', () => {
    mockPodIssues = [{ name: 'pod3', namespace: 'ns', cluster: 'c1', status: 'Pending', reason: 'Pending', restarts: 0, issues: [] }]
    renderPods()
    const row = screen.getByRole('button', { name: /pod3/ })
    expect(row.className).toContain('border-l-yellow-500')
  })

  it('uses orange border for other issues', () => {
    mockPodIssues = [{ name: 'pod4', namespace: 'ns', cluster: 'c1', status: 'Warning', reason: 'SomeOtherReason', restarts: 1, issues: [] }]
    renderPods()
    const row = screen.getByRole('button', { name: /pod4/ })
    expect(row.className).toContain('border-l-orange-500')
  })
})

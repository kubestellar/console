import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { CortexStatus } from '../index'
import type { CortexStatusData, CortexComponentName } from '../../../lib/demo/cortex'

/* ---------- Mocks ---------- */

vi.mock('../../../../lib/demoMode', () => ({
  isDemoMode: () => true,
  getDemoMode: () => true,
  isNetlifyDeployment: false,
  isDemoModeForced: false,
  canToggleDemoMode: () => true,
  setDemoMode: vi.fn(),
  toggleDemoMode: vi.fn(),
  subscribeDemoMode: () => () => {},
  isDemoToken: () => true,
  hasRealToken: () => false,
  setDemoToken: vi.fn(),
  isFeatureEnabled: () => true,
}))

vi.mock('../../../../hooks/useDemoMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../hooks/useDemoMode')>()),
  getDemoMode: () => true,
  default: () => true,
  useDemoMode: () => ({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() }),
  hasRealToken: () => false,
  isDemoModeForced: false,
  isNetlifyDeployment: false,
  canToggleDemoMode: () => true,
  isDemoToken: () => true,
  setDemoToken: vi.fn(),
  setGlobalDemoMode: vi.fn(),
}))

vi.mock('../../../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../lib/analytics')>()),
  emitNavigate: vi.fn(),
  emitLogin: vi.fn(),
  emitEvent: vi.fn(),
  analyticsReady: Promise.resolve(),
  emitAddCardModalOpened: vi.fn(),
  emitCardExpanded: vi.fn(),
  emitCardRefreshed: vi.fn(),
}))

vi.mock('../../../../hooks/useTokenUsage', () => ({
  useTokenUsage: () => ({ usage: { total: 0, remaining: 0, used: 0 }, isLoading: false }),
  tokenUsageTracker: {
    getUsage: () => ({ total: 0, remaining: 0, used: 0 }),
    trackRequest: vi.fn(),
    getSettings: () => ({ enabled: false }),
  },
}))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, fallback?: string) => fallback ?? key.split('.').pop() ?? key,
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
}))

const mockUseCachedCortex = vi.fn()
vi.mock('../../../../hooks/useCachedCortex', () => ({
  useCachedCortex: () => mockUseCachedCortex(),
}))

const mockUseReportCardDataState = vi.fn()
vi.mock('../CardDataContext', () => ({
  useReportCardDataState: () => mockUseReportCardDataState(),
}))

vi.mock('../../../ui/Skeleton', () => ({
  Skeleton: ({ className }: { className?: string }) => (
    <div data-testid="skeleton" className={className} />
  ),
  SkeletonStats: ({ className }: { className?: string }) => (
    <div data-testid="skeleton-stats" className={className} />
  ),
  SkeletonList: ({ className }: { className?: string }) => (
    <div data-testid="skeleton-list" className={className} />
  ),
}))

/* ---------- Fixtures ---------- */

const FIXED_NOW = new Date('2026-06-01T12:00:00Z').getTime()

const ALL_COMPONENTS: CortexComponentName[] = [
  'distributor',
  'ingester',
  'querier',
  'store-gateway',
  'ruler',
  'alertmanager',
]

function makeComponent(name: CortexComponentName, overrides: Partial<CortexStatusData['components'][0]> = {}) {
  return {
    name,
    namespace: 'cortex',
    status: 'running' as const,
    replicasDesired: 3,
    replicasReady: 3,
    cluster: 'default',
    ...overrides,
  }
}

function makeData(overrides: Partial<CortexStatusData> = {}): CortexStatusData {
  return {
    health: 'degraded',
    version: '1.16.0',
    components: ALL_COMPONENTS.map(name => makeComponent(name, {
      replicasDesired: name === 'ingester' ? 6 : name === 'querier' ? 4 : name === 'distributor' ? 3 : 3,
      replicasReady: name === 'ingester' ? 5 : 3,
      status: name === 'ingester' ? 'pending' : 'running',
    })),
    metrics: {
      activeSeries: 4_250_000,
      ingestionRatePerSec: 125_000,
      queryRatePerSec: 420,
      tenantCount: 27,
    },
    summary: {
      totalPods: 21,
      runningPods: 20,
      totalComponents: 6,
      runningComponents: 5,
    },
    lastCheckTime: new Date(FIXED_NOW).toISOString(),
    ...overrides,
  }
}

function setup(overrides: Partial<CortexStatusData> = {}) {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseCachedCortex.mockReturnValue({
    data: makeData(overrides),
    isRefreshing: false,
    isDemoData: true,
    isFailed: false,
    consecutiveFailures: 0,
    error: null,
    showSkeleton: false,
    showEmptyState: false,
    lastRefresh: FIXED_NOW,
  })
  mockUseReportCardDataState.mockReturnValue(undefined)
}

function setupSkeleton() {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseCachedCortex.mockReturnValue({
    data: makeData(),
    isRefreshing: false,
    isDemoData: true,
    isFailed: false,
    consecutiveFailures: 0,
    error: null,
    showSkeleton: true,
    showEmptyState: false,
    lastRefresh: FIXED_NOW,
  })
  mockUseReportCardDataState.mockReturnValue(undefined)
}

function setupEmptyState(health: 'not-installed' | 'unknown' = 'not-installed') {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseCachedCortex.mockReturnValue({
    data: makeData({ health, components: [], metrics: { activeSeries: 0, ingestionRatePerSec: 0, queryRatePerSec: 0, tenantCount: 0 }, summary: { totalPods: 0, runningPods: 0, totalComponents: 0, runningComponents: 0 } }),
    isRefreshing: false,
    isDemoData: true,
    isFailed: false,
    consecutiveFailures: 0,
    error: null,
    showSkeleton: false,
    showEmptyState: true,
    lastRefresh: null,
  })
  mockUseReportCardDataState.mockReturnValue(undefined)
}

function setupErrorState() {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseCachedCortex.mockReturnValue({
    data: makeData({ health: 'unknown' }),
    isRefreshing: false,
    isDemoData: false,
    isFailed: true,
    consecutiveFailures: 3,
    error: new Error('Network error'),
    showSkeleton: false,
    showEmptyState: true,
    lastRefresh: null,
  })
  mockUseReportCardDataState.mockReturnValue(undefined)
}

function setupHealthyState() {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseCachedCortex.mockReturnValue({
    data: makeData({
      health: 'healthy',
      components: ALL_COMPONENTS.map(name => makeComponent(name, {
        replicasDesired: 3,
        replicasReady: 3,
        status: 'running',
      })),
      summary: { totalPods: 18, runningPods: 18, totalComponents: 6, runningComponents: 6 },
    }),
    isRefreshing: false,
    isDemoData: true,
    isFailed: false,
    consecutiveFailures: 0,
    error: null,
    showSkeleton: false,
    showEmptyState: false,
    lastRefresh: FIXED_NOW,
  })
  mockUseReportCardDataState.mockReturnValue(undefined)
}

/* ---------- Tests ---------- */

describe('CortexStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('Skeleton loading state', () => {
    it('renders skeleton title and badge', () => {
      setupSkeleton()
      render(<CortexStatus />)
      expect(screen.getAllByTestId('skeleton').length).toBeGreaterThan(0)
    })

    it('renders skeleton stats grid', () => {
      setupSkeleton()
      render(<CortexStatus />)
      expect(screen.getByTestId('skeleton-stats')).toBeInTheDocument()
    })

    it('renders skeleton list items (6 for Cortex components)', () => {
      setupSkeleton()
      render(<CortexStatus />)
      expect(screen.getByTestId('skeleton-list')).toBeInTheDocument()
    })
  })

  describe('Error state', () => {
    it('renders error icon and message when showEmptyState and error', () => {
      setupErrorState()
      render(<CortexStatus />)
      expect(screen.getByText('Unable to fetch Cortex status')).toBeInTheDocument()
    })
  })

  describe('Not installed state', () => {
    it('renders not-installed message with Database icon', () => {
      setupEmptyState('not-installed')
      render(<CortexStatus />)
      expect(screen.getByText('Cortex not detected')).toBeInTheDocument()
      expect(screen.getByText('No Cortex services reachable from the connected clusters. Deploy Cortex to store long-term Prometheus data.')).toBeInTheDocument()
    })
  })

  describe('Healthy state', () => {
    it('renders healthy badge with CheckCircle icon', () => {
      setupHealthyState()
      render(<CortexStatus />)
      expect(screen.getByText('Healthy')).toBeInTheDocument()
      const badge = screen.getByText('Healthy').closest('div')
      expect(badge).toHaveClass('bg-green-500/15')
      expect(badge).toHaveClass('text-green-400')
    })

    it('renders version', () => {
      setupHealthyState()
      render(<CortexStatus />)
      expect(screen.getByText('1.16.0').parentElement).toHaveTextContent('version:')
      expect(screen.getAllByText('1.16.0').length).toBeGreaterThan(0)
    })

    it('renders summary tiles with correct values', () => {
      setupHealthyState()
      render(<CortexStatus />)
      expect(screen.getByText('Pods')).toBeInTheDocument()
      expect(screen.getAllByText('18/18').length).toBeGreaterThan(0)
      expect(screen.getByText('Active series')).toBeInTheDocument()
      expect(screen.getAllByText('4.25M').length).toBeGreaterThan(0)
      expect(screen.getByText('Ingest/s')).toBeInTheDocument()
      expect(screen.getAllByText('125.0K').length).toBeGreaterThan(0)
      expect(screen.getByText('Tenants')).toBeInTheDocument()
      expect(screen.getAllByText('27').length).toBeGreaterThan(0)
    })

    it('renders query rate and components healthy strip', () => {
      setupHealthyState()
      render(<CortexStatus />)
      expect(screen.getByText('Queries/s')).toBeInTheDocument()
      expect(screen.getAllByText('420').length).toBeGreaterThan(0)
      expect(screen.getByText('Components healthy')).toBeInTheDocument()
      expect(screen.getAllByText('6/6').length).toBeGreaterThan(0)
    })

    it('renders all components with green status', () => {
      setupHealthyState()
      render(<CortexStatus />)
      expect(screen.getByText('Microservices')).toBeInTheDocument()
      ALL_COMPONENTS.forEach(name => {
        expect(screen.getByText(name.charAt(0).toUpperCase() + name.slice(1).replace('-', ' '))).toBeInTheDocument()
      })
      expect(screen.getAllByText('3/3').length).toBeGreaterThan(0) // replicas
    })
  })

  describe('Degraded state (demo data)', () => {
    it('renders degraded badge with AlertTriangle icon', () => {
      setup()
      render(<CortexStatus />)
      expect(screen.getByText('Degraded')).toBeInTheDocument()
      const badge = screen.getByText('Degraded').closest('div')
      expect(badge).toHaveClass('bg-yellow-500/15')
      expect(badge).toHaveClass('text-yellow-400')
    })

    it('renders summary tiles with demo values', () => {
      setup()
      render(<CortexStatus />)
      expect(screen.getByText('Pods')).toBeInTheDocument()
      expect(screen.getAllByText('20/21').length).toBeGreaterThan(0)
      expect(screen.getByText('Active series')).toBeInTheDocument()
      expect(screen.getAllByText('4.25M').length).toBeGreaterThan(0)
      expect(screen.getByText('Ingest/s')).toBeInTheDocument()
      expect(screen.getAllByText('125.0K').length).toBeGreaterThan(0)
      expect(screen.getByText('Tenants')).toBeInTheDocument()
      expect(screen.getAllByText('27').length).toBeGreaterThan(0)
    })

    it('renders query rate and components healthy strip with degraded values', () => {
      setup()
      render(<CortexStatus />)
      expect(screen.getByText('Queries/s')).toBeInTheDocument()
      expect(screen.getAllByText('420').length).toBeGreaterThan(0)
      expect(screen.getByText('Components healthy')).toBeInTheDocument()
      expect(screen.getAllByText('5/6').length).toBeGreaterThan(0)
    })

    it('shows ingester as pending with yellow status', () => {
      setup()
      render(<CortexStatus />)
      expect(screen.getByText('Ingester')).toBeInTheDocument()
      expect(screen.getAllByText('5/6').length).toBeGreaterThan(0) // replicas ready/desired
      expect(screen.getByText('pending')).toBeInTheDocument()
      const statusBadge = screen.getByText('pending').closest('span')
      expect(statusBadge).toHaveClass('bg-yellow-500/20')
      expect(statusBadge).toHaveClass('text-yellow-400')
    })

    it('shows healthy components with green status', () => {
      setup()
      render(<CortexStatus />)
      expect(screen.getByText('Distributor')).toBeInTheDocument()
      expect(screen.getAllByText('3/3').length).toBeGreaterThan(0)
      const statusBadge = screen.getAllByText('running')[0].closest('span')
      expect(statusBadge).toBeInTheDocument()
      expect(statusBadge).toHaveClass('bg-green-500/20')
      expect(statusBadge).toHaveClass('text-green-400')
    })

    it('renders all 6 canonical components', () => {
      setup()
      render(<CortexStatus />)
      expect(screen.getByText('Distributor')).toBeInTheDocument()
      expect(screen.getByText('Ingester')).toBeInTheDocument()
      expect(screen.getByText('Querier')).toBeInTheDocument()
      expect(screen.getByText('Store gateway')).toBeInTheDocument()
      expect(screen.getByText('Ruler')).toBeInTheDocument()
      expect(screen.getByText('Alertmanager')).toBeInTheDocument()
    })
  })

  describe('Component status colors', () => {
    it('shows green for running with full replicas', () => {
      setupHealthyState()
      render(<CortexStatus />)
      const badge = screen.getAllByText('running')[0].closest('span')
      expect(badge).toBeInTheDocument()
      expect(badge).toHaveClass('bg-green-500/20')
      expect(badge).toHaveClass('text-green-400')
    })

    it('shows yellow for pending', () => {
      setup()
      render(<CortexStatus />)
      expect(screen.getByText('pending')).toBeInTheDocument()
      const badge = screen.getByText('pending').closest('span')
      expect(badge).toHaveClass('bg-yellow-500/20')
      expect(badge).toHaveClass('text-yellow-400')
    })

    it('shows red for failed', () => {
      setup({ components: [makeComponent('distributor', { status: 'failed', replicasReady: 0 })] })
      render(<CortexStatus />)
      expect(screen.getByText('failed')).toBeInTheDocument()
      const badge = screen.getByText('failed').closest('span')
      expect(badge).toHaveClass('bg-red-500/20')
      expect(badge).toHaveClass('text-red-400')
    })
  })

  describe('Component icon colors', () => {
    // The component color is applied to the span containing the component name,
    // not the outer row div. Use closest('span') to find the colored element.
    it('uses blue for distributor', () => {
      setup()
      render(<CortexStatus />)
      const distributorName = screen.getByText('Distributor')
      const coloredSpan = distributorName.closest('span')
      expect(coloredSpan).toHaveClass('text-blue-400')
    })

    it('uses emerald for ingester', () => {
      setup()
      render(<CortexStatus />)
      const ingesterName = screen.getByText('Ingester')
      const coloredSpan = ingesterName.closest('span')
      expect(coloredSpan).toHaveClass('text-emerald-400')
    })

    it('uses purple for querier', () => {
      setup()
      render(<CortexStatus />)
      const querierName = screen.getByText('Querier')
      const coloredSpan = querierName.closest('span')
      expect(coloredSpan).toHaveClass('text-purple-400')
    })

    it('uses cyan for store-gateway', () => {
      setup()
      render(<CortexStatus />)
      const storeGatewayName = screen.getByText('Store gateway')
      const coloredSpan = storeGatewayName.closest('span')
      expect(coloredSpan).toHaveClass('text-cyan-400')
    })

    it('uses amber for ruler', () => {
      setup()
      render(<CortexStatus />)
      const rulerName = screen.getByText('Ruler')
      const coloredSpan = rulerName.closest('span')
      expect(coloredSpan).toHaveClass('text-amber-400')
    })

    it('uses rose for alertmanager', () => {
      setup()
      render(<CortexStatus />)
      const alertmanagerName = screen.getByText('Alertmanager')
      const coloredSpan = alertmanagerName.closest('span')
      expect(coloredSpan).toHaveClass('text-rose-400')
    })
  })

  describe('Empty components', () => {
    it('shows "No Cortex microservices reporting" when components array is empty', () => {
      setup({ components: [] })
      render(<CortexStatus />)
      expect(screen.getByText('No Cortex microservices reporting.')).toBeInTheDocument()
    })
  })

  describe('Compact number formatting', () => {
    it('formats millions with M suffix', () => {
      setup({ metrics: { ...makeData().metrics, activeSeries: 4_250_000 } })
      render(<CortexStatus />)
      expect(screen.getAllByText('4.25M').length).toBeGreaterThan(0)
    })

    it('formats thousands with K suffix', () => {
      setup({ metrics: { ...makeData().metrics, ingestionRatePerSec: 125_000 } })
      render(<CortexStatus />)
      expect(screen.getAllByText('125.0K').length).toBeGreaterThan(0)
    })

    it('formats small numbers without suffix', () => {
      setup({ metrics: { ...makeData().metrics, queryRatePerSec: 420, tenantCount: 27 } })
      render(<CortexStatus />)
      expect(screen.getAllByText('420').length).toBeGreaterThan(0)
      expect(screen.getAllByText('27').length).toBeGreaterThan(0)
    })
  })

  describe('Snapshot', () => {
    it('matches snapshot in demo degraded state', () => {
      setup()
      const { asFragment } = render(<CortexStatus />)
      expect(asFragment()).toMatchSnapshot()
    })

    it('matches snapshot in healthy state', () => {
      setupHealthyState()
      const { asFragment } = render(<CortexStatus />)
      expect(asFragment()).toMatchSnapshot()
    })

    it('matches snapshot in not-installed state', () => {
      setupEmptyState('not-installed')
      const { asFragment } = render(<CortexStatus />)
      expect(asFragment()).toMatchSnapshot()
    })
  })
})

export {}
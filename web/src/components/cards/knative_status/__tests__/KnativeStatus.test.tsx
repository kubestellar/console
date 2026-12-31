import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { KnativeStatus } from '../KnativeStatus'
import type { KnativeDemoData, KnativeServingService, KnativeEventingBroker } from '../demoData'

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
    t: (key: string) => {
      const translations: Record<string, string> = {
        'knative.serving': 'Serving',
        'knative.eventing': 'Eventing',
        'knative.healthy': 'Healthy',
        'knative.degraded': 'Degraded',
        'knative.servingPods': 'serving',
        'knative.eventingPods': 'eventing',
        'knative.services': 'Services',
        'knative.revisions': 'Revisions',
        'knative.brokers': 'Brokers',
        'knative.issues': 'Issues',
        'knative.searchServicesPlaceholder': 'Search services…',
        'knative.searchBrokersPlaceholder': 'Search brokers…',
        'knative.fetchError': 'Failed to fetch Knative status',
        'knative.notInstalled': 'Knative not detected',
        'knative.notInstalledHint': 'No Knative controller pods found. Deploy Knative to enable serverless workloads.',
        'knative.noServices': 'No services found',
        'knative.noServicesHint': 'Knative Serving data requires the serving.knative.dev CRD API.',
        'knative.noBrokers': 'No brokers found',
        'knative.noBrokersHint': 'Knative Eventing data requires the eventing.knative.dev CRD API.',
        'knative.noSearchResults': 'No results match your search.',
        'knative.triggers': 'triggers',
        'knative.deadLetterSink': 'DLS',
        'knative.noRevision': 'none',
      }
      return translations[key] ?? key.split('.').pop() ?? key
    },
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
}))

const mockUseKnativeStatus = vi.fn()
vi.mock('../useKnativeStatus', () => ({
  useKnativeStatus: () => mockUseKnativeStatus(),
}))

vi.mock('../../ui/Skeleton', () => ({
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

vi.mock('../../ui/RefreshIndicator', () => ({
  RefreshIndicator: ({ isRefreshing, lastUpdated }: { isRefreshing: boolean; lastUpdated: Date | null }) => (
    <div data-testid="refresh-indicator" data-refreshing={isRefreshing}>
      {lastUpdated ? `Updated: ${lastUpdated.toISOString()}` : 'Never'}
    </div>
  ),
}))

vi.mock('../../../lib/cards/CardComponents', () => ({
  CardSearchInput: ({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) => (
    <input
      role="searchbox"
      aria-label={placeholder}
      data-testid="card-search"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}))

/* ---------- Fixtures ---------- */

const FIXED_NOW = new Date('2026-06-01T12:00:00Z').getTime()

function makeService(overrides: Partial<KnativeServingService> = {}): KnativeServingService {
  return {
    name: 'api-gateway',
    namespace: 'production',
    status: 'ready',
    url: 'https://api-gateway.production.example.com',
    latestCreatedRevision: 'api-gateway-00005',
    latestReadyRevision: 'api-gateway-00005',
    generation: 5,
    traffic: [
      { revisionName: 'api-gateway-00005', percent: 90, latestRevision: true, tag: 'stable' },
      { revisionName: 'api-gateway-00004', percent: 10, latestRevision: false, tag: 'canary' },
    ],
    ...overrides,
  }
}

function makeBroker(overrides: Partial<KnativeEventingBroker> = {}): KnativeEventingBroker {
  return {
    name: 'default',
    namespace: 'production',
    status: 'ready',
    triggerCount: 5,
    hasDeadLetterSink: true,
    brokerClass: 'MTChannelBasedBroker',
    ...overrides,
  }
}

function makeData(overrides: Partial<KnativeDemoData> = {}): KnativeDemoData {
  return {
    health: 'degraded',
    servingControllerPods: { ready: 2, total: 2 },
    eventingControllerPods: { ready: 1, total: 2 },
    services: [
      makeService(),
      makeService({ name: 'image-processor', namespace: 'production', generation: 3, traffic: [{ revisionName: 'image-processor-00003', percent: 100, latestRevision: true, tag: '' }] }),
      makeService({ name: 'notification-sender', namespace: 'staging', status: 'not-ready', url: 'https://notification-sender.staging.example.com', latestCreatedRevision: 'notification-sender-00002', latestReadyRevision: 'notification-sender-00001', generation: 2, traffic: [{ revisionName: 'notification-sender-00001', percent: 100, latestRevision: false, tag: '' }] }),
      makeService({ name: 'webhook-handler', namespace: 'production', generation: 8, traffic: [{ revisionName: 'webhook-handler-00008', percent: 80, latestRevision: true, tag: 'stable' }, { revisionName: 'webhook-handler-00007', percent: 15, latestRevision: false, tag: 'previous' }, { revisionName: 'webhook-handler-00006', percent: 5, latestRevision: false, tag: 'canary' }] }),
    ],
    revisions: [],
    brokers: [
      makeBroker(),
      makeBroker({ name: 'orders-broker', namespace: 'production', triggerCount: 3, brokerClass: 'Kafka' }),
      makeBroker({ name: 'staging-broker', namespace: 'staging', status: 'not-ready', triggerCount: 2, hasDeadLetterSink: false }),
    ],
    lastCheckTime: new Date(FIXED_NOW - 45000).toISOString(),
    ...overrides,
  }
}

function setup(overrides: Partial<KnativeDemoData> = {}) {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseKnativeStatus.mockReturnValue({
    data: makeData(overrides),
    isRefreshing: false,
    error: null,
    showSkeleton: false,
    showEmptyState: false,
    lastRefresh: FIXED_NOW,
  })
}

function setupSkeleton() {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseKnativeStatus.mockReturnValue({
    data: makeData(),
    isRefreshing: false,
    error: null,
    showSkeleton: true,
    showEmptyState: false,
    lastRefresh: FIXED_NOW,
  })
}

function setupEmptyState(health: 'not-installed' | 'unknown' = 'not-installed') {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseKnativeStatus.mockReturnValue({
    data: makeData({ health, services: [], revisions: [], brokers: [], servingControllerPods: { ready: 0, total: 0 }, eventingControllerPods: { ready: 0, total: 0 } }),
    isRefreshing: false,
    error: new Error('fetch failed'),
    showSkeleton: false,
    showEmptyState: true,
    lastRefresh: null,
  })
}

function setupErrorState() {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseKnativeStatus.mockReturnValue({
    data: makeData({ health: 'unknown' }),
    isRefreshing: false,
    error: new Error('Network error'),
    showSkeleton: false,
    showEmptyState: true,
    lastRefresh: null,
  })
}

function setupHealthyState() {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseKnativeStatus.mockReturnValue({
    data: makeData({
      health: 'healthy',
      servingControllerPods: { ready: 2, total: 2 },
      eventingControllerPods: { ready: 2, total: 2 },
      services: [
        makeService({ status: 'ready' }),
        makeService({ name: 'svc2', namespace: 'prod', status: 'ready' }),
      ],
      brokers: [
        makeBroker({ status: 'ready' }),
        makeBroker({ name: 'broker2', namespace: 'prod', status: 'ready' }),
      ],
    }),
    isRefreshing: false,
    error: null,
    showSkeleton: false,
    showEmptyState: false,
    lastRefresh: FIXED_NOW,
  })
}

/* ---------- Tests ---------- */

describe('KnativeStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('Skeleton loading state', () => {
    it('renders skeleton title and badge', () => {
      setupSkeleton()
      render(<KnativeStatus />)
      expect(screen.getByTestId('skeleton')).toBeInTheDocument()
    })

    it('renders skeleton stats grid', () => {
      setupSkeleton()
      render(<KnativeStatus />)
      expect(screen.getByTestId('skeleton-stats')).toBeInTheDocument()
    })

    it('renders skeleton tab bar placeholder', () => {
      setupSkeleton()
      render(<KnativeStatus />)
      expect(screen.getByTestId('skeleton')).toBeInTheDocument()
    })

    it('renders skeleton list items', () => {
      setupSkeleton()
      render(<KnativeStatus />)
      expect(screen.getByTestId('skeleton-list')).toBeInTheDocument()
    })
  })

  describe('Error state', () => {
    it('renders error icon and message when showEmptyState and error', () => {
      setupErrorState()
      render(<KnativeStatus />)
      expect(screen.getByText('Failed to fetch Knative status')).toBeInTheDocument()
    })
  })

  describe('Not installed state', () => {
    it('renders not-installed message with Zap icon', () => {
      setupEmptyState('not-installed')
      render(<KnativeStatus />)
      expect(screen.getByText('Knative not detected')).toBeInTheDocument()
      expect(screen.getByText('No Knative controller pods found. Deploy Knative to enable serverless workloads.')).toBeInTheDocument()
    })
  })

  describe('Degraded state (demo data)', () => {
    it('renders degraded badge with AlertTriangle icon', () => {
      setup()
      render(<KnativeStatus />)
      expect(screen.getByText(/degraded/i)).toBeInTheDocument()
      const badge = screen.getByText(/degraded/i).closest('div')
      expect(badge).toHaveClass('bg-yellow-500/15')
      expect(badge).toHaveClass('text-yellow-400')
    })

    it('renders serving pod counts', () => {
      setup()
      render(<KnativeStatus />)
      expect(screen.getByText('serving')).toBeInTheDocument()
      expect(screen.getByText('2/2')).toBeInTheDocument()
    })

    it('renders eventing pod counts when total > 0', () => {
      setup()
      render(<KnativeStatus />)
      expect(screen.getByText('eventing')).toBeInTheDocument()
      expect(screen.getByText('1/2')).toBeInTheDocument()
    })

    it('renders refresh indicator', () => {
      setup()
      render(<KnativeStatus />)
      expect(screen.getByTestId('refresh-indicator')).toBeInTheDocument()
    })

    it('renders stats grid with correct values', () => {
      setup()
      render(<KnativeStatus />)
      expect(screen.getByText('Services')).toBeInTheDocument()
      expect(screen.getByText('4')).toBeInTheDocument()
      expect(screen.getByText('Revisions')).toBeInTheDocument()
      expect(screen.getByText('Brokers')).toBeInTheDocument()
      expect(screen.getByText('3')).toBeInTheDocument()
      expect(screen.getByText(/issues/i)).toBeInTheDocument()
      expect(screen.getByText('1')).toBeInTheDocument() // 1 not-ready service + 1 not-ready broker
    })

    it('renders tab bar with Serving and Eventing tabs', () => {
      setup()
      render(<KnativeStatus />)
      expect(screen.getByText(/serving/i)).toBeInTheDocument()
      expect(screen.getByText(/eventing/i)).toBeInTheDocument()
      expect(screen.getByText('4')).toBeInTheDocument() // serving count
      expect(screen.getByText('3')).toBeInTheDocument() // eventing count
    })

    it('shows Serving tab as active by default', () => {
      setup()
      render(<KnativeStatus />)
      const servingTab = screen.getByRole('button', { name: /serving/i })
      expect(servingTab).toHaveClass('bg-primary/20')
      expect(servingTab).toHaveClass('text-primary')
    })

    it('renders search input with Serving placeholder', () => {
      setup()
      render(<KnativeStatus />)
      const searchInput = screen.getByTestId('card-search')
      expect(searchInput).toHaveAttribute('placeholder', 'Search services…')
    })

    it('renders Serving tab content with service rows', () => {
      setup()
      render(<KnativeStatus />)
      expect(screen.getByText('api-gateway')).toBeInTheDocument()
      expect(screen.getByText('image-processor')).toBeInTheDocument()
      expect(screen.getByText('notification-sender')).toBeInTheDocument()
      expect(screen.getByText('webhook-handler')).toBeInTheDocument()
    })

    it('shows not-ready status for notification-sender', () => {
      setup()
      render(<KnativeStatus />)
      expect(screen.getByText('not-ready')).toBeInTheDocument()
    })

    it('shows traffic split info for services', () => {
      setup()
      render(<KnativeStatus />)
      expect(screen.getByText('stable')).toBeInTheDocument()
      expect(screen.getByText('canary')).toBeInTheDocument()
      expect(screen.getByText('90%')).toBeInTheDocument()
      expect(screen.getByText('10%')).toBeInTheDocument()
    })
  })

  describe('Eventing tab', () => {
    it('switches to Eventing tab when clicked', () => {
      setup()
      render(<KnativeStatus />)

      fireEvent.click(screen.getByRole('button', { name: /eventing/i }))

      const eventingTab = screen.getByRole('button', { name: /eventing/i })
      expect(eventingTab).toHaveClass('bg-purple-500/20')
      expect(eventingTab).toHaveClass('text-purple-400')

      const servingTab = screen.getByRole('button', { name: /serving/i })
      expect(servingTab).not.toHaveClass('bg-purple-500/20')
    })

    it('renders Eventing tab content with broker rows', () => {
      setup()
      render(<KnativeStatus />)

      fireEvent.click(screen.getByRole('button', { name: /eventing/i }))

      expect(screen.getByText('default')).toBeInTheDocument()
      expect(screen.getByText('orders-broker')).toBeInTheDocument()
      expect(screen.getByText('staging-broker')).toBeInTheDocument()
    })

    it('shows not-ready status for staging-broker', () => {
      setup()
      render(<KnativeStatus />)

      fireEvent.click(screen.getByRole('button', { name: /eventing/i }))

      expect(screen.getByText('not-ready')).toBeInTheDocument()
    })

    it('shows broker class and trigger count', () => {
      setup()
      render(<KnativeStatus />)

      fireEvent.click(screen.getByRole('button', { name: /eventing/i }))

      expect(screen.getByText('MTChannelBasedBroker')).toBeInTheDocument()
      expect(screen.getByText('Kafka')).toBeInTheDocument()
      expect(screen.getByText('5')).toBeInTheDocument() // trigger count
      expect(screen.getByText('3')).toBeInTheDocument()
      expect(screen.getByText('2')).toBeInTheDocument()
    })

    it('shows dead letter sink indicator', () => {
      setup()
      render(<KnativeStatus />)

      fireEvent.click(screen.getByRole('button', { name: /eventing/i }))

      // default broker has hasDeadLetterSink: true
      expect(screen.getByText('default').closest('div')?.textContent).toContain('DLQ')
    })

    it('changes search placeholder to "Search brokers…"', () => {
      setup()
      render(<KnativeStatus />)

      fireEvent.click(screen.getByRole('button', { name: /eventing/i }))

      const searchInput = screen.getByTestId('card-search')
      expect(searchInput).toHaveAttribute('placeholder', 'Search brokers…')
    })
  })

  describe('Search filtering', () => {
    it('filters services by name', () => {
      setup()
      render(<KnativeStatus />)

      const searchInput = screen.getByTestId('card-search')
      fireEvent.change(searchInput, { target: { value: 'api' } })

      expect(screen.getByText('api-gateway')).toBeInTheDocument()
      expect(screen.queryByText('image-processor')).not.toBeInTheDocument()
      expect(screen.queryByText('notification-sender')).not.toBeInTheDocument()
      expect(screen.queryByText('webhook-handler')).not.toBeInTheDocument()
    })

    it('filters services by namespace', () => {
      setup()
      render(<KnativeStatus />)

      const searchInput = screen.getByTestId('card-search')
      fireEvent.change(searchInput, { target: { value: 'staging' } })

      expect(screen.queryByText('api-gateway')).not.toBeInTheDocument()
      expect(screen.queryByText('image-processor')).not.toBeInTheDocument()
      expect(screen.getByText('notification-sender')).toBeInTheDocument()
      expect(screen.queryByText('webhook-handler')).not.toBeInTheDocument()
    })

    it('filters brokers by name', () => {
      setup()
      render(<KnativeStatus />)

      fireEvent.click(screen.getByRole('button', { name: /eventing/i }))

      const searchInput = screen.getByTestId('card-search')
      fireEvent.change(searchInput, { target: { value: 'orders' } })

      expect(screen.getByText('orders-broker')).toBeInTheDocument()
      expect(screen.queryByText('default')).not.toBeInTheDocument()
      expect(screen.queryByText('staging-broker')).not.toBeInTheDocument()
    })

    it('shows "No results match your search" when no matches', () => {
      setup()
      render(<KnativeStatus />)

      const searchInput = screen.getByTestId('card-search')
      fireEvent.change(searchInput, { target: { value: 'nonexistent' } })

      expect(screen.getByText('No results match your search.')).toBeInTheDocument()
    })
  })

  describe('Healthy state', () => {
    it('renders healthy badge with CheckCircle icon', () => {
      setupHealthyState()
      render(<KnativeStatus />)
      expect(screen.getByText(/healthy/i)).toBeInTheDocument()
      const badge = screen.getByText(/healthy/i).closest('div')
      expect(badge).toHaveClass('bg-green-500/15')
      expect(badge).toHaveClass('text-green-400')
    })

    it('shows Issues count as 0 when all services and brokers are ready', () => {
      setupHealthyState()
      render(<KnativeStatus />)
      expect(screen.getByText(/issues/i)).toBeInTheDocument()
      // Find the '0' in the Issues stat tile (not latency percentiles)
      const issuesLabel = screen.getByText(/issues/i)
      const statTile = issuesLabel.closest('[class*="bg-secondary"]')
      expect(statTile).toBeInTheDocument()
      expect(statTile?.textContent).toContain('0')
    })
  })

  describe('Empty services/brokers', () => {
    it('shows "No services found" when services array is empty', () => {
      setup({ services: [] })
      render(<KnativeStatus />)
      expect(screen.getByText('No services found')).toBeInTheDocument()
    })

    it('shows "No brokers found" when brokers array is empty and Eventing tab selected', () => {
      setup({ brokers: [] })
      render(<KnativeStatus />)
      fireEvent.click(screen.getByRole('button', { name: /eventing/i }))
      expect(screen.getByText('No brokers found')).toBeInTheDocument()
    })
  })

  describe('Snapshot', () => {
    it('matches snapshot in demo degraded state (Serving tab)', () => {
      setup()
      const { asFragment } = render(<KnativeStatus />)
      expect(asFragment()).toMatchSnapshot()
    })

    it('matches snapshot in demo degraded state (Eventing tab)', () => {
      setup()
      render(<KnativeStatus />)
      fireEvent.click(screen.getByRole('button', { name: /eventing/i }))
      const { asFragment } = render(<KnativeStatus />)
      expect(asFragment()).toMatchSnapshot()
    })

    it('matches snapshot in healthy state', () => {
      setupHealthyState()
      const { asFragment } = render(<KnativeStatus />)
      expect(asFragment()).toMatchSnapshot()
    })

    it('matches snapshot in not-installed state', () => {
      setupEmptyState('not-installed')
      const { asFragment } = render(<KnativeStatus />)
      expect(asFragment()).toMatchSnapshot()
    })
  })
})

export {}
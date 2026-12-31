import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { KnativeDemoData, KnativeServingService, KnativeEventingBroker } from '../demoData'

/* ---------- Mock implementations (inline in vi.mock factories) ---------- */

const mockUseKnativeStatus = vi.fn()

/* ---------- Mocks (at top level for hoisting) ---------- */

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
        'knative.noBrokersHint': 'Knative data requires the eventing.knative.dev CRD API.',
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

vi.mock('../useKnativeStatus', () => ({
  useKnativeStatus: () => mockUseKnativeStatus(),
}))

vi.mock('../../../ui/Skeleton', () => ({
  Skeleton: vi.fn(({ className }: { className?: string }) => (
    <div data-testid="skeleton" className={className} />
  )),
  SkeletonStats: vi.fn(({ className }: { className?: string }) => (
    <div data-testid="skeleton-stats" className={className} />
  )),
  SkeletonList: vi.fn(({ className, items: _items }: { className?: string; items?: number }) => (
    <div data-testid="skeleton-list" className={className} />
  )),
}))

vi.mock('../../../ui/RefreshIndicator', () => ({
  RefreshIndicator: vi.fn(({ isRefreshing, lastUpdated }: { isRefreshing: boolean; lastUpdated: Date | null }) => (
    <div data-testid="refresh-indicator" data-refreshing={isRefreshing}>
      {lastUpdated ? `Updated: ${lastUpdated.toISOString()}` : 'Never'}
    </div>
  )),
}))

vi.mock('../../../../lib/cards/CardComponents', () => ({
  CardSearchInput: vi.fn(({ value, onChange: _onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) => (
    <div
      role="searchbox"
      aria-label={placeholder}
      data-testid="card-search"
      data-value={value}
      data-placeholder={placeholder}
    >
      <span data-testid="card-search-value">{value}</span>
    </div>
  )),
}))

/* ---------- Dynamic import (after mocks) ---------- */

async function getKnativeStatus() {
  const mod = await import('../KnativeStatus')
  return mod.KnativeStatus
}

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

  const hasError = health === 'unknown'
  mockUseKnativeStatus.mockReturnValue({
    data: makeData({ health, services: [], revisions: [], brokers: [], servingControllerPods: { ready: 0, total: 0 }, eventingControllerPods: { ready: 0, total: 0 } }),
    isRefreshing: false,
    error: hasError ? new Error('fetch failed') : null,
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
    it('renders skeleton title and badge', async () => {
      setupSkeleton()
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.getAllByTestId('skeleton').length).toBeGreaterThanOrEqual(1)
    })

    it('renders skeleton stats grid', async () => {
      setupSkeleton()
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.getByTestId('skeleton-stats')).toBeInTheDocument()
    })

    it('renders skeleton tab bar placeholder', async () => {
      setupSkeleton()
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.getAllByTestId('skeleton').length).toBeGreaterThanOrEqual(1)
    })

    it('renders skeleton list items', async () => {
      setupSkeleton()
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.getByTestId('skeleton-list')).toBeInTheDocument()
    })
  })

  describe('Empty state (Knative not installed)', () => {
    it('shows "Knative not detected" title', async () => {
      setupEmptyState('not-installed')
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.getByText(/knative not detected/i)).toBeInTheDocument()
    })

    it('shows helpful hint about deploying Knative', async () => {
      setupEmptyState('not-installed')
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.getByText(/no knative controller pods found/i)).toBeInTheDocument()
    })

    it('renders empty state without tabs', async () => {
      setupEmptyState('not-installed')
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.queryByRole('button', { name: /serving/i })).not.toBeInTheDocument()
    })

    it('shows error state when fetch fails', async () => {
      setupEmptyState('unknown')
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.getByText(/failed to fetch knative status/i)).toBeInTheDocument()
    })
  })

  describe('Error state', () => {
    it('displays error message from translation', async () => {
      setupErrorState()
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      // Component uses translation key 'knative.fetchError'
      expect(screen.getByText(/failed to fetch knative status/i)).toBeInTheDocument()
    })
  })

  describe('Healthy state rendering', () => {
    it('renders Serving tab with services', async () => {
      setupHealthyState()
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.getByRole('button', { name: /serving\d*/i })).toBeInTheDocument()
    })

    it('renders Eventing tab with brokers', async () => {
      setupHealthyState()
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.getByRole('button', { name: /eventing\d*/i })).toBeInTheDocument()
    })

    it('shows Healthy badge in header for serving', async () => {
      setupHealthyState()
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      // Healthy badge is in the header, not in the tab button
      expect(screen.getByText(/healthy/i)).toBeInTheDocument()
    })

    it('shows Healthy badge in header for eventing', async () => {
      setupHealthyState()
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.getByText(/healthy/i)).toBeInTheDocument()
    })

    it('renders service rows with name and namespace', async () => {
      setupHealthyState()
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.getByText('api-gateway')).toBeInTheDocument()
      expect(screen.getByText('production')).toBeInTheDocument()
    })
  })

  describe('Degraded state rendering', () => {
    it('shows Degraded badge in header when pods not ready', async () => {
      setup()
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.getByText(/degraded/i)).toBeInTheDocument()
    })

    it('renders not-ready services with Issues badge', async () => {
      setup()
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      const issuesElements = screen.getAllByText(/issues/i)
      expect(issuesElements.length).toBeGreaterThan(0)
    })
  })

  describe('Search input', () => {
    it('renders search input with services placeholder on Serving tab', async () => {
      setup()
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.getByTestId('card-search')).toHaveAttribute('data-placeholder', 'Search services…')
    })

    it('forwards search value to CardSearchInput mock', async () => {
      setup()
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      // Verify mock receives the search value prop
      expect(screen.getByTestId('card-search')).toHaveAttribute('data-value', '')
    })
  })

  describe('Refresh indicator', () => {
    it('shows last refresh time', async () => {
      setup()
      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.getByTestId('refresh-indicator')).toHaveTextContent(/updated:/i)
    })

    it('shows "Never" when no refresh has occurred', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(FIXED_NOW))

      mockUseKnativeStatus.mockReturnValue({
        data: makeData(),
        isRefreshing: false,
        error: null,
        showSkeleton: false,
        showEmptyState: false,
        lastRefresh: null,
      })

      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.getByTestId('refresh-indicator')).toHaveTextContent('Never')

      vi.useRealTimers()
    })

    it('shows refreshing state', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(FIXED_NOW))

      mockUseKnativeStatus.mockReturnValue({
        data: makeData(),
        isRefreshing: true,
        error: null,
        showSkeleton: false,
        showEmptyState: false,
        lastRefresh: FIXED_NOW,
      })

      const KnativeStatus = await getKnativeStatus()
      render(<KnativeStatus />)
      expect(screen.getByTestId('refresh-indicator')).toHaveAttribute('data-refreshing', 'true')

      vi.useRealTimers()
    })
  })
})
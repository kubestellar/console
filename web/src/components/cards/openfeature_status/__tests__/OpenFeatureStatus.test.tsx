import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { OpenFeatureStatus } from '../OpenFeatureStatus'
import { OPENFEATURE_DEMO_DATA } from '../demoData'
import type { OpenFeatureStatusData } from '../demoData'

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
        'openFeature.healthy': 'Healthy',
        'openFeature.degraded': 'Degraded',
        'openFeature.unhealthy': 'Unhealthy',
        'openFeature.evals': 'evals',
        'openFeature.cache': 'cache',
        'openFeature.flagProvider': 'provider',
        'openFeature.providers': 'Providers',
        'openFeature.flags': 'Flags',
        'openFeature.evaluations': 'Evaluations',
        'openFeature.highErrorRate': 'High error rate: {{rate}}%',
        'openFeature.providerStatus': 'Provider Status',
        'openFeature.noProviders': 'No providers found',
        'openFeature.sectionFlags': 'Feature flags',
        'openFeature.noFlags': 'No feature flags found',
        'openFeature.fetchError': 'Unable to fetch OpenFeature status',
        'openFeature.notInstalled': 'OpenFeature not detected',
        'openFeature.notInstalledHint': 'No OpenFeature provider reachable from the connected clusters.',
      }
      return translations[key] ?? key.split('.').pop() ?? key
    },
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
}))

const mockUseCachedOpenfeature = vi.fn()
vi.mock('../../../../hooks/useCachedOpenfeature', () => ({
  useCachedOpenfeature: () => mockUseCachedOpenfeature(),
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

function makeData(overrides: Partial<OpenFeatureStatusData> = {}): OpenFeatureStatusData {
  return {
    health: 'degraded',
    providers: [
      { name: 'flagd', status: 'healthy', evaluations: 125430, cacheHitRate: 94.2 },
      { name: 'launchdarkly', status: 'degraded', evaluations: 89210, cacheHitRate: 78.5 },
    ],
    flags: [
      {
        key: 'new-checkout-flow',
        type: 'boolean',
        enabled: true,
        defaultVariant: 'on',
        variants: 2,
        provider: 'flagd',
        evaluations: 52130,
      },
      {
        key: 'enable-beta-features',
        type: 'boolean',
        enabled: false,
        defaultVariant: 'off',
        variants: 2,
        provider: 'flagd',
        evaluations: 4330,
      },
      {
        key: 'homepage-banner-message',
        type: 'string',
        enabled: true,
        defaultVariant: 'welcome',
        variants: 3,
        provider: 'flagd',
        evaluations: 31004,
      },
      {
        key: 'search-max-results',
        type: 'number',
        enabled: true,
        defaultVariant: 'medium',
        variants: 4,
        provider: 'launchdarkly',
        evaluations: 18240,
      },
      {
        key: 'canary-deployment-weight',
        type: 'number',
        enabled: false,
        defaultVariant: 'zero',
        variants: 4,
        provider: 'launchdarkly',
        evaluations: 7820,
      },
      {
        key: 'pricing-config',
        type: 'json',
        enabled: true,
        defaultVariant: 'default',
        variants: 1,
        provider: 'launchdarkly',
        evaluations: 9115,
      },
    ],
    featureFlags: { total: 6, enabled: 4, disabled: 2, errorRate: 2.3 },
    totalEvaluations: 214640,
    lastCheckTime: new Date(FIXED_NOW - 90000).toISOString(),
    ...overrides,
  }
}

function setup(overrides: Partial<OpenFeatureStatusData> = {}) {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseCachedOpenfeature.mockReturnValue({
    data: makeData(overrides),
    isRefreshing: false,
    isDemoData: true,
    isFailed: false,
    consecutiveFailures: 0,
    error: null,
    showSkeleton: false,
    showEmptyState: false,
  })
  mockUseReportCardDataState.mockReturnValue(undefined)
}

function setupSkeleton() {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseCachedOpenfeature.mockReturnValue({
    data: makeData(),
    isRefreshing: false,
    isDemoData: true,
    isFailed: false,
    consecutiveFailures: 0,
    error: null,
    showSkeleton: true,
    showEmptyState: false,
  })
  mockUseReportCardDataState.mockReturnValue(undefined)
}

function setupEmptyState(health: 'not-installed' | 'unknown' = 'not-installed') {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseCachedOpenfeature.mockReturnValue({
    data: makeData({ health, providers: [], flags: [], featureFlags: { total: 0, enabled: 0, disabled: 0, errorRate: 0 }, totalEvaluations: 0 }),
    isRefreshing: false,
    isDemoData: true,
    isFailed: false,
    consecutiveFailures: 0,
    error: null,
    showSkeleton: false,
    showEmptyState: true,
  })
  mockUseReportCardDataState.mockReturnValue(undefined)
}

function setupErrorState() {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseCachedOpenfeature.mockReturnValue({
    data: makeData({ health: 'unknown' }),
    isRefreshing: false,
    isDemoData: false,
    isFailed: true,
    consecutiveFailures: 3,
    error: new Error('Network error'),
    showSkeleton: false,
    showEmptyState: true,
  })
  mockUseReportCardDataState.mockReturnValue(undefined)
}

function setupHealthyState() {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseCachedOpenfeature.mockReturnValue({
    data: makeData({
      health: 'healthy',
      providers: [{ name: 'flagd', status: 'healthy', evaluations: 100000, cacheHitRate: 99.0 }],
      featureFlags: { total: 3, enabled: 3, disabled: 0, errorRate: 0.1 },
    }),
    isRefreshing: false,
    isDemoData: true,
    isFailed: false,
    consecutiveFailures: 0,
    error: null,
    showSkeleton: false,
    showEmptyState: false,
  })
  mockUseReportCardDataState.mockReturnValue(undefined)
}

/* ---------- Tests ---------- */

describe('OpenFeatureStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('Skeleton loading state', () => {
    it('renders 2 skeleton elements for title and badge', () => {
      setupSkeleton()
      render(<OpenFeatureStatus />)
      expect(screen.getAllByTestId('skeleton')).toHaveLength(2)
    })

    it('renders skeleton stats grid', () => {
      setupSkeleton()
      render(<OpenFeatureStatus />)
      expect(screen.getByTestId('skeleton-stats')).toBeInTheDocument()
    })

    it('renders skeleton list items', () => {
      setupSkeleton()
      render(<OpenFeatureStatus />)
      expect(screen.getByTestId('skeleton-list')).toBeInTheDocument()
    })
  })

  describe('Error state', () => {
    it('renders error icon and message when showEmptyState and error', () => {
      setupErrorState()
      render(<OpenFeatureStatus />)
      expect(screen.getByText('Unable to fetch OpenFeature status')).toBeInTheDocument()
    })
  })

  describe('Not installed state', () => {
    it('renders not-installed message with Flag icon', () => {
      setupEmptyState('not-installed')
      render(<OpenFeatureStatus />)
      expect(screen.getByText('OpenFeature not detected')).toBeInTheDocument()
      expect(screen.getByText('No OpenFeature provider reachable from the connected clusters.')).toBeInTheDocument()
    })
  })

  describe('Healthy state', () => {
    it('renders healthy badge with CheckCircle icon', () => {
      setupHealthyState()
      render(<OpenFeatureStatus />)
      const badges = screen.getAllByText('Healthy')
      const overallBadge = badges.find(b => b.closest('div[class*="bg-green-500/15"]'))
      expect(overallBadge).toBeDefined()
      expect(overallBadge!.closest('div')).toHaveClass('bg-green-500/15')
      expect(overallBadge!.closest('div')).toHaveClass('text-green-400')
    })

    it('renders version freshness indicator', () => {
      setupHealthyState()
      render(<OpenFeatureStatus />)
      expect(screen.getByText(/ago/)).toBeInTheDocument()
    })

    it('renders summary tiles with labels', () => {
      setupHealthyState()
      render(<OpenFeatureStatus />)
      expect(screen.getByText('Providers')).toBeInTheDocument()
      expect(screen.getByText('Flags')).toBeInTheDocument()
      expect(screen.getByText('Evaluations')).toBeInTheDocument()
    })
  })

  describe('Degraded state (demo data)', () => {
    it('renders degraded badge with AlertTriangle icon', () => {
      setup()
      render(<OpenFeatureStatus />)
      const badges = screen.getAllByText('Degraded')
      const overallBadge = badges.find(b => b.closest('div[class*="bg-yellow-500/15"]'))
      expect(overallBadge).toBeDefined()
      expect(overallBadge!.closest('div')).toHaveClass('bg-yellow-500/15')
      expect(overallBadge!.closest('div')).toHaveClass('text-yellow-400')
    })

    it('renders provider rows with names', () => {
      setup()
      render(<OpenFeatureStatus />)
      expect(screen.getAllByText('flagd').length).toBeGreaterThan(0)
      expect(screen.getAllByText('launchdarkly').length).toBeGreaterThan(0)
    })

    it('renders flag rows with keys', () => {
      setup()
      render(<OpenFeatureStatus />)
      expect(screen.getByText('new-checkout-flow')).toBeInTheDocument()
      expect(screen.getByText('homepage-banner-message')).toBeInTheDocument()
      expect(screen.getByText('search-max-results')).toBeInTheDocument()
      expect(screen.getByText('pricing-config')).toBeInTheDocument()
    })

    it('renders provider section header', () => {
      setup()
      render(<OpenFeatureStatus />)
      expect(screen.getByText('Provider Status')).toBeInTheDocument()
    })

    it('renders flags section header', () => {
      setup()
      render(<OpenFeatureStatus />)
      expect(screen.getByText('Feature flags')).toBeInTheDocument()
    })

    it('renders high error rate warning when errorRate > 5%', () => {
      setup({ featureFlags: { total: 10, enabled: 5, disabled: 5, errorRate: 7.5 } })
      render(<OpenFeatureStatus />)
      expect(screen.getByText(/High error rate/)).toBeInTheDocument()
    })

    it('does not render error rate warning when errorRate <= 5%', () => {
      setup({ featureFlags: { total: 10, enabled: 5, disabled: 5, errorRate: 3.0 } })
      render(<OpenFeatureStatus />)
      expect(screen.queryByText(/High error rate/)).not.toBeInTheDocument()
    })
  })

  describe('Provider status colors', () => {
    it('shows green for healthy provider', () => {
      setup({ providers: [{ name: 'test', status: 'healthy', evaluations: 100, cacheHitRate: 90 }] })
      render(<OpenFeatureStatus />)
      const badge = screen.getByText('Healthy').closest('span[class*="bg-green-500/20"]')
      expect(badge).toBeInTheDocument()
      expect(badge).toHaveClass('text-status-success')
    })

    it('shows yellow for degraded provider', () => {
      setup({ providers: [{ name: 'test', status: 'degraded', evaluations: 100, cacheHitRate: 90 }] })
      render(<OpenFeatureStatus />)
      const badges = screen.getAllByText('Degraded')
      const providerBadge = badges.find(b => b.closest('span[class*="bg-yellow-500/20"]'))
      expect(providerBadge).toBeDefined()
      expect(providerBadge!.closest('span')).toHaveClass('text-status-warning')
    })

    it('shows red for unhealthy provider', () => {
      setup({ providers: [{ name: 'test', status: 'unhealthy', evaluations: 100, cacheHitRate: 90 }] })
      render(<OpenFeatureStatus />)
      const badge = screen.getByText('Unhealthy').closest('span[class*="bg-red-500/20"]')
      expect(badge).toBeInTheDocument()
      expect(badge).toHaveClass('text-status-error')
    })
  })

  describe('Empty providers/flags', () => {
    it('shows "No providers found" when providers array is empty', () => {
      setup({ providers: [] })
      render(<OpenFeatureStatus />)
      expect(screen.getByText('No providers found')).toBeInTheDocument()
    })

    it('shows "No feature flags found" when flags array is empty', () => {
      setup({ flags: [] })
      render(<OpenFeatureStatus />)
      expect(screen.getByText('No feature flags found')).toBeInTheDocument()
    })
  })

  describe('Snapshot', () => {
    it('matches snapshot in demo degraded state', () => {
      setup()
      const { asFragment } = render(<OpenFeatureStatus />)
      expect(asFragment()).toMatchSnapshot()
    })

    it('matches snapshot in healthy state', () => {
      setupHealthyState()
      const { asFragment } = render(<OpenFeatureStatus />)
      expect(asFragment()).toMatchSnapshot()
    })

    it('matches snapshot in not-installed state', () => {
      setupEmptyState('not-installed')
      const { asFragment } = render(<OpenFeatureStatus />)
      expect(asFragment()).toMatchSnapshot()
    })
  })
})

export {}
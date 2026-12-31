import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { OpenfgaStatus } from '../index'
import { OPENFGA_DEMO_DATA } from '../demoData'
import type { OpenfgaStatusData } from '../demoData'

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
        'openfgaStatus.healthy': 'Healthy',
        'openfgaStatus.degraded': 'Degraded',
        'openfgaStatus.fetchError': 'Unable to fetch OpenFGA status',
        'openfgaStatus.notInstalled': 'OpenFGA not detected',
        'openfgaStatus.notInstalledHint': 'No OpenFGA server reachable from the connected clusters.',
        'openfgaStatus.sectionEndpoint': 'Endpoint',
        'openfgaStatus.server': 'server',
        'openfgaStatus.sectionLatency': 'Latency (ms)',
        'openfgaStatus.sectionStores': 'Stores',
        'openfgaStatus.noStores': 'No OpenFGA stores found',
        'openfgaStatus.sectionModels': 'Authorization models',
        'openfgaStatus.noModels': 'No authorization models found',
        'openfgaStatus.tuples': 'Tuples',
        'openfgaStatus.stores': 'Stores',
        'openfgaStatus.models': 'Models',
        'openfgaStatus.checkRps': 'Check rps',
      }
      return translations[key] ?? key.split('.').pop() ?? key
    },
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
}))

const mockUseCachedOpenfga = vi.fn()
vi.mock('../../../../hooks/useCachedOpenfga', () => ({
  useCachedOpenfga: () => mockUseCachedOpenfga(),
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

function makeData(overrides: Partial<OpenfgaStatusData> = {}): OpenfgaStatusData {
  return {
    health: 'healthy',
    stores: [
      {
        id: 'store-1',
        name: 'main',
        tupleCount: 17500,
        modelCount: 3,
        status: 'active',
        lastWriteTime: new Date(FIXED_NOW - 5 * 60 * 1000).toISOString(),
      },
      {
        id: 'store-2',
        name: 'internal-tools',
        tupleCount: 5200,
        modelCount: 2,
        status: 'active',
        lastWriteTime: new Date(FIXED_NOW - 30 * 60 * 1000).toISOString(),
      },
      {
        id: 'store-3',
        name: 'sandbox',
        tupleCount: 2300,
        modelCount: 1,
        status: 'paused',
        lastWriteTime: new Date(FIXED_NOW - 2 * 60 * 60 * 1000).toISOString(),
      },
    ],
    models: [
      {
        id: 'model-1',
        storeName: 'main',
        schemaVersion: '1.1',
        typeCount: 7,
        createdAt: new Date(FIXED_NOW - 6 * 60 * 60 * 1000).toISOString(),
      },
      {
        id: 'model-2',
        storeName: 'main',
        schemaVersion: '1.1',
        typeCount: 6,
        createdAt: new Date(FIXED_NOW - 3 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        id: 'model-3',
        storeName: 'main',
        schemaVersion: '1.1',
        typeCount: 4,
        createdAt: new Date(FIXED_NOW - 7 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        id: 'model-4',
        storeName: 'internal-tools',
        schemaVersion: '1.1',
        typeCount: 5,
        createdAt: new Date(FIXED_NOW - 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        id: 'model-5',
        storeName: 'internal-tools',
        schemaVersion: '1.0',
        typeCount: 3,
        createdAt: new Date(FIXED_NOW - 14 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        id: 'model-6',
        storeName: 'sandbox',
        schemaVersion: '1.1',
        typeCount: 2,
        createdAt: new Date(FIXED_NOW - 2 * 60 * 60 * 1000).toISOString(),
      },
    ],
    stats: {
      totalTuples: 25000,
      totalStores: 3,
      totalModels: 6,
      serverVersion: '1.8.3',
      rps: { check: 1450, expand: 82, listObjects: 214 },
      latency: { p50: 4, p95: 18, p99: 42 },
    },
    summary: {
      endpoint: 'openfga.prod.example.org:8080',
      totalTuples: 25000,
      totalStores: 3,
      totalModels: 6,
    },
    lastCheckTime: new Date(FIXED_NOW).toISOString(),
    ...overrides,
  }
}

function setup(overrides: Partial<OpenfgaStatusData> = {}) {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseCachedOpenfga.mockReturnValue({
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

  mockUseCachedOpenfga.mockReturnValue({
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

  mockUseCachedOpenfga.mockReturnValue({
    data: makeData({ health, stores: [], models: [], stats: { totalTuples: 0, totalStores: 0, totalModels: 0, serverVersion: 'unknown', rps: { check: 0, expand: 0, listObjects: 0 }, latency: { p50: 0, p95: 0, p99: 0 } }, summary: { endpoint: '', totalTuples: 0, totalStores: 0, totalModels: 0 } }),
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

  mockUseCachedOpenfga.mockReturnValue({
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

function setupDegradedState() {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FIXED_NOW))

  mockUseCachedOpenfga.mockReturnValue({
    data: makeData({
      health: 'degraded',
      stores: [
        { id: 'store-1', name: 'main', tupleCount: 17500, modelCount: 3, status: 'active', lastWriteTime: new Date(FIXED_NOW - 5 * 60 * 1000).toISOString() },
        { id: 'store-2', name: 'draining-store', tupleCount: 100, modelCount: 1, status: 'draining', lastWriteTime: new Date(FIXED_NOW - 60 * 60 * 1000).toISOString() },
      ],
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

describe('OpenfgaStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('Skeleton loading state', () => {
    it('renders 2 skeleton elements for title and badge', () => {
      setupSkeleton()
      render(<OpenfgaStatus />)
      expect(screen.getAllByTestId('skeleton')).toHaveLength(2)
    })

    it('renders skeleton stats grid', () => {
      setupSkeleton()
      render(<OpenfgaStatus />)
      expect(screen.getByTestId('skeleton-stats')).toBeInTheDocument()
    })

    it('renders skeleton list items', () => {
      setupSkeleton()
      render(<OpenfgaStatus />)
      expect(screen.getByTestId('skeleton-list')).toBeInTheDocument()
    })
  })

  describe('Error state', () => {
    it('renders error icon and message when showEmptyState and error', () => {
      setupErrorState()
      render(<OpenfgaStatus />)
      expect(screen.getByText('Unable to fetch OpenFGA status')).toBeInTheDocument()
    })
  })

  describe('Not installed state', () => {
    it('renders not-installed message with Shield icon', () => {
      setupEmptyState('not-installed')
      render(<OpenfgaStatus />)
      expect(screen.getByText('OpenFGA not detected')).toBeInTheDocument()
      expect(screen.getByText('No OpenFGA server reachable from the connected clusters.')).toBeInTheDocument()
    })
  })

  describe('Healthy state (demo data)', () => {
    it('renders healthy badge with CheckCircle icon', () => {
      setup()
      render(<OpenfgaStatus />)
      const badges = screen.getAllByText('Healthy')
      const overallBadge = badges.find(b => b.closest('div[class*="bg-green-500/15"]'))
      expect(overallBadge).toBeDefined()
      expect(overallBadge!.closest('div')).toHaveClass('bg-green-500/15')
      expect(overallBadge!.closest('div')).toHaveClass('text-green-400')
    })

    it('renders summary tiles with labels', () => {
      setup()
      render(<OpenfgaStatus />)
      expect(screen.getAllByText('Tuples').length).toBeGreaterThan(0)
      expect(screen.getAllByText('Stores').length).toBeGreaterThan(0)
      expect(screen.getAllByText('Models').length).toBeGreaterThan(0)
      expect(screen.getAllByText('Check rps').length).toBeGreaterThan(0)
    })

    it('renders endpoint section with server version', () => {
      setup()
      render(<OpenfgaStatus />)
      expect(screen.getAllByText('Endpoint').length).toBeGreaterThan(0)
      expect(screen.getByText('server:')).toBeInTheDocument()
      expect(screen.getByText('1.8.3')).toBeInTheDocument()
      expect(screen.getByText('openfga.prod.example.org:8080')).toBeInTheDocument()
    })

    it('renders latency percentiles', () => {
      setup()
      render(<OpenfgaStatus />)
      expect(screen.getByText('Latency (ms)')).toBeInTheDocument()
      expect(screen.getByText('p50')).toBeInTheDocument()
      expect(screen.getByText('4')).toBeInTheDocument()
      expect(screen.getByText('p95')).toBeInTheDocument()
      expect(screen.getByText('18')).toBeInTheDocument()
      expect(screen.getByText('p99')).toBeInTheDocument()
      expect(screen.getByText('42')).toBeInTheDocument()
    })

    it('renders stores section with store rows', () => {
      setup()
      render(<OpenfgaStatus />)
      expect(screen.getAllByText('Stores').length).toBeGreaterThan(0)
      expect(screen.getByText('main')).toBeInTheDocument()
      expect(screen.getByText('internal-tools')).toBeInTheDocument()
      expect(screen.getByText('sandbox')).toBeInTheDocument()
    })

    it('renders models section with model rows', () => {
      setup()
      render(<OpenfgaStatus />)
      expect(screen.getAllByText('Authorization models').length).toBeGreaterThan(0)
      expect(screen.getAllByText('v1.1').length).toBeGreaterThan(0)
    })

    it('shows active status badge for active stores', () => {
      setup()
      render(<OpenfgaStatus />)
      const activeBadges = screen.getAllByText('active')
      const storeBadge = activeBadges.find(b => b.closest('span[class*="bg-green-500/20"]'))
      expect(storeBadge).toBeDefined()
      expect(storeBadge!.closest('span')).toHaveClass('text-green-400')
    })

    it('shows yellow badge for paused stores', () => {
      setup()
      render(<OpenfgaStatus />)
      const pausedBadges = screen.getAllByText('paused')
      const storeBadge = pausedBadges.find(b => b.closest('span[class*="bg-yellow-500/20"]'))
      expect(storeBadge).toBeDefined()
      expect(storeBadge!.closest('span')).toHaveClass('text-yellow-400')
    })
  })

  describe('Degraded state', () => {
    it('renders degraded badge with AlertTriangle icon', () => {
      setupDegradedState()
      render(<OpenfgaStatus />)
      const badges = screen.getAllByText('Degraded')
      const overallBadge = badges.find(b => b.closest('div[class*="bg-yellow-500/15"]'))
      expect(overallBadge).toBeDefined()
      expect(overallBadge!.closest('div')).toHaveClass('bg-yellow-500/15')
      expect(overallBadge!.closest('div')).toHaveClass('text-yellow-400')
    })

    it('shows red badge for draining stores', () => {
      setupDegradedState()
      render(<OpenfgaStatus />)
      expect(screen.getByText('draining')).toBeInTheDocument()
      const drainingBadge = screen.getByText('draining').closest('span')
      expect(drainingBadge).toHaveClass('bg-red-500/20')
      expect(drainingBadge).toHaveClass('text-red-400')
    })
  })

  describe('Empty stores/models', () => {
    it('shows "No OpenFGA stores found" when stores array is empty', () => {
      setup({ stores: [] })
      render(<OpenfgaStatus />)
      expect(screen.getByText('No OpenFGA stores found')).toBeInTheDocument()
    })

    it('shows "No authorization models found" when models array is empty', () => {
      setup({ models: [] })
      render(<OpenfgaStatus />)
      expect(screen.getByText('No authorization models found')).toBeInTheDocument()
    })
  })

  describe('Limits displayed items', () => {
    it('limits displayed stores to MAX_STORES_DISPLAYED (5)', () => {
      const manyStores = Array.from({ length: 7 }, (_, i) => ({
        id: `store-${i}`,
        name: `store-${i}`,
        tupleCount: 1000,
        modelCount: 1,
        status: 'active' as const,
        lastWriteTime: new Date(FIXED_NOW).toISOString(),
      }))
      setup({ stores: manyStores })
      render(<OpenfgaStatus />)
      const storeRows = screen.getAllByText(/store-\d+/)
      expect(storeRows.length).toBeLessThanOrEqual(5)
    })

    it('limits displayed models to MAX_MODELS_DISPLAYED (5)', () => {
      const manyModels = Array.from({ length: 7 }, (_, i) => ({
        id: `model-${i}`,
        storeName: 'main',
        schemaVersion: '1.0',
        typeCount: 2,
        createdAt: new Date(FIXED_NOW).toISOString(),
      }))
      setup({ models: manyModels })
      render(<OpenfgaStatus />)
      const modelRows = screen.getAllByText(/v1\.0/)
      expect(modelRows.length).toBeLessThanOrEqual(5)
    })
  })

  describe('Snapshot', () => {
    it('matches snapshot in demo healthy state', () => {
      setup()
      const { asFragment } = render(<OpenfgaStatus />)
      expect(asFragment()).toMatchSnapshot()
    })

    it('matches snapshot in degraded state', () => {
      setupDegradedState()
      const { asFragment } = render(<OpenfgaStatus />)
      expect(asFragment()).toMatchSnapshot()
    })

    it('matches snapshot in not-installed state', () => {
      setupEmptyState('not-installed')
      const { asFragment } = render(<OpenfgaStatus />)
      expect(asFragment()).toMatchSnapshot()
    })
  })
})

export {}
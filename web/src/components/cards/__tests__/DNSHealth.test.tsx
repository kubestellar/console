import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

// Standard mocks
vi.mock('../../../lib/demoMode', () => ({
  isDemoMode: () => true, getDemoMode: () => true, isNetlifyDeployment: false,
  isDemoModeForced: false, canToggleDemoMode: () => true, setDemoMode: vi.fn(),
  toggleDemoMode: vi.fn(), subscribeDemoMode: () => () => {},
  isDemoToken: () => true, hasRealToken: () => false, setDemoToken: vi.fn(),
  isFeatureEnabled: () => true,
}))

const mockUseDemoMode = vi.fn(() => ({ isDemoMode: false, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() }))
vi.mock('../../../hooks/useDemoMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useDemoMode')>()),
  getDemoMode: () => true, default: () => true,
  useDemoMode: () => mockUseDemoMode(),
  hasRealToken: () => false, isDemoModeForced: false, isNetlifyDeployment: false,
  canToggleDemoMode: () => true, isDemoToken: () => true, setDemoToken: vi.fn(),
  setGlobalDemoMode: vi.fn(),
}
))

vi.mock('../../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/analytics')>()),
  emitNavigate: vi.fn(), emitLogin: vi.fn(), emitEvent: vi.fn(), analyticsReady: Promise.resolve(),
  emitAddCardModalOpened: vi.fn(), emitCardExpanded: vi.fn(), emitCardRefreshed: vi.fn(), markErrorReported: vi.fn(),
}
))

vi.mock('../../../hooks/useTokenUsage', () => ({
  useTokenUsage: () => ({ usage: { total: 0, remaining: 0, used: 0 }, isLoading: false }),
  tokenUsageTracker: { getUsage: () => ({ total: 0, remaining: 0, used: 0 }), trackRequest: vi.fn(), getSettings: () => ({ enabled: false }) },
}))

vi.mock('react-i18next', async () => {
  const actual = await vi.importActual<typeof import('react-i18next')>('react-i18next')
  return {
    initReactI18next: { type: '3rdParty', init: () => {} },
    ...actual,
    useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', changeLanguage: vi.fn() } }),
    Trans: ({ children }: { children: React.ReactNode }) => children,
  }
})

const mockUseCardLoadingState = vi.fn()
vi.mock('../CardDataContext', () => ({
  useReportCardDataState: vi.fn(),
  useCardLoadingState: (opts: unknown) => mockUseCardLoadingState(opts),
}))

const mockPods = vi.fn()
vi.mock('../../../hooks/useCachedData', () => ({
  useCachedPods: () => mockPods(),
}))

import { DNSHealth } from '../DNSHealth'

describe('DNSHealth', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUseDemoMode.mockReturnValue({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() })
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: false, hasData: true, isRefreshing: false })
    mockPods.mockReturnValue({ pods: [], isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: Date.now() })
  })

  it('renders without crashing', () => {
    const { container } = render(<DNSHealth />)
    expect(container).toBeTruthy()
  })

  it('calls useCardLoadingState during render', () => {
    render(<DNSHealth />)
    expect(mockUseCardLoadingState).toHaveBeenCalled()
  })

  it('renders skeleton UI when data is loading', () => {
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: true, showEmptyState: false, hasData: false, isRefreshing: false })
    mockPods.mockReturnValue({ pods: [], isLoading: true, isRefreshing: false, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: null })
    const { container } = render(<DNSHealth />)
    // Skeleton renders animate-pulse elements or similar loading indicators
    expect(container.innerHTML.length).toBeGreaterThan(0)
  })

  it('renders correctly in demo mode', () => {
    mockUseDemoMode.mockReturnValue({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() })
    const { container } = render(<DNSHealth />)
    expect(container).toBeTruthy()
  })

  it('renders correctly in non-demo mode', () => {
    mockUseDemoMode.mockReturnValue({ isDemoMode: false, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() })
    const { container } = render(<DNSHealth />)
    expect(container).toBeTruthy()
  })

  it('handles data fetch failure', () => {
    mockPods.mockReturnValue({ pods: [], isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: true, consecutiveFailures: 3, error: 'Network error', lastRefresh: null })
    const { container } = render(<DNSHealth />)
    expect(container).toBeTruthy()
  })

  it('renders during background refresh with cached data', () => {
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: false, hasData: true, isRefreshing: true })
    mockPods.mockReturnValue({ pods: [], isLoading: false, isRefreshing: true, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: Date.now() })
    const { container } = render(<DNSHealth />)
    expect(container).toBeTruthy()
  })

  it('reports demo fallback state', () => {
    mockPods.mockReturnValue({ pods: [], isLoading: false, isRefreshing: false, isDemoFallback: true, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: Date.now() })
    render(<DNSHealth />)
    expect(mockUseCardLoadingState).toHaveBeenCalled()
  })

  it('uses the semantic status tokens for the per-cluster health dot (#25715)', () => {
    // The sibling EtcdStatus card renders its identical per-cluster health
    // dot with bg-status-success/bg-status-error; DNSHealth had drifted to
    // the raw palette classes bg-green-400/bg-red-400, which the Auto-QA
    // color-consistency scan flagged. Pin the semantic tokens so the two
    // cards cannot drift apart again.
    mockPods.mockReturnValue({
      pods: [
        { name: 'coredns-abc', namespace: 'kube-system', cluster: 'cluster-1', status: 'Running' },
        { name: 'coredns-def', namespace: 'kube-system', cluster: 'cluster-2', status: 'CrashLoopBackOff' },
      ],
      isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: Date.now(),
    })
    const { container } = render(<DNSHealth />)
    const dots = container.querySelectorAll('.rounded-full')
    expect(dots.length).toBe(2)
    expect(dots[0].className).toContain('bg-status-success')
    expect(dots[0].className).not.toContain('bg-green-400')
    expect(dots[1].className).toContain('bg-status-error')
    expect(dots[1].className).not.toContain('bg-red-400')
  })


  // Ported from the retired co-located DNSHealth.test.tsx (dual-location
  // migration #26430, batch 3 #26437): the no-DNS-pods empty state text and
  // the happy-path CoreDNS rendering, which this suite did not assert at
  // text level.

  it('renders empty state when no DNS pods found', () => {
    render(<DNSHealth />)
    expect(screen.getByText('dnsHealth.noDnsPods')).toBeInTheDocument()
  })

  it('renders happy-path with CoreDNS pods', () => {
    const pods = [
      {
        name: 'coredns-74d6c4d8b9-abc12',
        namespace: 'kube-system',
        status: 'Running',
        cluster: 'prod',
        labels: {},
        restarts: 0,
        containers: [{ name: 'coredns', image: 'registry.k8s.io/coredns/coredns:v1.10.1' }],
      },
      {
        name: 'coredns-74d6c4d8b9-def34',
        namespace: 'kube-system',
        status: 'Running',
        cluster: 'prod',
        labels: {},
        restarts: 0,
        containers: [{ name: 'coredns', image: 'registry.k8s.io/coredns/coredns:v1.10.1' }],
      },
    ]
    mockPods.mockReturnValue({ pods, isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, error: false, lastRefresh: Date.now() })
    render(<DNSHealth />)
    expect(screen.getByText('prod')).toBeInTheDocument()
    expect(screen.getByText('dnsHealth.readyCount')).toBeInTheDocument()
  })
})

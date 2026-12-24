import React from 'react'
/**
 * Unit tests for ArgoCDApplicationSets card component.
 *
 * Covers: loading skeleton, empty state, live data rendering,
 * stats summary, config.cluster pre-filter, CardData integration,
 * and demo data integration notice.
 *
 * Part of #21100
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import type { ArgoApplicationSet } from '../../hooks/useArgoCD'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    // Namespace-stripping with interpolation: role/title queries match
    // on the short key name, and the grouped view's count/name/status
    // labels keep the suffix forms the assertions key on (the same
    // mock shape ArgoCDApplicationSets.GroupsPanel.test.tsx uses).
    // The card also passes plain-string default values as the second
    // t() argument (empty state, demo notice), so the interpolation
    // arms must only apply to object options.
    t: (key: string, opts?: Record<string, unknown>) => {
      const short = key.split('.').pop() ?? key
      if (opts && typeof opts === 'object') {
        if ('count' in opts) return `${short} count=${opts.count}`
        if ('name' in opts) return `${short} name=${opts.name}`
        if ('status' in opts) return `${short} status=${opts.status}`
      }
      return short
    },
  }),
}))

const mockUseArgoApplicationSets = vi.fn()
const mockUseArgoCDApplications = vi.fn()
const mockDrillToArgoApp = vi.fn()
const mockStartMission = vi.fn()
vi.mock('../../hooks/useArgoCD', () => ({
  useArgoApplicationSets: () => mockUseArgoApplicationSets(),
  useArgoCDApplications: () => mockUseArgoCDApplications(),
}))
vi.mock('../../hooks/useDrillDown', () => ({
  useDrillDownActions: () => ({ drillToArgoApp: mockDrillToArgoApp }),
}))
vi.mock('../../hooks/useMissions', () => ({
  useMissions: () => ({ startMission: mockStartMission }),
}))

const mockUseCardLoadingState = vi.fn()
vi.mock('./CardDataContext', () => ({
  useCardLoadingState: (opts: Record<string, unknown>) => mockUseCardLoadingState(opts),
  useReportCardDataState: () => {},
}))

const mockUseCardData = vi.fn()
vi.mock('../../lib/cards/cardHooks', () => ({
  useCardData: (...args: unknown[]) => mockUseCardData(...args),
  commonComparators: {
    string: () => (a: Record<string, string>, b: Record<string, string>) =>
      (a.name ?? '').localeCompare(b.name ?? ''),
  },
}))

vi.mock('./DynamicCardErrorBoundary', () => ({
  DynamicCardErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

vi.mock('../ui/Skeleton', () => ({
  Skeleton: (props: Record<string, unknown>) => (
    <div data-testid="skeleton" data-variant={props.variant} />
  ),
}))

vi.mock('../ui/StatusBadge', () => ({
  StatusBadge: ({ children }: { children: React.ReactNode }) => (
    <span data-testid="status-badge">{children}</span>
  ),
}))

vi.mock('../ui/ClusterBadge', () => ({
  ClusterBadge: ({ cluster }: { cluster: string }) => (
    <span data-testid="cluster-badge">{cluster}</span>
  ),
}))

vi.mock('../../lib/cards/CardComponents', () => ({
  CardSearchInput: ({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) => (
    <input data-testid="card-search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
  ),
  CardControlsRow: () => <div data-testid="card-controls" />,
  CardPaginationFooter: ({ currentPage, totalPages }: { currentPage: number; totalPages: number }) => (
    <div data-testid="pagination" data-page={currentPage} data-total={totalPages} />
  ),
  CardStatGrid: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div data-testid="card-stat-grid" className={className}>{children}</div>
  ),
}))

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeGroupApp(overrides: Partial<import('../../hooks/useArgoCD').ArgoApplication> = {}) {
  return {
    name: 'frontend-app',
    namespace: 'production',
    cluster: 'prod-cluster',
    syncStatus: 'Synced' as const,
    healthStatus: 'Healthy' as const,
    source: { repoURL: 'https://github.com/org/repo', path: 'charts/app', targetRevision: 'main' },
    lastSynced: '2 minutes ago',
    appSet: 'platform-services',
    ...overrides,
  }
}

function makeAppSet(overrides: Partial<ArgoApplicationSet> = {}): ArgoApplicationSet {
  return {
    name: 'my-appset',
    namespace: 'argocd',
    cluster: 'prod-cluster',
    status: 'Healthy',
    appCount: 3,
    syncPolicy: 'Automated',
    generators: ['cluster'],
    template: 'app-template',
    ...overrides,
  }
}

const defaultCardData = {
  items: [] as ArgoApplicationSet[],
  totalItems: 0,
  currentPage: 1,
  totalPages: 1,
  itemsPerPage: 5,
  goToPage: vi.fn(),
  needsPagination: false,
  setItemsPerPage: vi.fn(),
  filters: {
    search: '',
    setSearch: vi.fn(),
    localClusterFilter: [] as string[],
    toggleClusterFilter: vi.fn(),
    clearClusterFilter: vi.fn(),
    availableClusters: [] as Array<{ name: string }>,
    showClusterFilter: false,
    setShowClusterFilter: vi.fn(),
    clusterFilterRef: { current: null },
  },
  sorting: {
    sortBy: 'status',
    setSortBy: vi.fn(),
    sortDirection: 'asc',
    setSortDirection: vi.fn(),
  },
  containerRef: { current: null },
  containerStyle: {},
}

function setupMocks(opts: {
  appSets?: ArgoApplicationSet[]
  applications?: import('../../hooks/useArgoCD').ArgoApplication[]
  isLoading?: boolean
  isDemoData?: boolean
  showSkeleton?: boolean
  showEmptyState?: boolean
  cardDataItems?: ArgoApplicationSet[]
} = {}) {
  const appSets = opts.appSets ?? []
  mockUseArgoApplicationSets.mockReturnValue({
    applicationSets: appSets,
    isLoading: opts.isLoading ?? false,
    isRefreshing: false,
    isFailed: false,
    consecutiveFailures: 0,
    isDemoData: opts.isDemoData ?? false,
  })
  mockUseArgoCDApplications.mockReturnValue({
    applications: opts.applications ?? [],
    isLoading: false,
    isRefreshing: false,
    isFailed: false,
    consecutiveFailures: 0,
    isDemoData: false,
  })
  mockUseCardLoadingState.mockReturnValue({
    showSkeleton: opts.showSkeleton ?? false,
    showEmptyState: opts.showEmptyState ?? false,
    isRefreshing: false,
    hasData: appSets.length > 0,
  })
  const cardItems = opts.cardDataItems ?? appSets
  mockUseCardData.mockReturnValue({
    ...defaultCardData,
    items: cardItems,
    totalItems: cardItems.length,
    totalPages: Math.max(1, Math.ceil(cardItems.length / 5)),
    needsPagination: cardItems.length > 5,
  })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ArgoCDApplicationSets', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('loading state', () => {
    it('renders skeleton placeholders when showSkeleton is true', async () => {
      setupMocks({ isLoading: true, showSkeleton: true })
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      expect(screen.getAllByTestId('skeleton').length).toBeGreaterThanOrEqual(3)
    })

    it('passes correct args to useCardLoadingState', async () => {
      setupMocks({ isLoading: true, appSets: [] })
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      expect(mockUseCardLoadingState).toHaveBeenCalledWith(
        expect.objectContaining({ isLoading: true, hasAnyData: false }),
      )
    })
  })

  describe('empty state', () => {
    it('renders empty state message when showEmptyState is true', async () => {
      setupMocks({ showEmptyState: true })
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      expect(screen.getByText('noApplicationSets')).toBeInTheDocument()
    })
  })

  describe('live data rendering', () => {
    it('renders application set names and cluster badges', async () => {
      const appSets = [
        makeAppSet({ name: 'fleet-deploy', cluster: 'us-east' }),
        makeAppSet({ name: 'monitoring', cluster: 'eu-west', status: 'Error' }),
      ]
      setupMocks({ appSets, cardDataItems: appSets })
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      expect(screen.getByText('fleet-deploy')).toBeInTheDocument()
      expect(screen.getByText('monitoring')).toBeInTheDocument()
      const badges = screen.getAllByTestId('cluster-badge')
      expect(badges.map(b => b.textContent)).toContain('us-east')
      expect(badges.map(b => b.textContent)).toContain('eu-west')
    })

    it('renders search input', async () => {
      const appSets = [makeAppSet()]
      setupMocks({ appSets, cardDataItems: appSets })
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      expect(screen.getByTestId('card-search')).toBeInTheDocument()
    })

    it('renders stats summary with correct healthy/error counts', async () => {
      const appSets = [
        makeAppSet({ status: 'Healthy', appCount: 5 }),
        makeAppSet({ name: 'b', status: 'Healthy', appCount: 3 }),
        makeAppSet({ name: 'c', status: 'Error', appCount: 1 }),
      ]
      setupMocks({ appSets, cardDataItems: appSets })
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      // stats grid shows healthy: 2, error: 1
      expect(screen.getByText('2')).toBeInTheDocument()
      expect(screen.getByText('1')).toBeInTheDocument()
    })
  })

  describe('config.cluster pre-filter', () => {
    it('passes only matching cluster items to useCardData', async () => {
      const appSets = [
        makeAppSet({ name: 'a', cluster: 'c1' }),
        makeAppSet({ name: 'b', cluster: 'c2' }),
      ]
      setupMocks({ appSets, cardDataItems: appSets })
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets config={{ cluster: 'c1' }} />)
      const firstCallArgs = mockUseCardData.mock.calls[0]
      const preFiltered = firstCallArgs[0] as ArgoApplicationSet[]
      expect(preFiltered).toHaveLength(1)
      expect(preFiltered[0].cluster).toBe('c1')
    })
  })

  describe('demo data notice', () => {
    it('shows demo integration notice when isDemoData is true and no real data', async () => {
      const appSets = [] as ArgoApplicationSet[]
      mockUseArgoApplicationSets.mockReturnValue({
        applicationSets: appSets,
        isLoading: false,
        isRefreshing: false,
        isFailed: false,
        consecutiveFailures: 0,
        isDemoData: true,
      })
      mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: false })
      mockUseCardData.mockReturnValue({ ...defaultCardData, items: appSets, totalItems: 0 })
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      expect(screen.getByText('demoNotice')).toBeInTheDocument()
    })
  })

  describe('CardData integration', () => {
    it('passes correct sort config to useCardData', async () => {
      setupMocks({ appSets: [makeAppSet()] })
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      const config = mockUseCardData.mock.calls[0][1]
      expect(config.sort.defaultField).toBe('status')
      expect(config.sort.comparators).toHaveProperty('status')
      expect(config.sort.comparators).toHaveProperty('name')
    })
  })

  describe('snapshot', () => {
    it('renders without crashing', async () => {
      const appSets = [makeAppSet({ name: 'demo-appset', status: 'Healthy', appCount: 2 })]
      setupMocks({ appSets, cardDataItems: appSets })
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      const { container } = render(<ArgoCDApplicationSets />)
      expect(container.firstChild).toBeTruthy()
    })
  })

  describe('grouped-rollout view (#25986)', () => {
    it('defaults to the flat sets list and toggles into the grouped view', async () => {
      setupMocks({ appSets: [makeAppSet({ name: 'platform-services' })] })
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      // Flat list shows the set row itself
      expect(screen.getByText('platform-services')).toBeInTheDocument()
      expect(screen.queryByTestId('appset-rollout-groups')).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('tab', { name: 'viewGroups' }))
      expect(screen.getByTestId('appset-rollout-groups')).toBeInTheDocument()
    })

    it('groups members by appSet relation with per-group sync health', async () => {
      setupMocks({
        appSets: [makeAppSet({ name: 'platform-services', appCount: 2 })],
        applications: [
          makeGroupApp({ name: 'frontend-app', syncStatus: 'Synced' }),
          makeGroupApp({ name: 'api-gateway', syncStatus: 'OutOfSync' }),
        ],
      })
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      fireEvent.click(screen.getByRole('tab', { name: 'viewGroups' }))
      const groupRow = screen.getByTestId('appset-group-platform-services')
      expect(groupRow).toBeInTheDocument()
      // 1 synced + 1 out-of-sync member -> per-group health reads the counts
      expect(groupRow.textContent).toContain('groupHealthOutOfSync count=1')
    })

    it('drills a member through drillToArgoApp carrying the set context', async () => {
      const app = makeGroupApp({ name: 'frontend-app' })
      setupMocks({
        appSets: [makeAppSet({ name: 'platform-services', status: 'Healthy' })],
        applications: [app],
      })
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      fireEvent.click(screen.getByRole('tab', { name: 'viewGroups' }))
      fireEvent.click(screen.getByRole('button', { name: 'groupToggleAria name=platform-services' }))
      fireEvent.click(screen.getByTitle('groupMemberDrill name=frontend-app'))
      expect(mockDrillToArgoApp).toHaveBeenCalledWith(
        'prod-cluster',
        'production',
        'frontend-app',
        expect.objectContaining({
          appSet: 'platform-services',
          appSetStatus: 'Healthy',
          syncStatus: 'Synced',
        }),
      )
    })

    it('launches a guided mission for a degraded group', async () => {
      setupMocks({
        appSets: [makeAppSet({ name: 'platform-services', status: 'Error' })],
        applications: [makeGroupApp({ name: 'frontend-app', healthStatus: 'Degraded' })],
      })
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      fireEvent.click(screen.getByRole('tab', { name: 'viewGroups' }))
      fireEvent.click(screen.getByRole('button', { name: 'groupMissionAria name=platform-services' }))
      expect(mockStartMission).toHaveBeenCalledTimes(1)
      const params = mockStartMission.mock.calls[0][0]
      expect(params.type).toBe('troubleshoot')
      expect(params.context).toEqual(expect.objectContaining({
        kind: 'ApplicationSet',
        name: 'platform-services',
        degradedCount: 1,
      }))
      expect(params.initialPrompt).toContain('platform-services')
    })

    // Issue #26008: every cluster-supplied field the grouped-rollout mission
    // prompt interpolates must arrive sanitized, so a hostile ApplicationSet
    // or member Application name cannot inject prompt text.
    it('sanitizes cluster-supplied strings interpolated into the mission prompt', async () => {
      const hostileName = 'evil<script>alert("xss")</script>'
      setupMocks({
        appSets: [makeAppSet({ name: hostileName, status: 'Error', namespace: 'ns<with-brackets>' })],
        applications: [
          makeGroupApp({
            appSet: hostileName,
            name: hostileName,
            namespace: 'prod"ns',
            cluster: 'clu&#x27;ster',
            healthStatus: 'Missing',
          }),
        ],
      })
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      fireEvent.click(screen.getByRole('tab', { name: 'viewGroups' }))
      fireEvent.click(screen.getByRole('button', { name: `groupMissionAria name=${hostileName}` }))
      expect(mockStartMission).toHaveBeenCalledTimes(1)
      const prompt: string = mockStartMission.mock.calls[0][0].initialPrompt
      // Angle brackets never survive, raw or escaped...
      expect(prompt).not.toContain('<')
      expect(prompt).not.toContain('>')
      // ...and the hostile payload's quotes are entity-encoded inside the
      // sanitized name (the prompt template's own quoting around
      // "${groupName}" is static text, not cluster-supplied).
      expect(prompt).toContain('evilscriptalert(&quot;xss&quot;)/script')
      // The member line's namespace quote and the set namespace's angle
      // brackets are gone too.
      expect(prompt).not.toContain('prod"ns')
      expect(prompt).not.toContain('ns<with-brackets>')
      expect(prompt).toContain('nswith-brackets')
    })

    // Issue #26014: the view toggle is a WAI-ARIA tablist, so it must be
    // operable by keyboard - arrow keys move between the tabs (selection
    // follows focus), Home/End jump to the ends, and only the selected
    // tab is tab-reachable (roving tabindex).
    it('supports arrow-key and Home/End navigation on the view-toggle tablist', async () => {
      setupMocks({ appSets: [makeAppSet({ name: 'platform-services' })] })
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      const setsTab = screen.getByRole('tab', { name: 'viewSets' })
      const groupsTab = screen.getByRole('tab', { name: 'viewGroups' })
      // Roving tabindex: only the selected tab is tab-reachable
      expect(setsTab).toHaveProperty('tabIndex', 0)
      expect(groupsTab).toHaveProperty('tabIndex', -1)
      // ArrowRight moves selection and focus to the groups tab
      fireEvent.keyDown(setsTab, { key: 'ArrowRight' })
      expect(screen.getByTestId('appset-rollout-groups')).toBeInTheDocument()
      expect(groupsTab).toHaveProperty('tabIndex', 0)
      expect(setsTab).toHaveProperty('tabIndex', -1)
      expect(document.activeElement).toBe(groupsTab)
      // ArrowLeft wraps back to the sets tab
      fireEvent.keyDown(groupsTab, { key: 'ArrowLeft' })
      expect(screen.queryByTestId('appset-rollout-groups')).not.toBeInTheDocument()
      expect(document.activeElement).toBe(setsTab)
      // Home/End jump to the first/last tab
      fireEvent.keyDown(setsTab, { key: 'End' })
      expect(screen.getByTestId('appset-rollout-groups')).toBeInTheDocument()
      expect(document.activeElement).toBe(groupsTab)
      fireEvent.keyDown(groupsTab, { key: 'Home' })
      expect(screen.queryByTestId('appset-rollout-groups')).not.toBeInTheDocument()
      expect(document.activeElement).toBe(setsTab)
    })
  })
})

// ---------------------------------------------------------------------------
// Ported from the retired __tests__ dual-location copy (issue #26435):
// these describes were unique to the losing side of the pair and run
// under this file's existing mock scaffold.
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks()
  // vi.clearAllMocks() wipes the survivor setupMocks() returns, and the mock
  // factories have no module-scope default (unlike the loser's), so tests that
  // don't configure the hooks themselves must see an empty set list - not
  // undefined, which crashes the component's applicationSets destructure.
  mockUseArgoApplicationSets.mockReturnValue({
    applicationSets: [],
    isLoading: false,
    isRefreshing: false,
    isFailed: false,
    consecutiveFailures: 0,
    isDemoData: false,
  })
  mockUseArgoCDApplications.mockReturnValue({
    applications: [],
    isLoading: false,
    isRefreshing: false,
    isFailed: false,
    consecutiveFailures: 0,
    isDemoData: false,
  })
  // The component renders rows from useCardData's items, not the raw hook list:
  // default the mock to a passthrough of its first argument so every ported
  // test's hook-level data reaches the rendered list.
  mockUseCardData.mockImplementation((...args: unknown[]) => {
    const items = (args[0] as unknown[]) ?? []
    return {
      items,
      totalItems: items.length,
      currentPage: 1,
      totalPages: 1,
      itemsPerPage: 10,
      goToPage: vi.fn(),
      needsPagination: false,
      setItemsPerPage: vi.fn(),
      filters: { search: '', setSearch: vi.fn(), localClusterFilter: [], toggleClusterFilter: vi.fn(), clearClusterFilter: vi.fn(), availableClusters: [], showClusterFilter: false, setShowClusterFilter: vi.fn(), clusterFilterRef: { current: null } },
      sorting: { sortBy: 'name', setSortBy: vi.fn(), sortDirection: 'asc', setSortDirection: vi.fn() },
      containerRef: { current: null },
      containerStyle: {},
    }
  })
  mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: false })
})
const makeAppSetPorted = (overrides = {}) => ({
  name: 'my-appset',
  namespace: 'argocd',
  cluster: 'cluster-1',
  status: 'Healthy',
  appCount: 3,
  syncPolicy: 'Automated',
  generators: ['List'],
  template: 'my-template',
  ...overrides,
})
describe('AppSet list', () => {
    it('renders appset name', async () => {

      mockUseArgoApplicationSets.mockReturnValue({
        applicationSets: [makeAppSetPorted()],
        isLoading: false, isRefreshing: false, isFailed: false, consecutiveFailures: 0, isDemoData: false,
      } as never)
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      expect(screen.getByText('my-appset')).toBeTruthy()
    })

    it('renders app count badge', async () => {

      mockUseArgoApplicationSets.mockReturnValue({
        applicationSets: [makeAppSetPorted({ appCount: 5 })],
        isLoading: false, isRefreshing: false, isFailed: false, consecutiveFailures: 0, isDemoData: false,
      } as never)
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      expect(screen.getByText('5 apps')).toBeTruthy()
    })

    it('renders sync policy badge', async () => {

      mockUseArgoApplicationSets.mockReturnValue({
        applicationSets: [makeAppSetPorted({ syncPolicy: 'Automated' })],
        isLoading: false, isRefreshing: false, isFailed: false, consecutiveFailures: 0, isDemoData: false,
      } as never)
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      expect(screen.getByText('Automated')).toBeTruthy()
    })

    it('renders template line when template exists', async () => {

      mockUseArgoApplicationSets.mockReturnValue({
        applicationSets: [makeAppSetPorted({ template: 'my-template' })],
        isLoading: false, isRefreshing: false, isFailed: false, consecutiveFailures: 0, isDemoData: false,
      } as never)
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      expect(screen.getByText('my-template')).toBeTruthy()
    })

    it('hides demo notice when demo data is rendered', async () => {

      mockUseArgoApplicationSets.mockReturnValue({
        applicationSets: [makeAppSetPorted()],
        isLoading: false, isRefreshing: false, isFailed: false, consecutiveFailures: 0, isDemoData: true,
      } as never)
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      expect(screen.queryByText('ArgoCD ApplicationSet Integration')).toBeNull()
    })
  })
describe('Config filtering', () => {
    it('filters by config.cluster when provided', async () => {

      mockUseArgoApplicationSets.mockReturnValue({
        applicationSets: [
          makeAppSetPorted({ cluster: 'cluster-1' }),
          makeAppSetPorted({ name: 'other', cluster: 'cluster-2' }),
        ],
        isLoading: false, isRefreshing: false, isFailed: false, consecutiveFailures: 0, isDemoData: false,
      } as never)
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets config={{ cluster: 'cluster-1' }} />)
      expect(screen.getByText('my-appset')).toBeTruthy()
      expect(screen.queryByText('other')).toBeNull()
    })
  })
describe('Empty state', () => {
    it('shows no ApplicationSets message', async () => {

      mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: true } as never)
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      // The survivor's t() mock ignores the plain-string fallback and returns
      // the stripped key, unlike the loser's fallback-echoing mock.
      expect(screen.getByText('noApplicationSets')).toBeTruthy()
    })
  })
describe('Skeleton', () => {
    it('renders skeletons during loading', async () => {

      mockUseCardLoadingState.mockReturnValue({ showSkeleton: true, showEmptyState: false } as never)
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      expect(screen.getAllByTestId('skeleton').length).toBeGreaterThan(0)
    })
  })
describe('Stats row', () => {
    it('renders healthy, progressing, error counts', async () => {

      mockUseArgoApplicationSets.mockReturnValue({
        applicationSets: [
          makeAppSetPorted({ status: 'Healthy' }),
          makeAppSetPorted({ name: 'prog', status: 'Progressing' }),
          makeAppSetPorted({ name: 'err', status: 'Error' }),
        ],
        isLoading: false,
        isRefreshing: false,
        isFailed: false,
        consecutiveFailures: 0,
        isDemoData: false,
      } as never)
      const { ArgoCDApplicationSets } = await import('./ArgoCDApplicationSets')
      render(<ArgoCDApplicationSets />)
      expect(screen.getAllByText('Healthy').length).toBeGreaterThan(0)
      expect(screen.getAllByText('Progressing').length).toBeGreaterThan(0)
      expect(screen.getAllByText('Error').length).toBeGreaterThan(0)
    })
  })

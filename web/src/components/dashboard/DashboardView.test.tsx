import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/analytics')>()),
  emitDashboardLoaded: vi.fn(),
}))

vi.mock('./DashboardState', () => ({
  useDashboardState: () => ({
    isLoading: false,
    localCards: [{ id: '1' }, { id: '2' }, { id: '3' }],
    activeNudge: null,
    autoRefresh: false,
    clusters: [],
    clustersError: null,
    currentCardTypes: [],
    dismissNudge: vi.fn(),
    getStatValue: vi.fn(() => ({ value: 0 })),
    handleAddRecommendedCard: vi.fn(),
    handleNudgeAction: vi.fn(),
    handleOpenDashboardCatalog: vi.fn(),
    handleRunHealthCheck: vi.fn(),
    isClustersLoading: false,
    isFetching: false,
    lastUpdated: null,
    navigate: vi.fn(),
    openAddCardModal: vi.fn(),
    openMissionSidebar: vi.fn(),
    setAutoRefresh: vi.fn(),
    triggerRefresh: vi.fn(),
    activeDragData: null,
    activeId: null,
    collisionDetection: vi.fn(),
    dashboard: null,
    dashboards: [],
    handleAddSingleCard: vi.fn(),
    handleConfigureCard: vi.fn(),
    handleCreateDashboard: vi.fn(),
    handleDragCancel: vi.fn(),
    handleDragEnd: vi.fn(),
    handleDragOver: vi.fn(),
    handleDragStart: vi.fn(),
    handleGridKeyDown: vi.fn(),
    handleHeightChange: vi.fn(),
    handleInsertAfter: vi.fn(),
    handleRegisterExpandTrigger: vi.fn(),
    handleRemoveCard: vi.fn(),
    handleWidthChange: vi.fn(),
    isCustomized: false,
    isDragging: false,
    isRefreshing: false,
    registerCardRef: vi.fn(),
    sensors: [],
    showDragHint: false,
  }),
}))

import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { DashboardView } from './DashboardView'
import { emitDashboardLoaded } from '../../lib/analytics'

describe('DashboardView Component', () => {
  beforeEach(() => {
    vi.mocked(emitDashboardLoaded).mockClear()
  })

  it('exports DashboardView component', () => {
    expect(DashboardView).toBeDefined()
    expect(typeof DashboardView).toBe('function')
  })

  it('emits ksc_dashboard_loaded once per settled dashboard render', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <DashboardView />
      </MemoryRouter>,
    )
    // One event for the settled render: dashboard_id main (pathToDashboardId
    // of '/'), the rendered card count, not custom.
    expect(emitDashboardLoaded).toHaveBeenCalledTimes(1)
    expect(emitDashboardLoaded).toHaveBeenCalledWith('main', 3, false)
  })

  it('does not re-emit on re-renders of the same dashboard', () => {
    const { rerender } = render(
      <MemoryRouter initialEntries={['/']}>
        <DashboardView />
      </MemoryRouter>,
    )
    rerender(
      <MemoryRouter initialEntries={['/']}>
        <DashboardView />
      </MemoryRouter>,
    )
    expect(emitDashboardLoaded).toHaveBeenCalledTimes(1)
  })
})

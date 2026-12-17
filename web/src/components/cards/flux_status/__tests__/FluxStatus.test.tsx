import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import React from 'react'

const mockUseFluxStatus = vi.fn()
const mockDrillToKustomization = vi.fn()
const mockDrillToHelm = vi.fn()
const mockDrillToDrift = vi.fn()
const mockStartMission = vi.fn()
const emitGitOpsMissionLaunchedMock = vi.hoisted(() => vi.fn())

vi.mock('../../../../hooks/useMissions', () => ({
  useMissions: () => ({ startMission: mockStartMission }),
}))

vi.mock('../../../../lib/analytics', () => ({
  emitGitOpsMissionLaunched: emitGitOpsMissionLaunchedMock,
}))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

vi.mock('../../../../hooks/useDrillDown', () => ({
  useDrillDownActions: () => ({
    drillToKustomization: mockDrillToKustomization,
    drillToHelm: mockDrillToHelm,
    drillToDrift: mockDrillToDrift,
  }),
}))

vi.mock('../useFluxStatus', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../useFluxStatus')>()
  return {
    ...actual,
    useFluxStatus: () => mockUseFluxStatus(),
  }
})

vi.mock('../../../ui/Skeleton', () => ({
  Skeleton: () => <div data-testid="skeleton" />,
  SkeletonList: () => <div data-testid="skeleton-list" />,
  SkeletonStats: () => <div data-testid="skeleton-stats" />,
  SkeletonCardWithRefresh: () => <div data-testid="skeleton-card-with-refresh" />,
}))

vi.mock('../../../../lib/cards/CardComponents', () => ({
  MetricTile: ({ label, value }: { label: string; value: number | string }) => (
    <div data-testid="metric-tile">
      <span>{label}</span>: <span>{value}</span>
    </div>
  ),
}))

import { FluxStatus } from '../index'
import { FLUX_DEMO_DATA } from '../demoData'
import { __testables, type UseFluxStatusResult } from '../useFluxStatus'
import type { FluxResourceStatus } from '../demoData'

const syncedSource: FluxResourceStatus = {
  kind: 'GitRepository',
  name: 'flux-system',
  namespace: 'flux-system',
  cluster: 'dev',
  ready: true,
}

const syncedKustomization: FluxResourceStatus = {
  kind: 'Kustomization',
  name: 'apps',
  namespace: 'flux-system',
  cluster: 'dev',
  ready: true,
  revision: 'main@sha1:abc123',
}

const syncedHelmRelease: FluxResourceStatus = {
  kind: 'HelmRelease',
  name: 'ingress-nginx',
  namespace: 'ingress-nginx',
  cluster: 'dev',
  ready: true,
  revision: 'ingress-nginx-4.10.0',
}

const HEALTHY_DATA = __testables.buildFluxStatus(
  [syncedSource],
  [syncedKustomization],
  [syncedHelmRelease],
)

function setup(overrides?: Partial<UseFluxStatusResult>) {
  mockUseFluxStatus.mockReturnValue({
    data: HEALTHY_DATA,
    error: false,
    consecutiveFailures: 0,
    showSkeleton: false,
    showEmptyState: false,
    isDemoData: false,
    ...overrides,
  })
}

describe('FluxStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders skeleton when showSkeleton is true', () => {
    setup({ showSkeleton: true })
    render(<FluxStatus />)

    expect(screen.getByTestId('skeleton-stats')).toBeTruthy()
    expect(screen.getByTestId('skeleton-list')).toBeTruthy()
  })

  it('renders fetch error when error and showEmptyState are true', () => {
    setup({ error: true, showEmptyState: true })
    render(<FluxStatus />)

    expect(screen.getByText('fluxStatus.fetchError')).toBeTruthy()
  })

  it('renders not-installed state when health is not-installed', () => {
    setup({
      data: __testables.buildFluxStatus([], [], []),
    })
    render(<FluxStatus />)

    expect(screen.getByText('fluxStatus.notInstalled')).toBeTruthy()
    expect(screen.getByText('fluxStatus.notInstalledHint')).toBeTruthy()
  })

  it('renders healthy live data with kustomization synced', () => {
    setup()
    render(<FluxStatus />)

    expect(screen.getByText('fluxStatus.healthy')).toBeTruthy()
    expect(screen.getByText('fluxStatus.kustomizations')).toBeTruthy()
    expect(screen.getByText('fluxStatus.sectionKustomizations')).toBeTruthy()
    expect(screen.getByText('apps')).toBeTruthy()
  })

  it('renders degraded state when kustomization sync failed', () => {
    setup({ data: FLUX_DEMO_DATA })
    render(<FluxStatus />)

    expect(screen.getByText('fluxStatus.degraded')).toBeTruthy()
    expect(screen.getByText('monitoring')).toBeTruthy()
  })

  it('renders demo badge when isDemoData is true', () => {
    setup({ data: FLUX_DEMO_DATA, isDemoData: true })
    render(<FluxStatus />)

    expect(screen.getByText('fluxStatus.demo')).toBeTruthy()
  })

  it('renders a kind chip per source item since the Sources section mixes kinds (#25272)', () => {
    setup({ data: FLUX_DEMO_DATA })
    render(<FluxStatus />)

    expect(screen.getAllByText('GitRepository').length).toBeGreaterThan(0)
    expect(screen.getAllByText('HelmRepository').length).toBeGreaterThan(0)
    expect(screen.getAllByText('OCIRepository').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Bucket').length).toBeGreaterThan(0)
  })

  // ---- GitOps RFC Track 3 deep links (#25379) ----

  describe('deep-link navigation', () => {
    /** The clickable row (role="button") that contains the given resource name. */
    const rowFor = (name: string) =>
      screen.getByText(name).closest('[role="button"]') as HTMLElement

    it('calls drillToKustomization with controller context when clicking a Kustomization row', async () => {
      setup({ data: FLUX_DEMO_DATA })
      render(<FluxStatus />)

      await userEvent.click(rowFor('monitoring'))

      expect(mockDrillToKustomization).toHaveBeenCalledWith('prod-us-central', 'flux-system', 'monitoring', {
        kustomization: 'monitoring',
        status: 'ReconciliationFailed',
        lastAppliedRevision: 'main@sha1:6c8d2f1',
      })
    })

    it('calls drillToKustomization with Ready status for a synced Kustomization', async () => {
      setup()
      render(<FluxStatus />)

      await userEvent.click(rowFor('apps'))

      expect(mockDrillToKustomization).toHaveBeenCalledWith('dev', 'flux-system', 'apps', {
        kustomization: 'apps',
        status: 'Ready',
        lastAppliedRevision: 'main@sha1:abc123',
      })
    })

    it('calls drillToKustomization when activating a Kustomization row with the keyboard', async () => {
      setup()
      render(<FluxStatus />)

      rowFor('apps').focus()
      await userEvent.keyboard('{Enter}')

      expect(mockDrillToKustomization).toHaveBeenCalledTimes(1)
    })

    it('calls drillToHelm with controller context when clicking a HelmRelease row', async () => {
      setup({ data: FLUX_DEMO_DATA })
      render(<FluxStatus />)

      await userEvent.click(rowFor('kube-prometheus-stack'))

      expect(mockDrillToHelm).toHaveBeenCalledWith('prod-us-central', 'monitoring', 'kube-prometheus-stack', {
        status: 'UpgradeFailed',
        revision: 'kube-prometheus-stack-57.0.2',
      })
    })

    it('calls drillToHelm with deployed status for a ready HelmRelease', async () => {
      setup()
      render(<FluxStatus />)

      await userEvent.click(rowFor('ingress-nginx'))

      expect(mockDrillToHelm).toHaveBeenCalledWith('dev', 'ingress-nginx', 'ingress-nginx', {
        status: 'deployed',
        revision: 'ingress-nginx-4.10.0',
      })
    })

    it('calls drillToDrift with resource context when clicking the drift icon', async () => {
      setup({ data: FLUX_DEMO_DATA })
      render(<FluxStatus />)

      const driftButton = rowFor('monitoring').querySelector('button[aria-label="fluxStatus.driftAnalysis"]')
      expect(driftButton).not.toBeNull()
      await userEvent.click(driftButton!)

      expect(mockDrillToDrift).toHaveBeenCalledWith('prod-us-central', {
        namespace: 'flux-system',
        resource: 'monitoring',
        status: 'ReconciliationFailed',
      })
    })

    it('calls drillToDrift with synced status for a ready resource', async () => {
      setup()
      render(<FluxStatus />)

      const driftButton = rowFor('apps').querySelector('button[aria-label="fluxStatus.driftAnalysis"]')
      expect(driftButton).not.toBeNull()
      await userEvent.click(driftButton!)

      expect(mockDrillToDrift).toHaveBeenCalledWith('dev', {
        namespace: 'flux-system',
        resource: 'apps',
        status: 'synced',
      })
    })

    it('does not open the troubleshooting drill-down when clicking the drift icon', async () => {
      setup({ data: FLUX_DEMO_DATA })
      render(<FluxStatus />)

      const driftButton = rowFor('monitoring').querySelector('button[aria-label="fluxStatus.driftAnalysis"]')
      await userEvent.click(driftButton!)

      expect(mockDrillToKustomization).not.toHaveBeenCalled()
      expect(mockDrillToHelm).not.toHaveBeenCalled()
    })

    it('does not drill when clicking a Source row', async () => {
      setup({ data: FLUX_DEMO_DATA })
      render(<FluxStatus />)

      const sourceRow = screen.getByText('flux-system').closest('div.rounded-md') as HTMLElement
      expect(sourceRow).not.toBeNull()
      await userEvent.click(sourceRow)

      expect(mockDrillToKustomization).not.toHaveBeenCalled()
      expect(mockDrillToHelm).not.toHaveBeenCalled()
      expect(mockDrillToDrift).not.toHaveBeenCalled()
    })
  })

  // ── Guided missions (GitOps RFC Track 3, issue #25987) ──────────

  it('shows a guided-mission button only on degraded rows', () => {
    const degradedKustomization: FluxResourceStatus = {
      kind: 'Kustomization',
      name: 'blocked-app',
      namespace: 'flux-system',
      cluster: 'dev',
      ready: false,
      reason: 'HealthCheck failed',
    }
    setup({
      data: __testables.buildFluxStatus([syncedSource], [syncedKustomization, degradedKustomization], []),
    })
    render(<FluxStatus />)

    const buttons = screen.getAllByText('fluxStatus.guidedMission')
    expect(buttons.length).toBe(1)
  })

  it('launches a blocked-reconciliation mission from a degraded Kustomization row', async () => {
    const degradedKustomization: FluxResourceStatus = {
      kind: 'Kustomization',
      name: 'blocked-app',
      namespace: 'flux-system',
      cluster: 'dev',
      ready: false,
      reason: 'HealthCheck failed',
      revision: 'main@sha1:abc',
    }
    setup({ data: __testables.buildFluxStatus([], [degradedKustomization], []) })
    render(<FluxStatus />)

    await userEvent.click(screen.getByRole('button', { name: 'fluxStatus.guidedMissionAria' }))

    expect(mockStartMission).toHaveBeenCalledTimes(1)
    const params = mockStartMission.mock.calls[0][0]
    expect(params.title).toBe('GitOps blocked reconciliation')
    expect(params.type).toBe('troubleshoot')
    expect(params.cluster).toBe('dev')
    expect(params.initialPrompt).toContain('blocked reconciliation')
    expect(params.initialPrompt).toContain('HealthCheck failed')
    expect(params.initialPrompt).toContain('Do not change any cluster state')
    expect(params.context.gitopsFamily).toBe('blocked-reconciliation')
    expect(emitGitOpsMissionLaunchedMock).toHaveBeenCalledWith('Kustomization', 'blocked-reconciliation')
  })

  it('launches a dependency-failure mission from a degraded Source row', async () => {
    const degradedSource: FluxResourceStatus = {
      kind: 'GitRepository',
      name: 'broken-repo',
      namespace: 'flux-system',
      cluster: 'dev',
      ready: false,
      reason: 'artifact fetch failed',
    }
    setup({ data: __testables.buildFluxStatus([degradedSource], [], []) })
    render(<FluxStatus />)

    await userEvent.click(screen.getByRole('button', { name: 'fluxStatus.guidedMissionAria' }))

    expect(mockStartMission).toHaveBeenCalledTimes(1)
    const params = mockStartMission.mock.calls[0][0]
    expect(params.title).toBe('GitOps dependency failure')
    expect(params.initialPrompt).toContain('upstream dependency')
    expect(params.context.gitopsFamily).toBe('dependency-failure')
    expect(emitGitOpsMissionLaunchedMock).toHaveBeenCalledWith('GitRepository', 'dependency-failure')
  })

  it('renders no guided-mission buttons when everything is ready', () => {
    setup()
    render(<FluxStatus />)

    expect(screen.queryByText('fluxStatus.guidedMission')).toBeNull()
    expect(mockStartMission).not.toHaveBeenCalled()
  })
})

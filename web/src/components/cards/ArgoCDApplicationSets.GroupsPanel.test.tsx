import React from 'react'
/**
 * Unit tests for the grouped-rollout view (GroupsPanel) of the ArgoCDApplicationSets card
 * (GitOps RFC Track 3, issue #25986).
 *
 * Covers: group derivation (app-to-set join through the appSet relation,
 * per-group sync health, orphan Applications, set-without-members fallback,
 * worst-first ordering), group rendering (expand/collapse, member drill
 * callback, guided-mission launcher visibility), and the card wiring
 * (view toggle, drill carrying the grouped-rollout context).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import type { ArgoApplication, ArgoApplicationSet } from '../../hooks/useArgoCD'
import { ArgoCDApplicationSetsGroups } from './ArgoCDApplicationSets.GroupsPanel'
import { deriveAppSetRolloutGroups } from './ArgoCDApplicationSets.GroupsPanel.helpers'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    // The same namespace-stripping mock the card's own suite uses
    // (t('ns.key') -> 'key'), so role/title queries match on the
    // short name; interpolated opts keep the suffix forms the panel's
    // assertions key on.
    t: (key: string, opts?: Record<string, unknown>) => {
      const short = key.split('.').pop() ?? key
      if (opts && 'count' in opts) return `${short} count=${opts.count}`
      if (opts && 'name' in opts) return `${short} name=${opts.name}`
      if (opts && 'status' in opts) return `${short} status=${opts.status}`
      return short
    },
  }),
}))

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeAppSet(overrides: Partial<ArgoApplicationSet> = {}): ArgoApplicationSet {
  return {
    name: 'platform-services',
    namespace: 'argocd',
    cluster: 'prod-cluster',
    status: 'Healthy',
    appCount: 2,
    syncPolicy: 'Automated',
    generators: ['clusters'],
    template: '{{name}}-platform',
    ...overrides,
  }
}

function makeApp(overrides: Partial<ArgoApplication> = {}): ArgoApplication {
  return {
    name: 'frontend-app',
    namespace: 'production',
    cluster: 'prod-cluster',
    syncStatus: 'Synced',
    healthStatus: 'Healthy',
    source: { repoURL: 'https://github.com/org/repo', path: 'charts/app', targetRevision: 'main' },
    lastSynced: '2 minutes ago',
    appSet: 'platform-services',
    ...overrides,
  }
}

// ---------------------------------------------------------------------------
// deriveAppSetRolloutGroups
// ---------------------------------------------------------------------------

describe('deriveAppSetRolloutGroups', () => {
  it('joins Applications to their set through the appSet relation', () => {
    const groups = deriveAppSetRolloutGroups(
      [makeAppSet()],
      [makeApp({ name: 'a' }), makeApp({ name: 'b', syncStatus: 'OutOfSync' })],
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].name).toBe('platform-services')
    expect(groups[0].apps).toHaveLength(2)
    expect(groups[0].synced).toBe(1)
    expect(groups[0].outOfSync).toBe(1)
    expect(groups[0].degraded).toBe(0)
  })

  it('counts degraded members (health not Healthy/Progressing)', () => {
    const groups = deriveAppSetRolloutGroups(
      [makeAppSet()],
      [
        makeApp({ name: 'ok' }),
        makeApp({ name: 'degraded', healthStatus: 'Degraded' }),
        makeApp({ name: 'missing', healthStatus: 'Missing', syncStatus: 'OutOfSync' }),
      ],
    )
    expect(groups[0].degraded).toBe(2)
    expect(groups[0].outOfSync).toBe(1)
  })

  it('groups orphan Applications whose set row is absent (RBAC scoping)', () => {
    const groups = deriveAppSetRolloutGroups(
      [],
      [makeApp({ appSet: 'unlisted-set' })],
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].name).toBe('unlisted-set')
    expect(groups[0].sets).toHaveLength(0)
    expect(groups[0].apps).toHaveLength(1)
  })

  it('still groups a set that reports no member Applications', () => {
    const groups = deriveAppSetRolloutGroups(
      [makeAppSet({ name: 'generating', status: 'Progressing', appCount: 0 })],
      [],
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].apps).toHaveLength(0)
    expect(groups[0].sets[0].status).toBe('Progressing')
  })

  it('merges set rows across clusters into one group', () => {
    const groups = deriveAppSetRolloutGroups(
      [
        makeAppSet({ cluster: 'c1' }),
        makeAppSet({ cluster: 'c2' }),
      ],
      [],
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].sets).toHaveLength(2)
  })

  it('sorts degraded groups first, then alphabetically', () => {
    const groups = deriveAppSetRolloutGroups(
      [
        makeAppSet({ name: 'aaa-healthy' }),
        makeAppSet({ name: 'zzz-healthy' }),
        makeAppSet({ name: 'mmm-error', status: 'Error' }),
      ],
      [makeApp({ appSet: 'aaa-healthy' })],
    )
    expect(groups.map(g => g.name)).toEqual(['mmm-error', 'aaa-healthy', 'zzz-healthy'])
  })

  it('ignores Applications without an appSet relation', () => {
    const groups = deriveAppSetRolloutGroups(
      [makeAppSet()],
      [makeApp({ appSet: undefined, name: 'handmade' })],
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].apps).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// ArgoCDApplicationSetsGroups component
// ---------------------------------------------------------------------------

describe('ArgoCDApplicationSetsGroups', () => {
  const onDrillApp = vi.fn()
  const onLaunchMission = vi.fn()

  function renderGroups(groups: ReturnType<typeof deriveAppSetRolloutGroups>) {
    return render(
      <ArgoCDApplicationSetsGroups
        groups={groups}
        onDrillApp={onDrillApp}
        onLaunchMission={onLaunchMission}
      />,
    )
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders one row per group with the group name', () => {
    renderGroups(deriveAppSetRolloutGroups(
      [makeAppSet({ name: 'alpha' }), makeAppSet({ name: 'beta' })],
      [],
    ))
    expect(screen.getByTestId('appset-group-alpha')).toBeInTheDocument()
    expect(screen.getByTestId('appset-group-beta')).toBeInTheDocument()
  })

  it('shows member Applications after expanding the group', () => {
    renderGroups(deriveAppSetRolloutGroups(
      [makeAppSet()],
      [makeApp({ name: 'frontend-app' })],
    ))
    expect(screen.queryByTestId('appset-group-members-platform-services')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'groupToggleAria name=platform-services' }))
    expect(screen.getByTestId('appset-group-members-platform-services')).toBeInTheDocument()
    expect(screen.getByText('frontend-app')).toBeInTheDocument()
  })

  it('expands via keyboard (Enter)', () => {
    renderGroups(deriveAppSetRolloutGroups(
      [makeAppSet()],
      [makeApp({ name: 'frontend-app' })],
    ))
    const row = screen.getByRole('button', { name: 'groupToggleAria name=platform-services' })
    fireEvent.keyDown(row, { key: 'Enter' })
    expect(screen.getByTestId('appset-group-members-platform-services')).toBeInTheDocument()
  })

  it('collapses an expanded group on a second click', () => {
    renderGroups(deriveAppSetRolloutGroups(
      [makeAppSet()],
      [makeApp({ name: 'frontend-app' })],
    ))
    const row = screen.getByRole('button', { name: 'groupToggleAria name=platform-services' })
    fireEvent.click(row)
    fireEvent.click(row)
    expect(screen.queryByTestId('appset-group-members-platform-services')).not.toBeInTheDocument()
  })

  it('drills a member with the group name as context', () => {
    const app = makeApp({ name: 'frontend-app' })
    renderGroups(deriveAppSetRolloutGroups([makeAppSet()], [app]))
    fireEvent.click(screen.getByRole('button', { name: 'groupToggleAria name=platform-services' }))
    fireEvent.click(screen.getByTitle('groupMemberDrill name=frontend-app'))
    expect(onDrillApp).toHaveBeenCalledWith(app, 'platform-services')
  })

  it('offers the guided-mission launcher only for degraded groups', () => {
    const healthyGroups = deriveAppSetRolloutGroups(
      [makeAppSet({ name: 'healthy-set' })],
      [makeApp({ appSet: 'healthy-set' })],
    )
    const { rerender } = renderGroups(healthyGroups)
    expect(screen.queryByRole('button', { name: 'groupMissionAria name=healthy-set' })).not.toBeInTheDocument()

    const degradedGroups = deriveAppSetRolloutGroups(
      [makeAppSet({ name: 'degraded-set', status: 'Error' })],
      [makeApp({ appSet: 'degraded-set', healthStatus: 'Degraded' })],
    )
    rerender(
      <ArgoCDApplicationSetsGroups
        groups={degradedGroups}
        onDrillApp={onDrillApp}
        onLaunchMission={onLaunchMission}
      />,
    )
    const launch = screen.getByRole('button', { name: 'groupMissionAria name=degraded-set' })
    fireEvent.click(launch)
    expect(onLaunchMission).toHaveBeenCalledTimes(1)
    expect(onLaunchMission.mock.calls[0][0].name).toBe('degraded-set')
  })

  it('shows the no-members placeholder for a set with no reported Applications', () => {
    renderGroups(deriveAppSetRolloutGroups([makeAppSet()], []))
    fireEvent.click(screen.getByRole('button', { name: 'groupToggleAria name=platform-services' }))
    expect(screen.getByText('groupNoMembers')).toBeInTheDocument()
  })
})

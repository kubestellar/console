import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { createEvent, fireEvent, render, screen } from '@testing-library/react'

vi.mock('../../../../lib/demoMode', () => ({
  isDemoMode: () => true, getDemoMode: () => true, isNetlifyDeployment: false,
  isDemoModeForced: false, canToggleDemoMode: () => true, setDemoMode: vi.fn(),
  toggleDemoMode: vi.fn(), subscribeDemoMode: () => () => {},
  isDemoToken: () => true, hasRealToken: () => false, setDemoToken: vi.fn(),
  isFeatureEnabled: () => true,
}))

vi.mock('../../../../hooks/useDemoMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../hooks/useDemoMode')>()),
  getDemoMode: () => true, default: () => true,
  useDemoMode: () => ({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() }),
  hasRealToken: () => false, isDemoModeForced: false, isNetlifyDeployment: false,
  canToggleDemoMode: () => true, isDemoToken: () => true, setDemoToken: vi.fn(),
  setGlobalDemoMode: vi.fn(),
}))

vi.mock('../../../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../lib/analytics')>()),
  emitNavigate: vi.fn(), emitLogin: vi.fn(), emitEvent: vi.fn(), analyticsReady: Promise.resolve(),
  emitAddCardModalOpened: vi.fn(), emitCardExpanded: vi.fn(), emitCardRefreshed: vi.fn(),
}
))

vi.mock('../../../../hooks/useTokenUsage', () => ({
  useTokenUsage: () => ({ usage: { total: 0, remaining: 0, used: 0 }, isLoading: false }),
  tokenUsageTracker: { getUsage: () => ({ total: 0, remaining: 0, used: 0 }), trackRequest: vi.fn(), getSettings: () => ({ enabled: false }) }
}))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', changeLanguage: vi.fn() } }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
}))

vi.mock('../../../../hooks/useLocalAgent', () => ({
  useLocalAgent: () => ({ isConnected: false }),
}))

const mockDrillToPod = vi.fn()
const mockDrillToDeployment = vi.fn()

vi.mock('../../../../hooks/useDrillDown', () => ({
  useDrillDownActions: () => ({
    drillToNamespace: vi.fn(),
    drillToCluster: vi.fn(),
    drillToPod: mockDrillToPod,
    drillToDeployment: mockDrillToDeployment,
  }),
  useDrillDown: vi.fn(() => ({ state: { stack: [] }, pop: vi.fn() })),
}))

vi.mock('../useReplicaSetDrillDown', () => ({
  useReplicaSetDrillDown: vi.fn(() => ({
    replicas: 2,
    readyReplicas: 2,
    pods: [{ name: 'rs1-pod-1', status: 'Running', restarts: 0 }],
    ownerDeployment: 'web-deploy',
    labels: { app: 'web' },
    eventsOutput: null,
    eventsLoading: false,
    describeOutput: null,
    describeLoading: false,
    yamlOutput: null,
    yamlLoading: false,
    copiedField: null,
    handleCopy: vi.fn(),
    error: null,
    retry: vi.fn(),
  })),
}))

vi.mock('../../../../lib/cn', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}))

vi.mock('../../../../lib/clipboard', () => ({
  copyToClipboard: vi.fn(),
}))

import { ReplicaSetDrillDown } from '../ReplicaSetDrillDown'
import { useDrillDown } from '../../../../hooks/useDrillDown'

describe('ReplicaSetDrillDown', () => {
  it('renders without crashing', () => {
    const { container} = render(<ReplicaSetDrillDown data={{ cluster: 'c1', namespace: 'ns1', replicaset: 'rs1' }} />)
    expect(container).toBeTruthy()
  })

  it('shows back button when drill-down stack has entries', () => {
    const mockPop = vi.fn()
    vi.mocked(useDrillDown).mockReturnValueOnce({
      state: { stack: [{}, {}] },
      pop: mockPop,
    } as unknown as ReturnType<typeof useDrillDown>)

    const { container } = render(<ReplicaSetDrillDown data={{ cluster: 'c1', namespace: 'ns1', replicaset: 'rs1' }} />)
    const backButton = container.querySelector('button[aria-label="drilldown.goBack"]')
    expect(backButton).toBeTruthy()
  })

  it('supports keyboard activation and focus-visible rings on tabs and pod items', () => {
    mockDrillToPod.mockClear()
    render(<ReplicaSetDrillDown data={{ cluster: 'c1', namespace: 'ns1', replicaset: 'rs1' }} />)

    const podsTab = screen.getByRole('tab', { name: /drilldown\.tabs\.pods/ })
    expect(podsTab.tabIndex).toBe(0)
    expect(podsTab.className).toContain('focus-visible:ring-2')

    fireEvent.keyDown(podsTab, { key: 'Enter' })

    const podButton = screen.getByRole('button', { name: /rs1-pod-1/ })
    expect(podButton).toHaveAttribute('type', 'button')
    expect(podButton.tabIndex).toBe(0)
    expect(podButton.className).toContain('focus-visible:ring-2')

    fireEvent.keyDown(podButton, { key: 'Enter' })
    expect(mockDrillToPod).toHaveBeenCalledWith('c1', 'ns1', 'rs1-pod-1', { status: 'Running', restarts: 0 })

    const spaceEvent = createEvent.keyDown(podButton, { key: ' ' })
    fireEvent(podButton, spaceEvent)
    expect(spaceEvent.defaultPrevented).toBe(true)
    expect(mockDrillToPod).toHaveBeenCalledTimes(2)
  })
})

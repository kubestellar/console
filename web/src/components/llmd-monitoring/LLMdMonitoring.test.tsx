import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { LLMdMonitoring } from './LLMdMonitoring'

// The page composes three collaborators; each is pinned through its mock so
// the assertions cover the page's own wiring (route fix #25432, replacing the
// export-only stub the check-export-only-tests ratchet flagged on 2026-12-16).
// vi.mock factories hoist above top-level consts, so the default-cards fixture
// lives inside the factory and is re-exported through a stub module instead.
const DEFAULT_CARDS_LENGTH = 1

vi.mock('../../lib/dashboards/DashboardPage', () => ({
  DashboardPage: ({ title, subtitle, storageKey, defaultCards, headerExtra }: Record<string, unknown>) => (
    <div
      data-testid="dashboard-page"
      data-title={title as string}
      data-subtitle={subtitle as string}
      data-storage-key={storageKey as string}
      data-default-cards={String((defaultCards as unknown[]).length)}
    >
      {headerExtra as React.ReactNode}
    </div>
  ),
}))

vi.mock('../../config/dashboards', () => ({
  // one curated card is enough to pin the handoff; the dashboard config's
  // own suite (config/dashboards/__tests__/llmd-monitoring.test.ts) pins the
  // real seven-card list
  getDefaultCards: (id: string) => (id === 'llm-d-monitoring'
    ? [{ cardType: 'EppHealth', title: 'EPP Health', position: { w: 4, h: 2 } }]
    : []),
}))

vi.mock('../../contexts/StackContext', () => ({
  StackProvider: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="stack-provider">{children}</div>
  ),
}))

vi.mock('../cards/llmd/StackSelector', () => ({
  StackSelector: () => <div data-testid="stack-selector" />,
}))

describe('LLMdMonitoring', () => {
  it('renders the curated monitoring dashboard with its title and subtitle', () => {
    render(<LLMdMonitoring />)
    const page = screen.getByTestId('dashboard-page')
    expect(page).toHaveAttribute('data-title', 'llm-d Monitoring')
    expect(page).toHaveAttribute('data-subtitle', 'EPP health, model endpoint status, and autoscaler overview')
  })

  it('passes the monitoring storage key and the llm-d-monitoring default cards', () => {
    render(<LLMdMonitoring />)
    const page = screen.getByTestId('dashboard-page')
    expect(page).toHaveAttribute('data-storage-key', 'kubestellar-llmd-monitoring-cards')
    expect(page).toHaveAttribute('data-default-cards', String(DEFAULT_CARDS_LENGTH))
  })

  it('mounts the stack selector in the header inside the stack provider', () => {
    render(<LLMdMonitoring />)
    // StackProvider wraps the page so StackSelector can read the selected stack
    expect(screen.getByTestId('stack-provider')).toContainElement(screen.getByTestId('dashboard-page'))
    expect(screen.getByTestId('dashboard-page')).toContainElement(screen.getByTestId('stack-selector'))
  })
})

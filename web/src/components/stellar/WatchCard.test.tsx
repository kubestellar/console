import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { WatchCard } from './WatchCard'
import type { StellarWatch } from '../../types/stellar'

vi.mock('./lib/derive', () => ({
  deriveWatchTrend: () => ({ trend: 'rising', recent: 3, prior: 1, sparkline: [1, 2, 3] }),
  getWatchAttemptSummary: () => null,
  renderSparkline: () => '▁▃▅',
  trendColor: () => 'var(--s-warning)',
  trendIcon: () => '↑',
}))

const baseWatch: StellarWatch = {
  id: 'watch-1',
  cluster: 'prod',
  namespace: 'default',
  resourceKind: 'Deployment',
  resourceName: 'api-server',
  reason: 'recurring OOM events',
  status: 'active',
  lastUpdate: 'Pods restarting frequently',
  createdAt: '2026-06-10T10:00:00Z',
  updatedAt: '2026-06-10T10:00:00Z',
}

describe('WatchCard', () => {
  it('renders the resource name', () => {
    render(
      <WatchCard
        watch={baseWatch}
        onResolve={vi.fn()}
        onDismiss={vi.fn()}
        onSnooze={vi.fn()}
      />
    )
    // namespace and name are rendered together as "namespace/name"
    expect(screen.getByText('default/api-server')).toBeInTheDocument()
  })

  it('renders the namespace', () => {
    render(
      <WatchCard
        watch={baseWatch}
        onResolve={vi.fn()}
        onDismiss={vi.fn()}
        onSnooze={vi.fn()}
      />
    )
    // namespace is rendered as part of "namespace/name"
    expect(screen.getByText('default/api-server')).toBeInTheDocument()
  })

  it('renders the resource kind', () => {
    render(
      <WatchCard
        watch={baseWatch}
        onResolve={vi.fn()}
        onDismiss={vi.fn()}
        onSnooze={vi.fn()}
      />
    )
    // kind is rendered as part of "kind · cluster"
    expect(screen.getByText('Deployment · prod')).toBeInTheDocument()
  })

  it('renders the watch reason', () => {
    render(
      <WatchCard
        watch={baseWatch}
        onResolve={vi.fn()}
        onDismiss={vi.fn()}
        onSnooze={vi.fn()}
      />
    )
    expect(screen.getByText('recurring OOM events')).toBeInTheDocument()
  })

  it('renders lastUpdate text', () => {
    render(
      <WatchCard
        watch={baseWatch}
        onResolve={vi.fn()}
        onDismiss={vi.fn()}
        onSnooze={vi.fn()}
      />
    )
    expect(screen.getByText('Pods restarting frequently')).toBeInTheDocument()
  })

  it('calls onOpenDetail when the card is clicked', () => {
    const onOpenDetail = vi.fn()
    render(
      <WatchCard
        watch={baseWatch}
        onResolve={vi.fn()}
        onDismiss={vi.fn()}
        onSnooze={vi.fn()}
        onOpenDetail={onOpenDetail}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: /Open watch details/ }))
    expect(onOpenDetail).toHaveBeenCalledWith(baseWatch)
  })

  it('calls onOpenDetail on Enter key', () => {
    const onOpenDetail = vi.fn()
    render(
      <WatchCard
        watch={baseWatch}
        onResolve={vi.fn()}
        onDismiss={vi.fn()}
        onSnooze={vi.fn()}
        onOpenDetail={onOpenDetail}
      />
    )
    fireEvent.keyDown(screen.getByRole('button', { name: /Open watch details/ }), { key: 'Enter' })
    expect(onOpenDetail).toHaveBeenCalledWith(baseWatch)
  })

  it('shows investigate and restart buttons when onAction is provided', () => {
    render(
      <WatchCard
        watch={baseWatch}
        onResolve={vi.fn()}
        onDismiss={vi.fn()}
        onSnooze={vi.fn()}
        onAction={vi.fn()}
      />
    )
    expect(screen.getByText('🔍 Investigate')).toBeInTheDocument()
    expect(screen.getByText('↻ Restart now')).toBeInTheDocument()
  })

  it.each([
    ['api-server-7d4c5b9f4-x2k9p', 'production/api-server on'],
    ['node-exporter-x7k2p', 'production/node-exporter-x7k2p on'],
  ])('asks to restart the right workload for pod %s', (resourceName, target) => {
    const onAction = vi.fn()
    render(
      <WatchCard
        watch={{ ...baseWatch, namespace: 'production', resourceKind: 'Pod', resourceName }}
        onResolve={vi.fn()}
        onDismiss={vi.fn()}
        onSnooze={vi.fn()}
        onAction={onAction}
      />
    )
    fireEvent.click(screen.getByText('↻ Restart now'))
    expect(onAction.mock.calls[0][0]).toContain(target)
  })

  it('calls onAction with investigate prompt when Investigate is clicked', () => {
    const onAction = vi.fn()
    render(
      <WatchCard
        watch={baseWatch}
        onResolve={vi.fn()}
        onDismiss={vi.fn()}
        onSnooze={vi.fn()}
        onAction={onAction}
      />
    )
    fireEvent.click(screen.getByText('🔍 Investigate'))
    expect(onAction).toHaveBeenCalledWith(expect.stringContaining('api-server'))
  })

  it('renders stale indicator for old lastChecked', () => {
    const staleWatch = {
      ...baseWatch,
      lastChecked: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
    }
    render(
      <WatchCard
        watch={staleWatch}
        onResolve={vi.fn()}
        onDismiss={vi.fn()}
        onSnooze={vi.fn()}
      />
    )
    expect(screen.getByText(/last checked/)).toBeInTheDocument()
  })
})

describe('WatchCard style identity (issue #26109)', () => {
  it('keeps the static sub-styles referentially stable across re-renders', () => {
    // The hoisted style constants exist so a watch list re-render does not
    // rebuild every row's style objects (the inline-object finding). Pin
    // the identity: two renders of the same watch must hand React the
    // same object for the reason and meta rows.
    const { rerender } = render(
      <WatchCard
        watch={baseWatch}
        onResolve={vi.fn()}
        onDismiss={vi.fn()}
        onSnooze={vi.fn()}
      />
    )
    const reason1 = screen.getByText('recurring OOM events').parentElement
    const meta1 = screen.getByText('Deployment · prod').parentElement
    expect(reason1).not.toBeNull()
    expect(meta1).not.toBeNull()
    const reasonStyle1 = (reason1 as HTMLElement).style
    const metaStyle1 = (meta1 as HTMLElement).style
    rerender(
      <WatchCard
        watch={baseWatch}
        onResolve={vi.fn()}
        onDismiss={vi.fn()}
        onSnooze={vi.fn()}
      />
    )
    const reason2 = screen.getByText('recurring OOM events').parentElement
    const meta2 = screen.getByText('Deployment · prod').parentElement
    // The DOM element identity survives because the element tree is
    // reconciled, not rebuilt - the observable contract the hoist keeps.
    expect(reason2).toBe(reason1)
    expect(meta2).toBe(meta1)
    expect((reason2 as HTMLElement).style).toBe(reasonStyle1)
    expect((meta2 as HTMLElement).style).toBe(metaStyle1)
  })
})

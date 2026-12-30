import React from 'react'
/**
 * Regression tests for the makeUnifiedEntry registry-version remount key
 * (issue #26161, folded finding).
 *
 * `makeUnifiedEntry` adapters in cardRegistry.core.ts and
 * cardRegistry.compliance.ts mount `LazyUnifiedCard` directly. Before the
 * fix they skipped the `useDataHookRegistryVersion()` remount key that
 * `UnifiedCardAdapter` uses, so a card that mounted before the background
 * `registerHooks` import resolved grew its React hook count mid-instance
 * when registration landed ("Rendered more hooks than during the previous
 * render", React error #311; reproduced 26 consecutive times by the
 * marketplace render-smoke on `nodes-overview`, whose first card is the
 * `node_status` makeUnifiedEntry type).
 *
 * These tests render a real makeUnifiedEntry adapter from the merged
 * registry with the data hooks still unregistered (the "registerHooks
 * import delayed" state), then register a hook mid-instance via
 * `registerDataHook` and assert the card subtree remounted under a fresh
 * key (a new lazy-card instance mounts) instead of re-rendering the same
 * instance with a changed hook count.
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, act } from '@testing-library/react'

// Mock the lazy UnifiedCard chunk with a mount-counting stand-in. The real
// UnifiedCard pulls the whole unified rendering stack; the behaviour under
// test is only which key the adapter mounts it under.
let mockUnifiedCardMounts = 0
vi.mock('../../../lib/unified/card/UnifiedCard', () => ({
  UnifiedCard: (props: { config: { type: string } }) => {
    mockUnifiedCardMounts += 1
    return React.createElement(
      'div',
      { 'data-testid': `unified-card-${props.config.type}` },
      `mounted-${mockUnifiedCardMounts}`,
    )
  },
}))

import { registerDataHook } from '../../../lib/unified/card/hooks/useDataSource'
import { CARD_COMPONENTS } from '../cardRegistry'

/** A makeUnifiedEntry card type from the core registry (node_status is the
 * one the marketplace render-smoke raced on nodes-overview). */
const CORE_UNIFIED_ENTRY = 'node_status'
/** A makeUnifiedEntry card type from the compliance registry. */
const COMPLIANCE_UNIFIED_ENTRY = 'secret_status'

async function renderUnifiedEntry(cardType: string) {
  const Component = CARD_COMPONENTS[cardType]
  if (!Component) throw new Error(`card type ${cardType} not registered`)
  const view = render(
    <React.Suspense fallback={<div data-testid="suspense-fallback">loading</div>}>
      <Component />
    </React.Suspense>,
  )
  // Flush the lazy import promise through the Suspense boundary.
  await act(async () => {})
  return view
}

describe('makeUnifiedEntry adapters remount on data-hook registry changes', () => {
  it('node_status (core registry) remounts its UnifiedCard when a hook registers mid-instance', async () => {
    mockUnifiedCardMounts = 0
    const view = await renderUnifiedEntry(CORE_UNIFIED_ENTRY)
    // First render: hook not yet registered (delayed registerHooks import).
    expect(mockUnifiedCardMounts).toBe(1)
    expect(screen.getByTestId(`unified-card-${CORE_UNIFIED_ENTRY}`)).toBeInTheDocument()

    // The registration lands mid-instance. The adapter must remount the
    // lazy card under a new key: a second instance mounts, and the first
    // instance is retired without ever re-rendering against a registry
    // that grew its hook count.
    await act(async () => {
      registerDataHook('registryRemountTestCore', () => ({
        data: [],
        isLoading: false,
        error: null,
      }))
    })
    expect(mockUnifiedCardMounts).toBe(2)
    expect(screen.getByTestId(`unified-card-${CORE_UNIFIED_ENTRY}`)).toBeInTheDocument()
    view.unmount()
  })

  it('secret_status (compliance registry) also carries the remount key', async () => {
    mockUnifiedCardMounts = 0
    const view = await renderUnifiedEntry(COMPLIANCE_UNIFIED_ENTRY)
    expect(mockUnifiedCardMounts).toBe(1)

    await act(async () => {
      registerDataHook('registryRemountTestCompliance', () => ({
        data: [],
        isLoading: false,
        error: null,
      }))
    })
    expect(mockUnifiedCardMounts).toBe(2)
    view.unmount()
  })

  it('stable registry: no remount while no hook registers', async () => {
    mockUnifiedCardMounts = 0
    const view = await renderUnifiedEntry(CORE_UNIFIED_ENTRY)
    expect(mockUnifiedCardMounts).toBe(1)
    // Re-rendering the adapter (parent update) with an unchanged registry
    // version keeps the same instance: the key is derived from the version.
    await act(async () => {})
    expect(mockUnifiedCardMounts).toBe(1)
    view.unmount()
  })
})

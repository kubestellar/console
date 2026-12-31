import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Marketplace } from './Marketplace'
import { NAV_AFTER_ANIMATION_MS } from '../../lib/constants/network'

describe('Marketplace Component', () => {
  it('exports Marketplace component', () => {
    expect(Marketplace).toBeDefined()
    expect(typeof Marketplace).toBe('function')
  })
})

import type { MarketplaceItem } from '../../hooks/useMarketplace'

// #25717 — removing an installed item permanently deletes the dashboard it
// installed; the remove must go through a confirm dialog before any deletion.

const mockRemoveItem = vi.fn(async () => {})
const mockNavigate = vi.fn()
const mockInstallItem = vi.fn(
  async (): Promise<{ type?: string; data?: { id: string; cards?: unknown[] } }> => ({}),
)

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, opts?: Record<string, unknown>) =>
    key === 'common.marketplaceRemoveMessage'
      ? `Remove "${opts?.name ?? ''}"?`
      : key }),
}))

vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}))

vi.mock('../../hooks/useMarketplace', () => ({
  useMarketplace: () => ({
    items: [makeItem()],
    allTags: [],
    typeCounts: {},
    cncfStats: { helpWanted: 0 },
    cncfCategories: [],
    isLoading: false,
    error: null,
    searchQuery: '',
    setSearchQuery: vi.fn(),
    selectedTag: null,
    setSelectedTag: vi.fn(),
    selectedType: null,
    setSelectedType: vi.fn(),
    showHelpWanted: false,
    setShowHelpWanted: vi.fn(),
    installItem: mockInstallItem,
    removeItem: mockRemoveItem,
    isInstalled: () => true,
    refresh: vi.fn(async () => {}),
  }),
  useAuthorProfile: () => ({ loading: false, coins: 0, consolePRs: 0, marketplacePRs: 0 }),
}))

vi.mock('../../hooks/useSidebarConfig', () => ({
  useSidebarConfig: () => ({
    config: { primaryNav: [], secondaryNav: [] },
    addItem: vi.fn(),
    removeItem: vi.fn(),
  }),
}))

vi.mock('../ui/Toast', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}))

vi.mock('../ui/RotatingTip', () => ({ RotatingTip: () => null }))
vi.mock('./CNCFProgressBanner', () => ({ CNCFProgressBanner: () => null }))
vi.mock('../../lib/iconSuggester', () => ({ suggestIconSync: () => 'Sparkles' }))
vi.mock('./Marketplace.parts', () => ({
  MarketplaceViewControls: () => null,
  MarketplaceItemCollection: ({
    items,
    onInstall,
    onRemove,
  }: {
    items: MarketplaceItem[]
    onInstall: (i: MarketplaceItem) => void
    onRemove: (i: MarketplaceItem) => void
  }) => (
    <>
      <button type="button" data-testid="install-btn" onClick={() => onInstall(items[0])}>install</button>
      <button type="button" data-testid="remove-btn" onClick={() => onRemove(items[0])}>remove</button>
    </>
  ),
  MarketplaceErrorState: () => null,
  MarketplaceEmptyState: () => null,
  MarketplaceContributeFooter: () => null,
}))

function makeItem(): MarketplaceItem {
  return {
    id: 'test-1',
    name: 'Test Dashboard',
    type: 'dashboard',
    status: 'graduated',
    description: 'Test description',
  }
}

describe('Marketplace remove confirmation (#25717)', () => {
  it('does not remove until the confirm dialog is accepted', async () => {
    const user = userEvent.setup()
    render(<Marketplace />)

    // Clicking remove only opens the confirm dialog; nothing is deleted yet.
    await user.click(screen.getByTestId('remove-btn'))
    expect(mockRemoveItem).not.toHaveBeenCalled()
    expect(await screen.findByText(/Remove "Test Dashboard"\?/)).toBeInTheDocument()

    // Confirm performs the removal.
    await user.click(screen.getByRole('button', { name: 'common.remove' }))
    await waitFor(() => expect(mockRemoveItem).toHaveBeenCalledWith(expect.objectContaining({ id: 'test-1' })))
  })

  it('cancels the removal without deleting', async () => {
    const user = userEvent.setup()
    render(<Marketplace />)

    await user.click(screen.getByTestId('remove-btn'))
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))

    expect(mockRemoveItem).not.toHaveBeenCalled()
  })
})

describe('Marketplace redirect timeout cleanup (#26815)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mockNavigate.mockClear()
    mockInstallItem.mockReset()
    mockInstallItem.mockResolvedValue({ type: 'dashboard', data: { id: 'test-1', cards: [] } })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('navigates after the animation delay when still mounted', async () => {
    render(<Marketplace />)

    fireEvent.click(screen.getByTestId('install-btn'))
    await act(async () => {
      await Promise.resolve()
    })

    vi.advanceTimersByTime(NAV_AFTER_ANIMATION_MS)
    expect(mockNavigate).toHaveBeenCalledWith('/custom-dashboard/test-1')
  })

  it('clears the pending redirect timeout on unmount', async () => {
    const { unmount } = render(<Marketplace />)

    fireEvent.click(screen.getByTestId('install-btn'))
    await act(async () => {
      await Promise.resolve()
    })

    unmount()
    vi.advanceTimersByTime(NAV_AFTER_ANIMATION_MS)
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('does not schedule redirect when unmounted while install is pending', async () => {
    let resolveInstall!: (value: { type: string; data: { id: string; cards: unknown[] } }) => void
    mockInstallItem.mockReturnValueOnce(new Promise(resolve => { resolveInstall = resolve }))

    const { unmount } = render(<Marketplace />)
    fireEvent.click(screen.getByTestId('install-btn'))
    unmount()

    await act(async () => {
      resolveInstall({ type: 'dashboard', data: { id: 'test-1', cards: [] } })
      await Promise.resolve()
    })

    vi.advanceTimersByTime(NAV_AFTER_ANIMATION_MS)
    expect(mockNavigate).not.toHaveBeenCalled()
  })
})

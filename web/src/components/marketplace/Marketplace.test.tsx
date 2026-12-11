import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Marketplace } from './Marketplace'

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

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, opts?: Record<string, unknown>) =>
    key === 'common.marketplaceRemoveMessage'
      ? `Remove "${opts?.name ?? ''}"?`
      : key }),
}))

vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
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
    installItem: vi.fn(async () => ({})),
    removeItem: mockRemoveItem,
    isInstalled: () => true,
    refresh: vi.fn(async () => {}),
  }),
  useAuthorProfile: () => ({ loading: false, coins: 0, consolePRs: 0, marketplacePRs: 0 }),
}))

vi.mock('../../hooks/useSidebarConfig', () => ({
  useSidebarConfig: () => ({
    sidebarConfig: { primaryNav: [], secondaryNav: [] },
    addSidebarItem: vi.fn(),
    removeSidebarItem: vi.fn(),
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
  MarketplaceItemCollection: ({ items, onRemove }: { items: MarketplaceItem[]; onRemove: (i: MarketplaceItem) => void }) => (
    <button type="button" data-testid="remove-btn" onClick={() => onRemove(items[0])}>remove</button>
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

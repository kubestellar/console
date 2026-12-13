import React from 'react'
/**
 * Coverage for MarketplaceFilterBar.tsx (extracted from Marketplace in
 * #25799; the file-existence coverage check flagged the new component
 * without a matching test file). Pins the prop-to-render contract the
 * container relies on: search wiring, type filter buttons with counts,
 * the help-wanted toggle's mutually exclusive selection, the tag filter
 * row's help-wanted suppression, and the category filter's help-wanted
 * gating.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MarketplaceFilterBar } from '../MarketplaceFilterBar'
import type { CNCFStats } from '../../../hooks/useMarketplace'

function makeStats(overrides: Partial<CNCFStats> = {}): CNCFStats {
  return {
    total: 10,
    completed: 4,
    graduatedTotal: 5,
    incubatingTotal: 3,
    helpWanted: 2,
    ...overrides,
  } as CNCFStats
}

function makeProps(overrides: Record<string, unknown> = {}) {
  return {
    searchQuery: '',
    onSearchQueryChange: vi.fn(),
    selectedType: null,
    onSelectedTypeChange: vi.fn(),
    selectedTag: null,
    onSelectedTagChange: vi.fn(),
    showHelpWanted: false,
    onShowHelpWantedChange: vi.fn(),
    typeCounts: { all: 10, dashboard: 4, 'card-preset': 4, theme: 2 },
    allTags: ['cncf', 'observability'],
    cncfCategories: ['Platform', 'Observability'],
    cncfStats: makeStats(),
    onTypeKeyDown: vi.fn(),
    onTagKeyDown: vi.fn(),
    searchPlaceholder: 'Search marketplace',
    ...overrides,
  }
}

describe('MarketplaceFilterBar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders the search input wired to the query props', () => {
    const props = makeProps({ searchQuery: 'kubestellar' })
    render(<MarketplaceFilterBar {...props} />)

    const input = screen.getByPlaceholderText('Search marketplace') as HTMLInputElement
    expect(input.value).toBe('kubestellar')

    fireEvent.change(input, { target: { value: 'kubes' } })
    expect(props.onSearchQueryChange).toHaveBeenCalledWith('kubes')
  })

  it('renders one button per TYPE_LABELS entry plus All, each with its count', () => {
    render(<MarketplaceFilterBar {...makeProps()} />)

    expect(screen.getByRole('button', { name: /^all/i })).toHaveTextContent('10')
    expect(screen.getByRole('button', { name: /dashboards/i })).toHaveTextContent('4')
    expect(screen.getByRole('button', { name: /card presets/i })).toHaveTextContent('4')
    expect(screen.getByRole('button', { name: /themes/i })).toHaveTextContent('2')
  })

  it('clicking All clears the type and the help-wanted toggle', () => {
    const props = makeProps({ selectedType: 'dashboard' })
    render(<MarketplaceFilterBar {...props} />)

    fireEvent.click(screen.getByRole('button', { name: /^all/i }))
    expect(props.onSelectedTypeChange).toHaveBeenCalledWith(null)
    expect(props.onShowHelpWantedChange).toHaveBeenCalledWith(false)
  })

  it('clicking an unselected type selects it and clears help-wanted; clicking the selected type clears it', () => {
    const props = makeProps()
    const { rerender } = render(<MarketplaceFilterBar {...props} />)

    fireEvent.click(screen.getByRole('button', { name: /themes/i }))
    expect(props.onSelectedTypeChange).toHaveBeenCalledWith('theme')
    expect(props.onShowHelpWantedChange).toHaveBeenCalledWith(false)

    const selectedProps = makeProps({ selectedType: 'theme' })
    rerender(<MarketplaceFilterBar {...selectedProps} />)
    fireEvent.click(screen.getByRole('button', { name: /themes/i }))
    expect(selectedProps.onSelectedTypeChange).toHaveBeenCalledWith(null)
  })

  it('renders the help-wanted toggle with its count and activating it selects the card-preset type', () => {
    const props = makeProps({ cncfStats: makeStats({ helpWanted: 7 }) })
    render(<MarketplaceFilterBar {...props} />)

    const toggle = screen.getByRole('button', { name: /help wanted/i })
    expect(toggle).toHaveTextContent('(7)')

    fireEvent.click(toggle)
    expect(props.onShowHelpWantedChange).toHaveBeenCalledWith(true)
    expect(props.onSelectedTypeChange).toHaveBeenCalledWith('card-preset')
  })

  it('hides the help-wanted toggle when stats.helpWanted is 0', () => {
    render(<MarketplaceFilterBar {...makeProps({ cncfStats: makeStats({ helpWanted: 0 }) })} />)

    expect(screen.queryByRole('button', { name: /help wanted/i })).not.toBeInTheDocument()
  })

  it('deactivating help-wanted clears the type selection', () => {
    const props = makeProps({ showHelpWanted: true, selectedType: 'card-preset' })
    render(<MarketplaceFilterBar {...props} />)

    fireEvent.click(screen.getByRole('button', { name: /help wanted/i }))
    expect(props.onShowHelpWantedChange).toHaveBeenCalledWith(false)
    expect(props.onSelectedTypeChange).toHaveBeenCalledWith(null)
  })

  it('renders tag filter buttons and toggles a tag on click', () => {
    const props = makeProps()
    const { rerender } = render(<MarketplaceFilterBar {...props} />)

    fireEvent.click(screen.getByRole('button', { name: /^cncf$/i }))
    expect(props.onSelectedTagChange).toHaveBeenCalledWith('cncf')

    const selectedProps = makeProps({ selectedTag: 'cncf' })
    rerender(<MarketplaceFilterBar {...selectedProps} />)
    fireEvent.click(screen.getByRole('button', { name: /^cncf$/i }))
    expect(selectedProps.onSelectedTagChange).toHaveBeenCalledWith(null)
  })

  it('hides the tag filter row while help-wanted is active', () => {
    render(<MarketplaceFilterBar {...makeProps({ showHelpWanted: true })} />)

    expect(screen.queryByRole('button', { name: /^cncf$/i })).not.toBeInTheDocument()
  })

  it('renders CNCF category buttons only while help-wanted is active', () => {
    const { unmount } = render(<MarketplaceFilterBar {...makeProps()} />)
    expect(screen.queryByRole('button', { name: /^platform$/i })).not.toBeInTheDocument()
    unmount()

    const props = makeProps({ showHelpWanted: true })
    render(<MarketplaceFilterBar {...props} />)

    fireEvent.click(screen.getByRole('button', { name: /^platform$/i }))
    expect(props.onSelectedTagChange).toHaveBeenCalledWith('Platform')
  })

  it('routes type and tag keydown events to the navigation handlers', () => {
    const props = makeProps()
    render(<MarketplaceFilterBar {...props} />)

    fireEvent.keyDown(screen.getByRole('button', { name: /^all/i }), { key: 'ArrowRight' })
    expect(props.onTypeKeyDown).toHaveBeenCalledTimes(1)

    fireEvent.keyDown(screen.getByRole('button', { name: /^cncf$/i }), { key: 'ArrowRight' })
    expect(props.onTagKeyDown).toHaveBeenCalledTimes(1)
  })
})

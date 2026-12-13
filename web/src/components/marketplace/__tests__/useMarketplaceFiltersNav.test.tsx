import React from 'react'
/**
 * Coverage for useMarketplaceFiltersNav (extracted from Marketplace in
 * #25799). Pins the sort/group/keyboard-navigation behaviour that moved out
 * of the container so the split is behaviour-preserving.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useMarketplaceFiltersNav } from '../useMarketplaceFiltersNav'
import type { MarketplaceItem } from '../../../hooks/useMarketplace'

function makeItem(overrides: Partial<MarketplaceItem> = {}): MarketplaceItem {
  return {
    id: 'test-1',
    name: 'Test Dashboard',
    type: 'dashboard',
    author: 'kubestellar',
    description: 'desc',
    ...overrides,
  } as MarketplaceItem
}

const ITEMS: MarketplaceItem[] = [
  makeItem({ id: 'b', name: 'Beta', author: 'zeta' }),
  makeItem({ id: 'a', name: 'Alpha', author: 'alpha' }),
]

function keyEvent(key: string): React.KeyboardEvent {
  return new KeyboardEvent('keydown', { key }) as unknown as React.KeyboardEvent
}

describe('useMarketplaceFiltersNav', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  describe('sorting', () => {
    it('sorts by name ascending by default', () => {
      const { result } = renderHook(() => useMarketplaceFiltersNav(ITEMS, false, vi.fn(), vi.fn(), vi.fn()))
      expect(result.current.sortedItems.map(i => i.name)).toEqual(['Alpha', 'Beta'])
    })

    it('toggling the same field flips the order', () => {
      const { result } = renderHook(() => useMarketplaceFiltersNav(ITEMS, false, vi.fn(), vi.fn(), vi.fn()))
      act(() => result.current.toggleSort('name'))
      expect(result.current.sortOrder).toBe('desc')
      expect(result.current.sortedItems.map(i => i.name)).toEqual(['Beta', 'Alpha'])
    })

    it('switching fields resets to ascending', () => {
      const { result } = renderHook(() => useMarketplaceFiltersNav(ITEMS, false, vi.fn(), vi.fn(), vi.fn()))
      act(() => result.current.toggleSort('name')) // now desc
      act(() => result.current.toggleSort('author')) // switch field
      expect(result.current.sortOrder).toBe('asc')
      expect(result.current.sortedItems.map(i => i.name)).toEqual(['Alpha', 'Beta'])
    })
  })

  describe('grouping', () => {
    it('returns null unless help-wanted is active', () => {
      const { result } = renderHook(() => useMarketplaceFiltersNav(ITEMS, false, vi.fn(), vi.fn(), vi.fn()))
      expect(result.current.groupedItems).toBeNull()
    })

    it('groups items by CNCF category when help-wanted is active', () => {
      const grouped = [
        makeItem({ id: 'c1', cncfProject: { category: 'Runtime' } }),
        makeItem({ id: 'c2', cncfProject: { category: 'App Definition' } }),
        makeItem({ id: 'c3', cncfProject: { category: 'Runtime' } }),
      ]
      const { result } = renderHook(() => useMarketplaceFiltersNav(grouped, true, vi.fn(), vi.fn(), vi.fn()))
      expect(result.current.groupedItems?.map(([cat]) => cat)).toEqual(['App Definition', 'Runtime'])
      expect(result.current.groupedItems?.[1][1]).toHaveLength(2)
    })
  })

  describe('type keyboard navigation', () => {
    it('ArrowRight advances and clears help-wanted', () => {
      const setSelectedType = vi.fn()
      const setShowHelpWanted = vi.fn()
      const { result } = renderHook(() => useMarketplaceFiltersNav(ITEMS, false, setSelectedType, vi.fn(), setShowHelpWanted))
      act(() => result.current.handleTypeKeyDown(keyEvent('ArrowRight'), null))
      expect(setSelectedType).toHaveBeenCalled()
      expect(setShowHelpWanted).toHaveBeenCalledWith(false)
    })

    it('Home selects the All filter and clears help-wanted', () => {
      const setSelectedType = vi.fn()
      const setShowHelpWanted = vi.fn()
      const { result } = renderHook(() => useMarketplaceFiltersNav(ITEMS, false, setSelectedType, vi.fn(), setShowHelpWanted))
      act(() => result.current.handleTypeKeyDown(keyEvent('Home'), 'card-preset'))
      expect(setSelectedType).toHaveBeenCalledWith(null)
      expect(setShowHelpWanted).toHaveBeenCalledWith(false)
    })

    it('End selects the last type option', () => {
      const setSelectedType = vi.fn()
      const { result } = renderHook(() => useMarketplaceFiltersNav(ITEMS, false, setSelectedType, vi.fn(), vi.fn()))
      act(() => result.current.handleTypeKeyDown(keyEvent('End'), null))
      const lastArg = setSelectedType.mock.calls[0][0]
      expect(typeof lastArg).toBe('string')
      expect(lastArg).not.toBeNull()
    })
  })

  describe('tag keyboard navigation', () => {
    it('ArrowRight from null selects the first tag', () => {
      const setSelectedTag = vi.fn()
      const { result } = renderHook(() => useMarketplaceFiltersNav(ITEMS, false, vi.fn(), setSelectedTag, vi.fn()))
      act(() => result.current.handleTagKeyDown(keyEvent('ArrowRight'), null, ['observability', 'storage']))
      expect(setSelectedTag).toHaveBeenCalledWith('observability')
    })

    it('Home selects the first tag and End the last', () => {
      const setSelectedTag = vi.fn()
      const { result } = renderHook(() => useMarketplaceFiltersNav(ITEMS, false, vi.fn(), setSelectedTag, vi.fn()))
      act(() => result.current.handleTagKeyDown(keyEvent('Home'), 'storage', ['observability', 'storage']))
      expect(setSelectedTag).toHaveBeenCalledWith('observability')
      act(() => result.current.handleTagKeyDown(keyEvent('End'), 'observability', ['observability', 'storage']))
      expect(setSelectedTag).toHaveBeenCalledWith('storage')
    })
  })

  describe('view mode persistence', () => {
    it('persists the view mode to localStorage', () => {
      const { result } = renderHook(() => useMarketplaceFiltersNav(ITEMS, false, vi.fn(), vi.fn(), vi.fn()))
      act(() => result.current.toggleViewMode('list'))
      expect(localStorage.getItem('kc-marketplace-view-mode')).toBe('list')
      expect(result.current.viewMode).toBe('list')
    })

    it('restores the persisted view mode on mount', () => {
      localStorage.setItem('kc-marketplace-view-mode', 'list')
      const { result } = renderHook(() => useMarketplaceFiltersNav(ITEMS, false, vi.fn(), vi.fn(), vi.fn()))
      expect(result.current.viewMode).toBe('list')
    })
  })
})

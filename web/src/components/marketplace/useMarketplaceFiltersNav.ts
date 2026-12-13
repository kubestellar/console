import { useState, useMemo } from 'react'
import type { MarketplaceItem, MarketplaceItemType } from '../../hooks/useMarketplace'
import { TYPE_LABELS } from './Marketplace.constants'
import type { SortField, SortOrder, ViewMode } from './Marketplace.parts'

/** localStorage key persisting the marketplace grid/list view mode (#25799). */
const VIEW_MODE_KEY = 'kc-marketplace-view-mode'

/** Difficulty sort order: beginner first, advanced last. */
const DIFFICULTY_ORDER = { beginner: 0, intermediate: 1, advanced: 2 } as const

/** Fallback difficulty when an item carries none. */
const DEFAULT_DIFFICULTY = 'intermediate' as const

export interface MarketplaceFiltersNav {
  viewMode: ViewMode
  toggleViewMode: (mode: ViewMode) => void
  sortField: SortField
  sortOrder: SortOrder
  toggleSort: (field: SortField) => void
  sortedItems: MarketplaceItem[]
  groupedItems: [string, MarketplaceItem[]][] | null
  handleTypeKeyDown: (e: React.KeyboardEvent, currentType: MarketplaceItemType | null) => void
  handleTagKeyDown: (e: React.KeyboardEvent, currentTag: string | null, tagList: string[]) => void
}

/**
 * View/sort state and filter keyboard navigation for the Marketplace page,
 * extracted from Marketplace to reduce complexity (#25799).
 */
export function useMarketplaceFiltersNav(
  items: MarketplaceItem[],
  showHelpWanted: boolean,
  setSelectedType: (type: MarketplaceItemType | null) => void,
  setSelectedTag: (tag: string | null) => void,
  setShowHelpWanted: (value: boolean) => void,
): MarketplaceFiltersNav {
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try { return (localStorage.getItem(VIEW_MODE_KEY) as ViewMode) || 'grid' } catch { return 'grid' }
  })
  const [sortField, setSortField] = useState<SortField>('name')
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc')

  // Type filter keyboard navigation
  const typeOptions: (MarketplaceItemType | null)[] = [null, ...Object.keys(TYPE_LABELS) as MarketplaceItemType[]]

  const handleTypeKeyDown = (e: React.KeyboardEvent, currentType: MarketplaceItemType | null) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      const currentIndex = typeOptions.indexOf(currentType)
      const nextIndex = e.key === 'ArrowRight'
        ? (currentIndex + 1) % typeOptions.length
        : (currentIndex - 1 + typeOptions.length) % typeOptions.length
      setSelectedType(typeOptions[nextIndex])
      setShowHelpWanted(false)
    } else if (e.key === 'Home') {
      e.preventDefault()
      setSelectedType(null)
      setShowHelpWanted(false)
    } else if (e.key === 'End') {
      e.preventDefault()
      setSelectedType(typeOptions[typeOptions.length - 1])
      setShowHelpWanted(false)
    }
  }

  // Tag filter keyboard navigation
  const handleTagKeyDown = (e: React.KeyboardEvent, currentTag: string | null, tagList: string[]) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      const currentIndex = currentTag ? tagList.indexOf(currentTag) : -1
      const nextIndex = e.key === 'ArrowRight'
        ? (currentIndex + 1) % tagList.length
        : currentIndex === -1 ? tagList.length - 1 : (currentIndex - 1 + tagList.length) % tagList.length
      setSelectedTag(tagList[nextIndex])
    } else if (e.key === 'Home') {
      e.preventDefault()
      setSelectedTag(tagList[0])
    } else if (e.key === 'End') {
      e.preventDefault()
      setSelectedTag(tagList[tagList.length - 1])
    }
  }

  const toggleViewMode = (mode: ViewMode) => {
    setViewMode(mode)
    try { localStorage.setItem(VIEW_MODE_KEY, mode) } catch { /* ok */ }
  }

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortOrder('asc')
    }
  }

  // Sort items
  const sortedItems = useMemo(() => {
    return [...items].sort((a, b) => {
      let cmp = 0
      switch (sortField) {
        case 'name': cmp = a.name.localeCompare(b.name); break
        case 'author': cmp = a.author.localeCompare(b.author); break
        case 'type': cmp = a.type.localeCompare(b.type); break
        case 'difficulty': {
          cmp = (DIFFICULTY_ORDER[a.difficulty || DEFAULT_DIFFICULTY] || 1) - (DIFFICULTY_ORDER[b.difficulty || DEFAULT_DIFFICULTY] || 1)
          break
        }
      }
      return sortOrder === 'asc' ? cmp : -cmp
    })
  }, [items, sortField, sortOrder])

  // Group items by CNCF category when help-wanted is active
  const groupedItems = useMemo(() => {
    if (!showHelpWanted) return null
    const groups: Record<string, MarketplaceItem[]> = {}
    for (const item of sortedItems) {
      const cat = item.cncfProject?.category || 'Other'
      if (!groups[cat]) groups[cat] = []
      groups[cat].push(item)
    }
    return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b))
  }, [showHelpWanted, sortedItems])

  return {
    viewMode,
    toggleViewMode,
    sortField,
    sortOrder,
    toggleSort,
    sortedItems,
    groupedItems,
    handleTypeKeyDown,
    handleTagKeyDown,
  }
}

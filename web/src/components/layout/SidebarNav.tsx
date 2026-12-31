import { Fragment, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Plus, Search, X } from 'lucide-react'
import { cn } from '../../lib/cn'
import { moveFocusByKey } from '../../lib/a11y/rovingFocus'
import { Input } from '../ui/Input'
import { SidebarNavItemRow, type SidebarNavItemRowProps } from './sidebar/SidebarNavItemRow'
import { getNestedParentItemIds, isNavHrefActive } from './sidebar/navActiveState'
import type { NavSection, SidebarNavItem } from './SidebarShell.types'

const PRIMARY_SECTION_INDEX = 0
/** Minimum total nav entries (across sections) before the search affordance is worth showing */
const SIDEBAR_SEARCH_MIN_ITEMS = 6

interface SidebarNavProps {
  navSections: NavSection[]
  isCollapsed: boolean
  canDrag: boolean
  editingItemId: string | null
  editingName: string
  draggedItem: string | null
  dragOverItem: string | null
  dragSection: string | null
  onDragStart: SidebarNavItemRowProps['onDragStart']
  onDragEnd: SidebarNavItemRowProps['onDragEnd']
  onDragEnter: SidebarNavItemRowProps['onDragEnter']
  onDragLeave: SidebarNavItemRowProps['onDragLeave']
  onDragOver: SidebarNavItemRowProps['onDragOver']
  onDrop: SidebarNavItemRowProps['onDrop']
  onDoubleClick: (item: SidebarNavItem, e: React.MouseEvent) => void
  onSaveRename: (itemId: string) => void
  onCancelRename: () => void
  onRenameChange: (value: string) => void
  onRemove: (itemId: string) => void
  showAddMore: boolean
  onAddMore: () => void
}

export function SidebarNav({
  navSections,
  isCollapsed,
  canDrag,
  editingItemId,
  editingName,
  draggedItem,
  dragOverItem,
  dragSection,
  onDragStart,
  onDragEnd,
  onDragEnter,
  onDragLeave,
  onDragOver,
  onDrop,
  onDoubleClick,
  onSaveRename,
  onCancelRename,
  onRenameChange,
  onRemove,
  showAddMore,
  onAddMore,
}: SidebarNavProps) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({})
  const [searchQuery, setSearchQuery] = useState('')
  const nestedParentItemIds = useMemo(() => getNestedParentItemIds(navSections), [navSections])

  const toggleSection = (id: string) => {
    setCollapsedSections(prev => ({ ...prev, [id]: !prev[id] }))
  }

  const totalItemCount = navSections.reduce((sum, section) => sum + section.items.length, 0)
  const showSearch = !isCollapsed && totalItemCount >= SIDEBAR_SEARCH_MIN_ITEMS
  const trimmedQuery = searchQuery.trim().toLowerCase()
  const isSearching = showSearch && trimmedQuery.length > 0

  const filteredSections: NavSection[] = isSearching
    ? navSections.map(section => ({
        ...section,
        items: section.items.filter(item => item.label.toLowerCase().includes(trimmedQuery)),
      }))
    : navSections
  const totalMatchCount = filteredSections.reduce((sum, section) => sum + section.items.length, 0)

  const renderSection = (section: NavSection, index: number) => {
    if (isSearching && section.items.length === 0) return null

    const isOpen = isSearching || !collapsedSections[section.id]
    // A collapsed group hides its active item, so the group header carries the highlight instead.
    const hidesActiveItem = section.collapsible && !isOpen && section.items.some(item =>
      isNavHrefActive(pathname, item.href, nestedParentItemIds.has(item.id)),
    )
    const navAriaLabel = section.label
      || (section.id === 'primary'
        ? t('sidebar.customizer.primaryNavigation', 'Primary Navigation')
        : section.id === 'secondary'
          ? t('sidebar.customizer.secondaryNavigation', 'Secondary Navigation')
          : t('sidebar.navigation', 'Navigation'))

    return (
      <div key={section.id}>
        {index > 0 && <div className="my-6 border-t border-border/50" />}

        {section.label && !isCollapsed && (
          <button
            type="button"
            onClick={() => section.collapsible && toggleSection(section.id)}
            aria-expanded={section.collapsible ? isOpen : undefined}
            data-testid={`sidebar-${section.id}-header`}
            data-active={hidesActiveItem || undefined}
            className={cn(
              'w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold uppercase tracking-wider transition-colors',
              hidesActiveItem
                ? 'rounded-lg bg-purple-500/15 text-purple-400'
                : 'text-muted-foreground/60 hover:text-muted-foreground',
              section.collapsible && 'cursor-pointer',
              !section.collapsible && 'cursor-default',
            )}
          >
            <span className="flex-1 text-left">{section.label}</span>
            {section.collapsible && (
              isOpen
                ? <span className="text-xs" aria-hidden="true">▾</span>
                : <span className="text-xs" aria-hidden="true">▸</span>
            )}
          </button>
        )}

        {(isOpen || !section.collapsible) && (
          <nav
            data-testid={`sidebar-${section.id}-nav`}
            aria-label={navAriaLabel}
            className="space-y-1"
            onKeyDown={(event) => {
              moveFocusByKey(event, { selector: 'a[data-testid="sidebar-item"]', orientation: 'vertical' })
            }}
          >
            {section.items.map(item => (
              <SidebarNavItemRow
                key={item.id}
                item={item}
                sectionId={section.id}
                matchExact={nestedParentItemIds.has(item.id)}
                isCollapsed={isCollapsed}
                canDrag={canDrag}
                editingItemId={editingItemId}
                editingName={editingName}
                draggedItem={draggedItem}
                dragOverItem={dragOverItem}
                dragSection={dragSection}
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                onDragEnter={onDragEnter}
                onDragLeave={onDragLeave}
                onDragOver={onDragOver}
                onDrop={onDrop}
                onDoubleClick={onDoubleClick}
                onSaveRename={onSaveRename}
                onCancelRename={onCancelRename}
                onRenameChange={onRenameChange}
                onRemove={onRemove}
              />
            ))}
          </nav>
        )}
      </div>
    )
  }

  return (
    <>
      {showSearch && (
        <div className="mb-3">
          <Input
            data-testid="sidebar-nav-search"
            inputSize="sm"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('sidebar.searchNavPlaceholder', 'Search navigation…')}
            aria-label={t('sidebar.searchNav', 'Search navigation')}
            leadingIcon={<Search className="w-3.5 h-3.5" aria-hidden="true" />}
            trailingIcon={searchQuery ? (
              <button
                type="button"
                data-testid="sidebar-nav-search-clear"
                onClick={() => setSearchQuery('')}
                className="pointer-events-auto text-muted-foreground hover:text-foreground min-h-11 min-w-11"
                aria-label={t('common.clearSearch')}
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ) : undefined}
          />
        </div>
      )}

      {isSearching && totalMatchCount === 0 && (
        <p
          data-testid="sidebar-nav-search-empty"
          className="px-3 py-4 text-xs text-muted-foreground text-center"
        >
          {t('sidebar.noNavResults', 'No matching navigation items')}
        </p>
      )}

      {filteredSections.map((section, index) => {
        return (
          <Fragment key={section.id}>
            {renderSection(section, index)}

            {index === PRIMARY_SECTION_INDEX && showAddMore && !isCollapsed && !isSearching && (
              <button
                type="button"
                data-testid="sidebar-customize"
                onClick={onAddMore}
                className="w-full flex items-center gap-3 px-3 py-1.5 mt-1 text-xs text-muted-foreground/60 hover:text-muted-foreground hover:bg-secondary/30 rounded-lg transition-colors"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('sidebar.addMore', 'Add dashboard cards…')}</span>
              </button>
            )}
          </Fragment>
        )
      })}
    </>
  )
}

import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Store, Loader2 } from 'lucide-react'
import { useMarketplace, MarketplaceItem } from '../../hooks/useMarketplace'
import { useSidebarConfig } from '../../hooks/useSidebarConfig'
import { useToast } from '../ui/Toast'
import { ConfirmDialog } from '../../lib/modals'
import { DashboardHeader } from '../shared/DashboardHeader'
import { RotatingTip } from '../ui/RotatingTip'
import { CNCFProgressBanner } from './CNCFProgressBanner'
import { MarketplaceFilterBar } from './MarketplaceFilterBar'
import { useMarketplaceFiltersNav } from './useMarketplaceFiltersNav'
import {
  MarketplaceViewControls,
  MarketplaceItemCollection,
  MarketplaceErrorState,
  MarketplaceEmptyState,
  MarketplaceContributeFooter } from './Marketplace.parts'
import { NAV_AFTER_ANIMATION_MS } from '../../lib/constants/network'
import { suggestIconSync } from '../../lib/iconSuggester'
import { useTranslation } from 'react-i18next'

export function Marketplace() {
  const { t } = useTranslation()
  const {
    items,
    allTags,
    typeCounts,
    cncfStats,
    cncfCategories,
    isLoading,
    error,
    searchQuery,
    setSearchQuery,
    selectedTag,
    setSelectedTag,
    selectedType,
    setSelectedType,
    showHelpWanted,
    setShowHelpWanted,
    installItem,
    removeItem,
    isInstalled,
    refresh } = useMarketplace()
  const { config: sidebarConfig, addItem, removeItem: removeSidebarItem } = useSidebarConfig()
  const { showToast } = useToast()

  const navigate = useNavigate()
  const redirectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isMountedRef = useRef(true)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      if (redirectTimeoutRef.current !== null) {
        clearTimeout(redirectTimeoutRef.current)
        redirectTimeoutRef.current = null
      }
    }
  }, [])

  const {
    viewMode,
    toggleViewMode,
    sortField,
    sortOrder,
    toggleSort,
    sortedItems,
    groupedItems,
    handleTypeKeyDown,
    handleTagKeyDown } = useMarketplaceFiltersNav(items, showHelpWanted, setSelectedType, setSelectedTag, setShowHelpWanted)

  const handleInstall = async (item: MarketplaceItem) => {
    try {
      const result = await installItem(item)
      if (result.type === 'card-preset') {
        showToast(`Added "${item.name}" card to your dashboard`, 'success')
      } else if (result.type === 'theme') {
        showToast(`Installed theme "${item.name}" — activate in Settings`, 'success')
      } else if (result.type === 'dashboard' && result.data && typeof result.data === 'object' && 'id' in result.data) {
        // Use the marketplace slug as the vanity URL
        const href = `/custom-dashboard/${item.id}`
        // Seed localStorage so CustomDashboard loads cards instantly
        const dashData = result.data as Record<string, unknown>
        const cards = (Array.isArray(dashData.cards) ? dashData.cards : []) as unknown[]
        try {
          localStorage.setItem(`kubestellar-custom-dashboard-${item.id}-cards`, JSON.stringify(cards))
        } catch { /* non-critical */ }
        // Add to sidebar if not already present
        const alreadyInSidebar = [...sidebarConfig.primaryNav, ...sidebarConfig.secondaryNav]
          .some(si => si.href === href)
        if (!alreadyInSidebar) {
          addItem({
            name: item.name,
            icon: suggestIconSync(item.name),
            href,
            type: 'link',
            description: item.description }, 'primary')
        }
        showToast(`Installed "${item.name}" — redirecting to dashboard...`, 'success')
        if (redirectTimeoutRef.current !== null) {
          clearTimeout(redirectTimeoutRef.current)
        }
        if (isMountedRef.current) {
          redirectTimeoutRef.current = setTimeout(() => {
            redirectTimeoutRef.current = null
            navigate(href)
          }, NAV_AFTER_ANIMATION_MS)
        }
      } else {
        showToast(`Installed "${item.name}"`, 'success')
      }
    } catch {
      showToast(`Failed to install "${item.name}"`, 'error')
    }
  }

  const handleRemove = async (item: MarketplaceItem) => {
    try {
      // Remove all sidebar entries matching this marketplace dashboard
      const href = `/custom-dashboard/${item.id}`
      ;[...sidebarConfig.primaryNav, ...sidebarConfig.secondaryNav]
        .filter(si => si.href === href)
        .forEach(si => removeSidebarItem(si.id))
      // Clean up localStorage cards
      try { localStorage.removeItem(`kubestellar-custom-dashboard-${item.id}-cards`) } catch { /* ok */ }
      await removeItem(item)
      showToast(`Removed "${item.name}"`, 'info')
    } catch {
      showToast(`Failed to remove "${item.name}"`, 'error')
    }
  }

  // #25717 — removing an installed marketplace item permanently deletes the
  // custom dashboard it installed (api.delete in useMarketplace's removeItem),
  // so it needs the same confirm dialog every other destructive action in the
  // repo carries (ClusterGroups, TeamDetail, NamespaceManager).
  const [removeConfirmItem, setRemoveConfirmItem] = useState<MarketplaceItem | null>(null)

  const requestRemove = (item: MarketplaceItem) => setRemoveConfirmItem(item)

  return (
    <div className="space-y-6">
      <DashboardHeader
        title="Marketplace"
        subtitle="Community dashboards, card presets, and themes"
        icon={<Store className="w-5 h-5" />}
        isFetching={isLoading}
        onRefresh={refresh}
        rightExtra={<RotatingTip page="marketplace" />}
      />

      {/* CNCF Progress Banner */}
      {!isLoading && cncfStats.total > 0 && (
        <CNCFProgressBanner stats={cncfStats} />
      )}

      {/* Search and filters */}
      <MarketplaceFilterBar
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        selectedType={selectedType}
        onSelectedTypeChange={setSelectedType}
        selectedTag={selectedTag}
        onSelectedTagChange={setSelectedTag}
        showHelpWanted={showHelpWanted}
        onShowHelpWantedChange={setShowHelpWanted}
        typeCounts={typeCounts}
        allTags={allTags}
        cncfCategories={cncfCategories}
        cncfStats={cncfStats}
        onTypeKeyDown={handleTypeKeyDown}
        onTagKeyDown={handleTagKeyDown}
        searchPlaceholder={t('common.searchMarketplace')}
      />

      {/* View controls */}
      {!isLoading && !error && items.length > 0 && (
        <MarketplaceViewControls
          sortField={sortField}
          sortOrder={sortOrder}
          showHelpWanted={showHelpWanted}
          viewMode={viewMode}
          onToggleSort={toggleSort}
          onViewModeChange={toggleViewMode}
        />
      )}

      {/* Content */}
      {isLoading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <MarketplaceErrorState error={error} isLoading={isLoading} refresh={refresh} />
      ) : items.length === 0 ? (
        <MarketplaceEmptyState hasActiveFilters={!!(searchQuery || selectedTag || selectedType)} />
      ) : showHelpWanted && groupedItems ? (
        // Grouped view for help-wanted items
        <div className="space-y-6">
          {groupedItems
            .filter(([cat]) => !selectedTag || cat === selectedTag)
            .map(([category, categoryItems]) => (
            <div key={category}>
              <div className="flex items-center gap-2 mb-3">
                <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{category}</h3>
                <span className="text-2xs text-muted-foreground/60">{categoryItems.length} {categoryItems.length === 1 ? 'project' : 'projects'}</span>
                <div className="flex-1 h-px bg-border" />
              </div>
              <MarketplaceItemCollection
                items={categoryItems}
                viewMode={viewMode}
                onInstall={handleInstall}
                onRemove={requestRemove}
                isInstalled={isInstalled}
              />
            </div>
          ))}
        </div>
      ) : (
        <MarketplaceItemCollection
          items={sortedItems}
          viewMode={viewMode}
          onInstall={handleInstall}
          onRemove={requestRemove}
          isInstalled={isInstalled}
        />
      )}

      {/* Contribute Footer */}
      <MarketplaceContributeFooter helpWanted={cncfStats.helpWanted} />

      <ConfirmDialog
        isOpen={removeConfirmItem !== null}
        onClose={() => setRemoveConfirmItem(null)}
        onConfirm={() => {
          if (removeConfirmItem) {
            void handleRemove(removeConfirmItem)
            setRemoveConfirmItem(null)
          }
        }}
        title={t('common.marketplaceRemoveTitle')}
        message={t('common.marketplaceRemoveMessage', { name: removeConfirmItem?.name ?? '' })}
        confirmLabel={t('common.remove')}
        cancelLabel={t('common.cancel')}
        variant="danger"
      />
    </div>
  )
}

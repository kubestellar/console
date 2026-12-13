import { Search, Tag, HandHelping } from 'lucide-react'
import type { MarketplaceItemType, CNCFStats } from '../../hooks/useMarketplace'
import { Input } from '../ui/Input'
import { TYPE_LABELS } from './Marketplace.constants'

const filterBtnClass = (active: boolean) =>
  `flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md transition-colors ${
    active
      ? 'bg-primary/15 text-primary font-medium'
      : 'bg-card border border-border text-muted-foreground hover:text-foreground'
  }`

interface MarketplaceFilterBarProps {
  searchQuery: string
  onSearchQueryChange: (value: string) => void
  selectedType: MarketplaceItemType | null
  onSelectedTypeChange: (type: MarketplaceItemType | null) => void
  selectedTag: string | null
  onSelectedTagChange: (tag: string | null) => void
  showHelpWanted: boolean
  onShowHelpWantedChange: (value: boolean) => void
  typeCounts: Record<string, number>
  allTags: string[]
  cncfCategories: string[]
  cncfStats: CNCFStats
  onTypeKeyDown: (e: React.KeyboardEvent, currentType: MarketplaceItemType | null) => void
  onTagKeyDown: (e: React.KeyboardEvent, currentTag: string | null, tagList: string[]) => void
  searchPlaceholder: string
}

/**
 * Search input, type/tag filter buttons, and the help-wanted toggle for the
 * Marketplace page, extracted from Marketplace to reduce complexity (#25799).
 */
export function MarketplaceFilterBar({
  searchQuery,
  onSearchQueryChange,
  selectedType,
  onSelectedTypeChange,
  selectedTag,
  onSelectedTagChange,
  showHelpWanted,
  onShowHelpWantedChange,
  typeCounts,
  allTags,
  cncfCategories,
  cncfStats,
  onTypeKeyDown,
  onTagKeyDown,
  searchPlaceholder }: MarketplaceFilterBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex-1 min-w-[200px] max-w-md">
        <Input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchQueryChange(e.target.value)}
          placeholder={searchPlaceholder}
          leadingIcon={<Search className="w-4 h-4" />}
          inputSize="md"
        />
      </div>

      {/* Type filter */}
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => { onSelectedTypeChange(null); onShowHelpWantedChange(false) }}
          onKeyDown={(e) => onTypeKeyDown(e, null)}
          className={filterBtnClass(!selectedType && !showHelpWanted)}
        >
          All
          <span className="text-2xs ml-0.5 opacity-60">{typeCounts.all}</span>
        </button>
        {(Object.entries(TYPE_LABELS) as [MarketplaceItemType, typeof TYPE_LABELS[MarketplaceItemType]][]).map(([type, { label, icon: Icon }]) => (
          <button
            key={type}
            onClick={() => { onSelectedTypeChange(selectedType === type ? null : type); onShowHelpWantedChange(false) }}
            onKeyDown={(e) => onTypeKeyDown(e, type)}
            className={filterBtnClass(selectedType === type && !showHelpWanted)}
          >
            <Icon className="w-3 h-3" />
            {label}
            <span className="text-2xs ml-0.5 opacity-60">{typeCounts[type]}</span>
          </button>
        ))}

        {cncfStats.helpWanted > 0 && (
          <>
            <div className="w-px h-5 bg-border mx-1" />
            <button
              onClick={() => {
                onShowHelpWantedChange(!showHelpWanted)
                if (!showHelpWanted) {
                  onSelectedTypeChange('card-preset')
                } else {
                  onSelectedTypeChange(null)
                }
              }}
              className={`flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md transition-colors ${
                showHelpWanted
                  ? 'bg-yellow-500/15 text-yellow-400 font-medium'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <HandHelping className="w-3 h-3" />
              Help Wanted
              <span className={`text-2xs ml-0.5 ${showHelpWanted ? 'text-yellow-400/70' : 'text-muted-foreground/60'}`}>
                ({cncfStats.helpWanted})
              </span>
            </button>
          </>
        )}
      </div>

      {/* Tag filter */}
      {!showHelpWanted && (
        <div className="flex flex-wrap items-center gap-1.5">
          {allTags.map(tag => (
            <button
              key={tag}
              onClick={() => onSelectedTagChange(selectedTag === tag ? null : tag)}
              onKeyDown={(e) => onTagKeyDown(e, tag, allTags)}
              className={filterBtnClass(selectedTag === tag)}
            >
              <Tag className="w-3 h-3" />
              {tag}
            </button>
          ))}
        </div>
      )}

      {/* Category filter (shown when help-wanted is active) */}
      {showHelpWanted && cncfCategories.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {cncfCategories.map(cat => (
            <button
              key={cat}
              onClick={() => onSelectedTagChange(selectedTag === cat ? null : cat)}
              onKeyDown={(e) => onTagKeyDown(e, cat, cncfCategories)}
              className={`flex items-center gap-1 px-2 py-1 text-2xs rounded transition-colors ${
                selectedTag === cat
                  ? 'bg-yellow-500/15 text-yellow-400 font-medium'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

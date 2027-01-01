import type { CSSProperties, RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { Moon, Sun, Check, ChevronDown } from 'lucide-react'
import type { Theme } from '../../../lib/themes'
import { themeGroups } from '../../../lib/themes'

const DROPDOWN_MENU_STYLE: CSSProperties = { transform: 'translateZ(0)' }

interface ThemeDropdownProps {
  themeId: string
  themes: Theme[]
  customThemes: Theme[]
  currentTheme: Theme
  isOpen: boolean
  dropdownRef: RefObject<HTMLDivElement | null>
  onToggle: () => void
  onClose: () => void
  onSelectTheme: (id: string) => void
}

export function ThemeDropdown({
  themeId,
  themes,
  customThemes,
  currentTheme,
  isOpen,
  dropdownRef,
  onToggle,
  onClose,
  onSelectTheme,
}: ThemeDropdownProps) {
  const { t } = useTranslation()

  return (
    <div className="relative z-20" ref={dropdownRef}>
      <label id="theme-dropdown-label" className="block text-sm text-muted-foreground mb-2">
        {t('settings.theme.selectTheme')}
      </label>
      <button
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && isOpen) {
            e.stopPropagation()
            onClose()
          }
        }}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-labelledby="theme-dropdown-label"
        className="w-full flex items-center justify-between px-4 py-3 rounded-lg bg-secondary border border-border text-foreground hover:bg-secondary/80 transition-colors"
      >
        <div className="flex items-center gap-3">
          <div className="flex gap-1">
            {/* ai-quality-ignore: theme-preview swatch shows the theme's own brand color */}
            <div
              className="w-3 h-3 rounded-full"
              style={{ backgroundColor: currentTheme.colors.brandPrimary }}
            />
            {/* ai-quality-ignore: theme-preview swatch shows the theme's own brand color */}
            <div
              className="w-3 h-3 rounded-full"
              style={{ backgroundColor: currentTheme.colors.brandSecondary }}
            />
          </div>
          <span>{currentTheme.name}</span>
          {currentTheme.author && (
            <span className="text-xs text-muted-foreground">
              {t('settings.theme.byAuthor', { author: currentTheme.author })}
            </span>
          )}
        </div>
        <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div
          role="listbox"
          aria-labelledby="theme-dropdown-label"
          className="absolute z-dropdown mt-2 w-full max-h-[400px] overflow-y-auto rounded-lg bg-card border border-border shadow-xl"
          style={DROPDOWN_MENU_STYLE}
        >
          {themeGroups.map((group) => (
            <div key={group.name}>
              <div className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider bg-secondary/50 sticky top-0">
                {group.name}
              </div>
              {group.themes.map((tid) => {
                const th = themes.find((item) => item.id === tid)
                if (!th) return null
                const isSelected = themeId === tid
                return (
                  <button
                    key={tid}
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onSelectTheme(tid)
                      onClose()
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation()
                        onClose()
                      }
                    }}
                    className={`w-full flex items-center justify-between px-4 py-3 hover:bg-secondary/50 transition-colors ${
                      isSelected ? 'bg-primary/10' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex gap-1">
                        {/* ai-quality-ignore: theme-preview swatch shows the theme's own brand color */}
                        <div
                          className="w-3 h-3 rounded-full border border-border/50"
                          style={{ backgroundColor: th.colors.brandPrimary }}
                        />
                        {/* ai-quality-ignore: theme-preview swatch shows the theme's own brand color */}
                        <div
                          className="w-3 h-3 rounded-full border border-border/50"
                          style={{ backgroundColor: th.colors.brandSecondary }}
                        />
                        {/* ai-quality-ignore: theme-preview swatch shows the theme's own brand color */}
                        <div
                          className="w-3 h-3 rounded-full border border-border/50"
                          style={{ backgroundColor: th.colors.brandTertiary }}
                        />
                      </div>
                      <div className="text-left">
                        <p className={`text-sm ${isSelected ? 'text-primary font-medium' : 'text-foreground'}`}>
                          {th.name}
                        </p>
                        <p className="text-xs text-muted-foreground">{th.description}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {th.dark ? (
                        <Moon className="w-3 h-3 text-muted-foreground" />
                      ) : (
                        <Sun className="w-3 h-3 text-yellow-400" />
                      )}
                      {isSelected && <Check className="w-4 h-4 text-primary" />}
                    </div>
                  </button>
                )
              })}
            </div>
          ))}
          {customThemes.length > 0 && (
            <div>
              <div className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider bg-secondary/50 sticky top-0">
                {t('settings.theme.marketplaceThemes')}
              </div>
              {customThemes.map((ct) => {
                const isSelected = themeId === ct.id
                return (
                  <button
                    key={ct.id}
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onSelectTheme(ct.id)
                      onClose()
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation()
                        onClose()
                      }
                    }}
                    className={`w-full flex items-center justify-between px-4 py-3 hover:bg-secondary/50 transition-colors ${
                      isSelected ? 'bg-primary/10' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex gap-1">
                        {/* ai-quality-ignore: theme-preview swatch shows the theme's own brand color */}
                        <div
                          className="w-3 h-3 rounded-full border border-border/50"
                          style={{ backgroundColor: ct.colors?.brandPrimary || '#666' }}
                        />
                        {/* ai-quality-ignore: theme-preview swatch shows the theme's own brand color */}
                        <div
                          className="w-3 h-3 rounded-full border border-border/50"
                          style={{ backgroundColor: ct.colors?.brandSecondary || '#666' }}
                        />
                        {/* ai-quality-ignore: theme-preview swatch shows the theme's own brand color */}
                        <div
                          className="w-3 h-3 rounded-full border border-border/50"
                          style={{ backgroundColor: ct.colors?.brandTertiary || '#666' }}
                        />
                      </div>
                      <div className="text-left">
                        <p className={`text-sm ${isSelected ? 'text-primary font-medium' : 'text-foreground'}`}>
                          {ct.name}
                        </p>
                        <p className="text-xs text-muted-foreground">{ct.description}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {ct.dark ? (
                        <Moon className="w-3 h-3 text-muted-foreground" />
                      ) : (
                        <Sun className="w-3 h-3 text-yellow-400" />
                      )}
                      {isSelected && <Check className="w-4 h-4 text-primary" />}
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

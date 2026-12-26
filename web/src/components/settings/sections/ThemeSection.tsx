import { useState, useEffect, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Moon, Sun, Check, Palette, ChevronDown, Trash2 } from 'lucide-react'
import { StatusBadge } from '../../../components/ui/StatusBadge'
import type { Theme } from '../../../lib/themes'
import { themeGroups, getCustomThemes, removeCustomTheme } from '../../../lib/themes'
import { ConfirmDialog } from '../../../lib/modals'
import { useToast } from '../../ui/Toast'
import type { CSSProperties } from 'react'

// Inline style constants
const THEME_SECTION_DIV_STYLE_1: CSSProperties = { isolation: 'isolate' }
const THEME_SECTION_DIV_STYLE_2: CSSProperties = { transform: 'translateZ(0)' }


interface ThemeSectionProps {
  themeId: string
  setTheme: (id: string) => void
  themes: Theme[]
  currentTheme: Theme
}

export function ThemeSection({ themeId, setTheme, themes, currentTheme }: ThemeSectionProps) {
  const { t } = useTranslation()
  const { showToast } = useToast()
  const [themeDropdownOpen, setThemeDropdownOpen] = useState(false)
  const [customThemes, setCustomThemes] = useState<Theme[]>(() => getCustomThemes())
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)

  /** Close the theme dropdown on Escape key or clicks outside */
  const handleDropdownKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      setThemeDropdownOpen(false)
    }
  }, [])

  useEffect(() => {
    if (!themeDropdownOpen) return
    document.addEventListener('keydown', handleDropdownKeyDown)
    return () => document.removeEventListener('keydown', handleDropdownKeyDown)
  }, [themeDropdownOpen, handleDropdownKeyDown])

  useEffect(() => {
    const handler = () => setCustomThemes(getCustomThemes())
    window.addEventListener('kc-custom-themes-changed', handler)
    return () => window.removeEventListener('kc-custom-themes-changed', handler)
  }, [])

  const handleRemoveCustomTheme = (id: string) => {
    try {
      removeCustomTheme(id)
      window.dispatchEvent(new Event('kc-custom-themes-changed'))
      if (id === themeId) {
        setTheme('kubestellar')
      }
    } catch {
      showToast(t('settings.theme.removeFailed', 'Failed to remove theme. Your browser storage may be unavailable.'), 'error')
    }
    setConfirmRemoveId(null)
  }

  return (
    <div id="theme-settings" className="glass rounded-xl p-6 overflow-visible relative z-30" style={THEME_SECTION_DIV_STYLE_1}>
      <div className="flex items-center gap-3 mb-4">
        <div className="p-2 rounded-lg bg-secondary">
          <Palette className="w-5 h-5 text-muted-foreground" />
        </div>
        <div>
          <h2 className="text-lg font-medium text-foreground">{t('settings.theme.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('settings.theme.subtitle')}</p>
        </div>
      </div>

      <div className="space-y-4">
        {/* Current Theme Display */}
        <div className="p-4 rounded-lg bg-secondary/30 border border-border">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-foreground">{currentTheme.name}</p>
              <p className="text-xs text-muted-foreground">{currentTheme.description}</p>
            </div>
            <div className="flex items-center gap-2">
              {currentTheme.dark ? (
                <Moon className="w-4 h-4 text-muted-foreground" />
              ) : (
                <Sun className="w-4 h-4 text-yellow-400" />
              )}
              {/* Color preview dots */}
              <div className="flex gap-1">
                {/* ai-quality-ignore: theme-preview swatch shows the theme's own brand color */}
                <div
                  className="w-3 h-3 rounded-full border border-border"
                  style={{ backgroundColor: currentTheme.colors.brandPrimary }}
                />
                {/* ai-quality-ignore: theme-preview swatch shows the theme's own brand color */}
                <div
                  className="w-3 h-3 rounded-full border border-border"
                  style={{ backgroundColor: currentTheme.colors.brandSecondary }}
                />
                {/* ai-quality-ignore: theme-preview swatch shows the theme's own brand color */}
                <div
                  className="w-3 h-3 rounded-full border border-border"
                  style={{ backgroundColor: currentTheme.colors.brandTertiary }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Theme Selector Dropdown */}
        <div className="relative z-20" ref={dropdownRef}>
          <label id="theme-dropdown-label" className="block text-sm text-muted-foreground mb-2">{t('settings.theme.selectTheme')}</label>
          <button
            onClick={() => setThemeDropdownOpen(!themeDropdownOpen)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && themeDropdownOpen) {
                e.stopPropagation()
                setThemeDropdownOpen(false)
              }
            }}
            aria-haspopup="listbox"
            aria-expanded={themeDropdownOpen}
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
                <span className="text-xs text-muted-foreground">{t('settings.theme.byAuthor', { author: currentTheme.author })}</span>
              )}
            </div>
            <ChevronDown className={`w-4 h-4 transition-transform ${themeDropdownOpen ? 'rotate-180' : ''}`} />
          </button>

          {/* Dropdown Menu */}
          {themeDropdownOpen && (
            <div role="listbox" aria-labelledby="theme-dropdown-label" className="absolute z-dropdown mt-2 w-full max-h-[400px] overflow-y-auto rounded-lg bg-card border border-border shadow-xl" style={THEME_SECTION_DIV_STYLE_2}>
              {themeGroups.map((group) => (
                <div key={group.name}>
                  <div className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider bg-secondary/50 sticky top-0">
                    {group.name}
                  </div>
                  {group.themes.map((tid) => {
                    const t = themes.find((th) => th.id === tid)
                    if (!t) return null
                    const isSelected = themeId === tid
                    return (
                      <button
                        key={tid}
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          setTheme(tid)
                          setThemeDropdownOpen(false)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.stopPropagation()
                            setThemeDropdownOpen(false)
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
                              style={{ backgroundColor: t.colors.brandPrimary }}
                            />
                            {/* ai-quality-ignore: theme-preview swatch shows the theme's own brand color */}
                            <div
                              className="w-3 h-3 rounded-full border border-border/50"
                              style={{ backgroundColor: t.colors.brandSecondary }}
                            />
                            {/* ai-quality-ignore: theme-preview swatch shows the theme's own brand color */}
                            <div
                              className="w-3 h-3 rounded-full border border-border/50"
                              style={{ backgroundColor: t.colors.brandTertiary }}
                            />
                          </div>
                          <div className="text-left">
                            <p className={`text-sm ${isSelected ? 'text-primary font-medium' : 'text-foreground'}`}>
                              {t.name}
                            </p>
                            <p className="text-xs text-muted-foreground">{t.description}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {t.dark ? (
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
                          setTheme(ct.id)
                          setThemeDropdownOpen(false)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.stopPropagation()
                            setThemeDropdownOpen(false)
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

        {/* Quick Theme Buttons */}
        <div>
          <label className="block text-sm text-muted-foreground mb-2">{t('settings.theme.quickSelect')}</label>
          <div className="grid grid-cols-4 gap-2">
            {['kubestellar', 'batman', 'dracula', 'nord', 'tokyo-night', 'cyberpunk', 'matrix', 'kubestellar-light'].map((tid) => {
              const t = themes.find((th) => th.id === tid)
              if (!t) return null
              const isSelected = themeId === tid
              return (
                <button
                  key={tid}
                  onClick={() => setTheme(tid)}
                  title={t.description}
                  className={`flex flex-col items-center gap-1.5 p-3 rounded-lg border transition-all ${
                    isSelected
                      ? 'border-primary bg-primary/10'
                      : 'border-border hover:border-primary/50 hover:bg-secondary/30'
                  }`}
                >
                  <div className="flex gap-0.5">
                    {/* ai-quality-ignore: theme-preview swatch shows the theme's own brand color */}
                    <div
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: t.colors.brandPrimary }}
                    />
                    {/* ai-quality-ignore: theme-preview swatch shows the theme's own brand color */}
                    <div
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: t.colors.brandSecondary }}
                    />
                    {/* ai-quality-ignore: theme-preview swatch shows the theme's own brand color */}
                    <div
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: t.colors.brandTertiary }}
                    />
                  </div>
                  <span className={`text-xs ${isSelected ? 'text-primary font-medium' : 'text-muted-foreground'}`}>
                    {t.name}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Installed Marketplace Themes */}
        {customThemes.length > 0 && (
          <div>
            <label className="block text-sm text-muted-foreground mb-2">{t('settings.theme.marketplaceThemes')}</label>
            <div className="space-y-2">
              {customThemes.map((ct) => {
                const isSelected = themeId === ct.id
                return (
                  <div
                    key={ct.id}
                    className={`flex items-center justify-between p-3 rounded-lg border transition-all ${
                      isSelected ? 'border-primary bg-primary/10' : 'border-border bg-secondary/20'
                    }`}
                  >
                    <button
                      onClick={() => setTheme(ct.id)}
                      className="flex items-center gap-3 flex-1 text-left"
                    >
                      {/* ai-quality-ignore: theme-preview swatches show the custom theme's own brand colors */}
                      <div className="flex gap-1">
                        {/* ai-quality-ignore: theme-preview swatch shows the custom theme's own brand color */}
                        <div className="w-3 h-3 rounded-full border border-border/50" style={{ backgroundColor: ct.colors?.brandPrimary || '#666' }} />
                        {/* ai-quality-ignore: theme-preview swatch shows the custom theme's own brand color */}
                        <div className="w-3 h-3 rounded-full border border-border/50" style={{ backgroundColor: ct.colors?.brandSecondary || '#666' }} />
                        {/* ai-quality-ignore: theme-preview swatch shows the custom theme's own brand color */}
                        <div className="w-3 h-3 rounded-full border border-border/50" style={{ backgroundColor: ct.colors?.brandTertiary || '#666' }} />
                      </div>
                      <div>
                        <p className={`text-sm ${isSelected ? 'text-primary font-medium' : 'text-foreground'}`}>{ct.name}</p>
                        {ct.author && <p className="text-xs text-muted-foreground">{t('settings.theme.byAuthor', { author: ct.author })}</p>}
                      </div>
                      {isSelected && <Check className="w-4 h-4 text-primary ml-1" />}
                    </button>
                    <button
                      onClick={() => setConfirmRemoveId(ct.id)}
                      aria-label={t('common.remove')}
                      className="p-1.5 text-muted-foreground hover:text-red-400 hover:bg-red-950/50 rounded transition-colors"
                      title={t('common.remove')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Theme Features */}
        <div className="flex flex-wrap gap-2 pt-2">
          {currentTheme.starField && (
            <StatusBadge color="purple">
              Star Field
            </StatusBadge>
          )}
          {currentTheme.glowEffects && (
            <StatusBadge color="blue">
              Glow Effects
            </StatusBadge>
          )}
          {currentTheme.gradientAccents && (
            <StatusBadge color="purple">
              Gradients
            </StatusBadge>
          )}
          <span className="px-2 py-1 text-xs rounded bg-secondary text-muted-foreground">
            Font: {currentTheme.font?.family?.split(',')[0]?.replace(/'/g, '') ?? 'System'}
          </span>
        </div>
      </div>

      <ConfirmDialog
        isOpen={confirmRemoveId !== null}
        onClose={() => setConfirmRemoveId(null)}
        onConfirm={() => {
          if (confirmRemoveId) handleRemoveCustomTheme(confirmRemoveId)
        }}
        title={t('settings.theme.removeThemeTitle')}
        message={t('settings.theme.removeThemeMessage')}
        confirmLabel={t('common.remove')}
        cancelLabel={t('actions.cancel')}
        variant="danger"
      />
    </div>
  )
}

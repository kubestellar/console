import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Globe } from 'lucide-react'
import { languages } from '../../lib/i18n'
import { useDropdownKeyNav } from '../../hooks/useDropdownKeyNav'

const LANGUAGE_MENU_SELECTOR = 'button:not([disabled])'

/**
 * Keys the language submenu handles itself. All of them stop propagation so
 * the enclosing profile dropdown's roving-focus handler does not move focus
 * out of the submenu while it is open (ArrowDown/Home/End were bubbling to
 * it and pulling focus to the dropdown item below the submenu).
 */
const LANGUAGE_MENU_NAV_KEYS = new Set([
  'ArrowDown',
  'ArrowUp',
  'Home',
  'End',
  'Escape',
])

interface OrgSwitcherProps {
  activeLanguageCode: string
  currentLanguage: (typeof languages)[number]
  onLanguageChange: (langCode: string) => void
  isOpen: boolean
  languageLabel: string
}

export function OrgSwitcher({
  activeLanguageCode,
  currentLanguage,
  onLanguageChange,
  isOpen,
  languageLabel,
}: OrgSwitcherProps) {
  const [showLanguageSubmenu, setShowLanguageSubmenu] = useState(false)
  const languageMenuKeyNav = useDropdownKeyNav(() => setShowLanguageSubmenu(false))
  const submenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isOpen) {
      setShowLanguageSubmenu(false)
    }
  }, [isOpen])

  // Move focus into the submenu when it opens - the trigger sits outside the
  // menu container, so without this the menu's onKeyDown never receives arrow
  // keys after a click. Prefers the active language, falling back to the
  // first entry.
  useEffect(() => {
    if (!showLanguageSubmenu) return
    const preferred = submenuRef.current?.querySelector<HTMLElement>(`[data-lang-code="${activeLanguageCode}"]`)
    const target = preferred ?? submenuRef.current?.querySelector<HTMLElement>(LANGUAGE_MENU_SELECTOR)
    target?.focus()
  }, [showLanguageSubmenu, activeLanguageCode])

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setShowLanguageSubmenu(!showLanguageSubmenu)}
        aria-haspopup="menu"
        aria-expanded={showLanguageSubmenu}
        className="w-full flex items-center gap-3 px-2 py-1.5 text-sm hover:bg-secondary rounded-lg transition-colors"
      >
        <Globe className="w-4 h-4 text-muted-foreground" />
        <span className="text-muted-foreground">{languageLabel}</span>
        <span className="text-foreground flex items-center gap-1.5">
          <span>{currentLanguage.flag}</span>
          <span>{currentLanguage.name}</span>
        </span>
        <ChevronDown className={`w-3 h-3 ml-auto text-muted-foreground transition-transform ${showLanguageSubmenu ? 'rotate-180' : ''}`} />
      </button>
      {showLanguageSubmenu && (
        <div
          ref={submenuRef}
          role="menu"
          aria-label={languageLabel}
          onKeyDown={(e) => {
            languageMenuKeyNav(e)
            // Keys the submenu owns must not reach the profile dropdown's
            // own key navigation: Escape would dismiss the whole dropdown,
            // ArrowDown/Home/End would move focus back into it.
            if (LANGUAGE_MENU_NAV_KEYS.has(e.key)) e.stopPropagation()
          }}
          className="mt-1 ml-6 space-y-0.5 border-l-2 border-border pl-3"
        >
          {languages.map((lang) => (
            <button
              type="button"
              role="menuitem"
              key={lang.code}
              data-lang-code={lang.code}
              onClick={() => onLanguageChange(lang.code)}
              className={`w-full flex items-center gap-2 px-2 py-1.5 text-sm rounded-lg transition-colors ${
                activeLanguageCode === lang.code
                  ? 'bg-purple-900 text-foreground'
                  : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
              }`}
            >
              <span>{lang.flag}</span>
              <span>{lang.name}</span>
              {activeLanguageCode === lang.code && (
                <Check className="w-3 h-3 ml-auto text-purple-400" />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

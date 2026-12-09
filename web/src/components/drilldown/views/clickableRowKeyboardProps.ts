import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

/**
 * Keyboard activation + focus wiring for the clickable div rows the drilldown
 * views render (#25614): without role/tabIndex/onKeyDown the rows cannot be
 * focused via Tab or activated via Enter/Space. Same idiom as
 * web/src/lib/cards/CardListItem.tsx.
 */
export function clickableRowKeyboardProps(onClick: () => void, ariaExpanded?: boolean) {
  return {
    role: 'button' as const,
    tabIndex: 0,
    'aria-expanded': ariaExpanded,
    onKeyDown: (e: ReactKeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onClick()
      }
    },
  }
}

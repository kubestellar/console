import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

/**
 * Keyboard activation + focus wiring for clickable card-shaped divs
 * (#25614/#25619): without role/tabIndex/onKeyDown the card cannot be
 * focused via Tab or activated via Enter/Space. Same idiom as
 * web/src/lib/cards/CardListItem.tsx, factored so card families can share it.
 */
export function clickableCardKeyboardProps(onSelect: () => void) {
  return {
    role: 'button' as const,
    tabIndex: 0,
    onKeyDown: (e: ReactKeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onSelect()
      }
    },
  }
}

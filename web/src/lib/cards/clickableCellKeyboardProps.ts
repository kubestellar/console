import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

/**
 * Keyboard activation + focus wiring for clickable table cells and rows
 * (`<th onClick>` sort headers, `<tr onClick>` drill rows) in the card
 * tables (#25614/#25625): tables have no native interactive cells, so the
 * sort header and the row need role="button" + tabIndex + Enter/Space
 * activation to be reachable by keyboard. Same idiom as CardListItem.
 */
export function clickableCellKeyboardProps(onActivate: () => void) {
  return {
    role: 'button' as const,
    tabIndex: 0,
    onKeyDown: (e: ReactKeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onActivate()
      }
    },
  }
}

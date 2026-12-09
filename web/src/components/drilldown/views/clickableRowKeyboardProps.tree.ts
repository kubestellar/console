import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

/**
 * Keyboard activation + focus wiring for the clickable div rows and section
 * headers the cluster resource tree renders (#25614/#25618): without it the
 * rows cannot be focused via Tab or activated via Enter/Space. Tree section
 * headers additionally publish their collapsed state via aria-expanded.
 */
export function treeRowKeyboardProps(onActivate: () => void, ariaExpanded?: boolean) {
  return {
    role: 'button' as const,
    tabIndex: 0,
    'aria-expanded': ariaExpanded,
    onKeyDown: (e: ReactKeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onActivate()
      }
    },
  }
}

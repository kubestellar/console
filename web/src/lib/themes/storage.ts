/**
 * Theme storage utilities for custom themes
 */

import type { Theme } from './types'
import { STORAGE_KEY_CUSTOM_THEMES } from '../constants/storage'
import { safeGetJSON, safeSetJSON } from '../safeLocalStorage'

export function getCustomThemes(): Theme[] {
  // safeGetJSON returns the fallback ([] here) for a missing key, a denied
  // read, and an unparseable value, so the read needs no try/catch of its
  // own (issue #26443: the campaign that promised this left the read raw).
  return safeGetJSON<Theme[]>(STORAGE_KEY_CUSTOM_THEMES, [])
}

export function addCustomTheme(theme: Theme): void {
  const customs = getCustomThemes().filter(t => t.id !== theme.id)
  customs.push(theme)
  safeSetJSON(STORAGE_KEY_CUSTOM_THEMES, customs)
}

export function removeCustomTheme(themeId: string): void {
  const customs = getCustomThemes().filter(t => t.id !== themeId)
  safeSetJSON(STORAGE_KEY_CUSTOM_THEMES, customs)
}

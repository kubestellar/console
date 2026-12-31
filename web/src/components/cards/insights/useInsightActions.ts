/**
 * Hook for managing insight acknowledgement and dismissal state.
 *
 * - Acknowledged insights persist in localStorage across sessions
 * - Dismissed insights persist only in sessionStorage (current session)
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useToast } from '../../ui/Toast'

/** localStorage key for acknowledged insight IDs */
const INSIGHT_ACKNOWLEDGE_KEY = 'acknowledged-insights'
/** sessionStorage key for dismissed insight IDs (session only) */
const INSIGHT_DISMISS_KEY = 'dismissed-insights-session'

export interface InsightActionResult {
  ok: boolean
  error: string | null
}

type ErrorCallback = (errorMessage: string) => void

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function loadSet(
  getStorage: () => Storage,
  key: string,
  onError?: ErrorCallback,
): Set<string> {
  try {
    const raw = getStorage().getItem(key)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      console.warn(`[useInsightActions] Invalid data in ${key}: expected array, got ${typeof parsed}`)
      return new Set()
    }
    return new Set(parsed.filter((v): v is string => typeof v === 'string'))
  } catch (err: unknown) {
    console.error(`[useInsightActions] Failed to load ${key} from storage:`, err)
    onError?.(toErrorMessage(err))
    return new Set()
  }
}

function saveSet(
  getStorage: () => Storage,
  key: string,
  set: Set<string>,
  onError?: ErrorCallback,
): InsightActionResult {
  try {
    getStorage().setItem(key, JSON.stringify(Array.from(set)))
    return { ok: true, error: null }
  } catch (err: unknown) {
    const errorMessage = toErrorMessage(err)
    console.error(`[useInsightActions] Failed to save ${key} to storage:`, err)
    onError?.(errorMessage)
    return { ok: false, error: errorMessage }
  }
}

export function useInsightActions() {
  const { t } = useTranslation('cards')
  const { showToast } = useToast()
  const loadErrorRef = useRef<string | null>(null)

  const [acknowledgedIds, setAcknowledgedIds] = useState<Set<string>>(
    () => loadSet(() => localStorage, INSIGHT_ACKNOWLEDGE_KEY, (err) => { loadErrorRef.current = err })
  )
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(
    () => loadSet(() => sessionStorage, INSIGHT_DISMISS_KEY, (err) => { loadErrorRef.current = err })
  )
  const [error, setError] = useState<string | null>(() => loadErrorRef.current)

  // Track latest sets in refs so storage persistence and toast side effects
  // run outside React state updaters (safe under StrictMode double-invocation).
  const acknowledgedRef = useRef<Set<string>>(acknowledgedIds)
  const dismissedRef = useRef<Set<string>>(dismissedIds)

  useEffect(() => {
    if (loadErrorRef.current !== null) {
      showToast(t('insights.failedToLoadPreferences'), 'warning')
    }
  }, [t, showToast])

  const clearError = useCallback(() => {
    setError(null)
  }, [])

  const acknowledgeInsight = useCallback((id: string): InsightActionResult => {
    const next = new Set(acknowledgedRef.current)
    next.add(id)
    acknowledgedRef.current = next
    setAcknowledgedIds(next)

    const result = saveSet(
      () => localStorage,
      INSIGHT_ACKNOWLEDGE_KEY,
      next,
      () => showToast(t('insights.failedToSave'), 'error'),
    )
    setError(result.error)
    return result
  }, [showToast, t])

  const dismissInsight = useCallback((id: string): InsightActionResult => {
    const next = new Set(dismissedRef.current)
    next.add(id)
    dismissedRef.current = next
    setDismissedIds(next)

    const result = saveSet(
      () => sessionStorage,
      INSIGHT_DISMISS_KEY,
      next,
      () => showToast(t('insights.failedToSave'), 'error'),
    )
    setError(result.error)
    return result
  }, [showToast, t])

  const runInsightAction = useCallback(async (
    action: () => unknown | Promise<unknown>,
  ): Promise<InsightActionResult> => {
    try {
      await Promise.resolve().then(action)
      setError(null)
      return { ok: true, error: null }
    } catch (err: unknown) {
      const errorMessage = toErrorMessage(err)
      console.error('[useInsightActions] Failed to execute insight action:', err)
      setError(errorMessage)
      showToast(t('insights.failedToRunAction'), 'error')
      return { ok: false, error: errorMessage }
    }
  }, [showToast, t])

  const isAcknowledged = (id: string) => acknowledgedIds.has(id)
  const isDismissed = (id: string) => dismissedIds.has(id)

  const acknowledgedCount = acknowledgedIds.size

  return {
    acknowledgeInsight,
    dismissInsight,
    runInsightAction,
    isAcknowledged,
    isDismissed,
    acknowledgedCount,
    error,
    clearError,
  }
}

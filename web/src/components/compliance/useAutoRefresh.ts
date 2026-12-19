import { useEffect, useRef, useState } from 'react'

/** Matches the "Auto-refresh every 30s" tooltip on the DashboardHeader switch. */
const AUTO_REFRESH_INTERVAL_MS = 30_000

/** Calls `refresh` on an interval while the dashboard's auto-refresh switch is on. */
export function useAutoRefresh(enabled: boolean, refresh: () => void, intervalMs = AUTO_REFRESH_INTERVAL_MS) {
  const refreshRef = useRef(refresh)
  useEffect(() => {
    refreshRef.current = refresh
  })

  useEffect(() => {
    if (!enabled) return
    const id = setInterval(() => refreshRef.current(), intervalMs)
    return () => clearInterval(id)
  }, [enabled, intervalMs])
}

/**
 * True only until data has loaded once. Use it for the full-page spinner, so that
 * a refresh keeps the current data on screen.
 */
export function useFirstLoad(loading: boolean, error: string | null): boolean {
  const [hasLoaded, setHasLoaded] = useState(false)
  if (!loading && !error && !hasLoaded) setHasLoaded(true)
  return loading && !hasLoaded
}

import { useEffect, useRef } from 'react'
import { emitDashboardLoaded } from '../../lib/analytics'
import { subscribeToInteraction } from '../../lib/analytics-core-state'

/**
 * Fires ksc_dashboard_loaded once per dashboard render, after both of the
 * conditions that make the count real hold:
 *
 * 1. The dashboard content has settled (the skeleton cleared, or the first
 *    data load finished when there is no skeleton phase — see
 *    hasDashboardSettled). Emits the settled card count, not the locally
 *    seeded default set a fresh browser shows before the API responds.
 * 2. The analytics interaction gate has opened. The event fires at mount,
 *    before the first mousedown/keydown/scroll, and send() drops pre-gate
 *    events outright; the emit is held in a subscription and released the
 *    moment userHasInteracted flips true, so a direct landing (hard load or
 *    refresh onto the dashboard route) is still counted.
 *
 * Keyed by dashboard id: navigating away and back re-fires (a new load),
 * while refresh toggles and data refetches — which re-render the same
 * settled dashboard — do not.
 */
export function useDashboardLoadedTracking(
  dashboardId: string,
  hasSettled: boolean,
  cardCount: number,
  isCustom: boolean,
) {
  const loadedDashboardRef = useRef<string | null>(null)

  useEffect(() => {
    if (!hasSettled) return
    if (loadedDashboardRef.current === dashboardId) return
    loadedDashboardRef.current = dashboardId

    const unsubscribe = subscribeToInteraction(() => {
      emitDashboardLoaded(dashboardId, cardCount, isCustom)
    })
    return unsubscribe
    // cardCount/isCustom are read only at the moment the gate opens; a
    // later settle of the same dashboard must not re-fire the event.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSettled, dashboardId])
}

/**
 * React hooks over the ConsoleConfiguration cluster-defaults snapshot
 * (GitOps RFC Track 2, issue #25990).
 *
 * useConsoleConfigurationDashboardCards returns the fallbackCards a
 * dashboard should pass into the persistence path: the declared default
 * when the active declaration lists the dashboard id, the compiled-in
 * default otherwise. A saved per-browser layout still wins —
 * loadDashboardCardsFromStorage only consults the fallback when
 * localStorage has no valid entry for the storage key, so the
 * browser-local-over-declaration precedence (contract rule 1) holds
 * without touching the 29 per-dashboard components.
 */
import { useEffect, useSyncExternalStore } from 'react'
import {
  consoleConfigurationStore,
  EMPTY_CONSOLE_CONFIGURATION,
  initConsoleConfiguration,
  type ConsoleConfigurationSnapshot,
} from '../lib/consoleConfiguration'
import type { DashboardCardPlacement } from '../lib/dashboards/types'

/** The loaded cluster-defaults snapshot (empty until the fetch lands). */
export function useConsoleConfiguration(): ConsoleConfigurationSnapshot {
  return useSyncExternalStore(
    consoleConfigurationStore.subscribe,
    consoleConfigurationStore.getSnapshot,
    () => EMPTY_CONSOLE_CONFIGURATION,
  )
}

/**
 * Fallback cards for one dashboard: the declaration's default when it
 * lists the dashboard id (rule 2: replace the compiled-in default for
 * listed ids only), the compiled-in default otherwise. Consumers pass
 * this where they pass their hardcoded default list today.
 *
 * The returned array is stable per snapshot: useSyncExternalStore hands
 * back the same object identity until a new snapshot loads, so this is
 * safe as a useEffect/useMemo dependency.
 */
export function useConsoleConfigurationDashboardCards(
  dashboardId: string,
  compiledInCards: DashboardCardPlacement[],
): DashboardCardPlacement[] {
  const snapshot = useConsoleConfiguration()
  if (!dashboardId) return compiledInCards
  const declared = snapshot.dashboards[dashboardId]
  if (snapshot.hasActiveDeclaration && declared && declared.cards.length > 0) {
    // The wire shape is the registry's (cardType + full x/y position);
    // the dashboards persistence path wants the legacy placement shape
    // (type + w/h) its compiled-in defaults already use.
    return declared.cards.map((card) => ({
      ...(card.id ? { id: card.id } : {}),
      type: card.cardType,
      title: card.title,
      config: card.config,
      position: { w: card.position?.w || 4, h: card.position?.h || 2 },
    }))
  }
  return compiledInCards
}

/**
 * Boot component: loads the cluster-defaults snapshot once per page
 * load, inside the auth provider so authFetch can attach the JWT.
 * Mirrors SettingsSyncInit's placement in FullDashboardApp.
 */
export function ConsoleConfigurationInit(): null {
  useEffect(() => {
    void initConsoleConfiguration()
  }, [])
  return null
}

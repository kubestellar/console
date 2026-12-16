/**
 * Landing-dashboard default cards (issue #25883).
 *
 * The main dashboard and the Clusters page read their default card lists at
 * module-eval time (they seed the in-memory dashboard cache and the stored
 * layout fallback), and both are part of the eager entry graph. Importing the
 * ./index barrel for that pulled all ~60 dashboard config modules into the
 * entry chunk. This module carries only the two configs those call sites
 * need, plus the same default-card helpers the barrel exports, so the rest
 * of the registry loads lazily behind the pages that actually use it.
 */

import type { UnifiedDashboardConfig } from '../../lib/unified/types'
import { mainDashboardConfig } from './main'
import { clustersDashboardConfig } from './clusters'

/** The landing dashboards whose defaults are needed before any lazy chunk loads. */
const LANDING_DASHBOARD_CONFIGS: Record<string, UnifiedDashboardConfig> = {
  main: mainDashboardConfig,
  clusters: clustersDashboardConfig,
}

/** Get the default card list for a landing dashboard ('main' or 'clusters'). */
export function getLandingDefaultCards(dashboardId: string): Array<{ id?: string; type: string; title?: string; position: { w: number; h: number } }> {
  const config = LANDING_DASHBOARD_CONFIGS[dashboardId]
  if (!config?.cards) return []

  return config.cards.map(card => ({
    ...(card.id ? { id: card.id } : {}),
    type: card.cardType,
    title: card.title,
    position: { w: card.position?.w || 4, h: card.position?.h || 2 },
  }))
}

/**
 * Get default cards for a landing dashboard in the Dashboard.tsx format.
 * Converts from UnifiedDashboardConfig.cards to { id, card_type, config, position }.
 */
export function getLandingDefaultCardsForDashboard(dashboardId: string): Array<{ id: string; card_type: string; config: Record<string, unknown>; position: { x: number; y: number; w: number; h: number } }> {
  const config = LANDING_DASHBOARD_CONFIGS[dashboardId]
  if (!config?.cards) return []

  return config.cards.map((card, index) => ({
    id: card.id || `default-${index}`,
    card_type: card.cardType,
    config: {},
    position: {
      x: card.position?.x ?? (index % 3) * 4,
      y: card.position?.y ?? Math.floor(index / 3) * 3,
      w: card.position?.w || 4,
      h: card.position?.h || 2,
    },
  }))
}

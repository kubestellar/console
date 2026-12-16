/**
 * Dashboard card-counts drift guard (issue #25883).
 *
 * DASHBOARD_CARD_COUNTS exists so the sidebar badge and the getting-started
 * banner can show per-dashboard card counts without importing the full
 * dashboard config registry (which would pull all ~60 config modules into
 * the eager entry chunk). The numbers are copies of each config's default
 * card count under getSidebarCardCount semantics (cards length, first tab's
 * cards length as fallback), so this suite fails the moment a config change
 * and the counts map drift apart.
 */
import { describe, it, expect } from 'vitest'

import { DASHBOARD_CONFIGS } from '../index'
import { DASHBOARD_CARD_COUNTS, DASHBOARD_COUNT, getDashboardCardCount } from '../dashboardCardCounts'
import { getSidebarCardCount } from '../../../components/layout/sidebarCardCount'

describe('DASHBOARD_CARD_COUNTS', () => {
  it('covers exactly the dashboard ids in DASHBOARD_CONFIGS', () => {
    const registryIds = Object.keys(DASHBOARD_CONFIGS).sort()
    const countIds = Object.keys(DASHBOARD_CARD_COUNTS).sort()
    expect(countIds).toEqual(registryIds)
  })

  it('every count matches getSidebarCardCount on the real config', () => {
    for (const [id, config] of Object.entries(DASHBOARD_CONFIGS)) {
      expect(
        DASHBOARD_CARD_COUNTS[id],
        `count for '${id}' drifted from its config`
      ).toBe(getSidebarCardCount(config))
    }
  })

  it('DASHBOARD_COUNT matches the registry size', () => {
    expect(DASHBOARD_COUNT).toBe(Object.keys(DASHBOARD_CONFIGS).length)
  })

  it('getDashboardCardCount mirrors getSidebarCardCount semantics', () => {
    expect(getDashboardCardCount('main')).toBe(getSidebarCardCount(DASHBOARD_CONFIGS['main']))
    expect(getDashboardCardCount('unknown-id')).toBeNull()
    expect(getDashboardCardCount(undefined)).toBeNull()
  })
})

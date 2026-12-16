/**
 * Cluster-declared Console defaults (GitOps Integration RFC Track 2).
 *
 * Reads GET /api/console-configuration — the resolved ConsoleConfiguration
 * declaration the backend reconciler maintains (pkg/consoleconfig) — and
 * exposes the declared dashboard defaults to the stock-default path.
 *
 * Contract rule 1 (docs/plans/GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md):
 * a declaration is a DEFAULT, never an override. The merge points that
 * consume this module apply declared values only when the browser has
 * nothing saved locally — a per-browser layout or per-user setting always
 * wins. Nothing here writes to any per-user store.
 */

import { useEffect, useState } from 'react'
import { fetchJson } from '../fetchJson'
import type { DashboardCardPlacement } from '../dashboards/types'

/** Card placement in the CRD shape the API serves. */
export interface ClusterCardPlacement {
  id: string
  cardType: string
  title?: string
  config?: Record<string, unknown>
  position?: { w: number; h: number; x?: number; y?: number }
}

/** One declared dashboard default, indexed by its per-browser storage key. */
export interface ClusterDashboardDefault {
  id: string
  storageKey: string
  cards: ClusterCardPlacement[]
}

/** Safe global settings defaults; per-user values always win. */
export interface ClusterSettingsDefaults {
  theme?: string
  aiMode?: string
  defaultDashboard?: string
  tourCompleted?: boolean
  refreshIntervalSeconds?: number
}

/** Mission Control navigation display defaults. */
export interface ClusterMissionControlDefaults {
  groupByController?: boolean
  showSyncState?: boolean
}

/** The read-only snapshot served by GET /api/console-configuration. */
export interface ClusterConsoleConfiguration {
  active: boolean
  source?: { name?: string; generation?: number; appliedAt?: string }
  dashboards?: ClusterDashboardDefault[]
  presets?: Record<string, { id: string; enabled: boolean; pinned?: boolean }>
  settings?: ClusterSettingsDefaults
  missionControl?: ClusterMissionControlDefaults
}

/** The console-configuration endpoint (Go backend in-cluster; Netlify
 * function serves the demo declaration on hosted previews). */
const CONSOLE_CONFIGURATION_ENDPOINT = '/api/console-configuration'

let cached: ClusterConsoleConfiguration | null = null
let inflight: Promise<ClusterConsoleConfiguration | null> | null = null

/**
 * Fetch the cluster declaration once per page load. Returns null when no
 * declaration is active or the endpoint is unavailable — callers fail open
 * to their compiled-in defaults (never throw, never block first paint).
 */
export function fetchClusterConsoleConfiguration(): Promise<ClusterConsoleConfiguration | null> {
  if (cached) return Promise.resolve(cached)
  if (!inflight) {
    inflight = fetchJson<ClusterConsoleConfiguration>(CONSOLE_CONFIGURATION_ENDPOINT)
      .then((result) => {
        if (result.data && result.data.active) {
          cached = result.data
          return result.data
        }
        return null
      })
      .catch(() => null)
      .finally(() => {
        inflight = null
      })
  }
  return inflight
}

/** Test hook: reset the module cache between tests. */
export function resetClusterConsoleConfigurationCacheForTests(): void {
  cached = null
  inflight = null
}

/** A DashboardCardPlacement that may carry declared grid coordinates — the
 * compiled-in configs pass x/y at runtime even though the base placement
 * type only promises w/h. */
export interface DeclaredCardPlacement extends DashboardCardPlacement {
  position?: { w: number; h: number; x?: number; y?: number }
}

/**
 * Convert a declared card placement (CRD shape) to the frontend's
 * DashboardCardPlacement shape, preserving declared grid coordinates.
 */
export function toDashboardCardPlacement(card: ClusterCardPlacement): DeclaredCardPlacement {
  return {
    id: card.id,
    type: card.cardType,
    title: card.title,
    config: card.config || {},
    position: card.position
      ? { w: card.position.w, h: card.position.h, x: card.position.x, y: card.position.y }
      : undefined,
  }
}

/**
 * React hook: the declared default placements for the dashboard persisted
 * under `storageKey`, or null while unknown (not fetched yet / not declared).
 *
 * The consumer decides precedence — this hook only reports what the cluster
 * declares; it never reads or writes the browser's own layout.
 */
export function useClusterDefaultCards(storageKey: string): DeclaredCardPlacement[] | null {
  const [placements, setPlacements] = useState<DeclaredCardPlacement[] | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchClusterConsoleConfiguration()
      .then((configuration) => {
        if (cancelled) return
        const declared = configuration?.dashboards?.find((dashboard) => dashboard.storageKey === storageKey)
        setPlacements(declared ? declared.cards.map(toDashboardCardPlacement) : null)
      })
      .catch(() => {
        if (!cancelled) setPlacements(null)
      })
    return () => {
      cancelled = true
    }
  }, [storageKey])

  return placements
}

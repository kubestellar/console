/**
 * Cluster-defaults read path for ConsoleConfiguration (GitOps RFC Track
 * 2, issue #25990).
 *
 * The backend reconciler (pkg/consoleconfig) resolves cluster-scoped
 * ConsoleConfiguration declarations into a snapshot served at
 * GET /api/console-configuration (Go: pkg/api/handlers/consoleconfig;
 * Netlify twin: web/netlify/functions/console-configuration.mts, which
 * serves the demo declaration). This module fetches that snapshot and
 * merges it UNDER browser-local preferences — the client-side half of
 * contract rule 1 (browser-local-over-declaration precedence):
 *
 *   - dashboard defaults feed the fallbackCards path: a layout the user
 *     saved (per-browser localStorage keyed by the dashboard's
 *     storageKey) always wins; the declaration replaces the compiled-in
 *     default only for the dashboard ids it lists (rule 2);
 *   - first-visit settings defaults (theme, aiMode, defaultDashboard,
 *     tour, refresh) apply only when the user has no local value.
 *
 * Nothing here writes to any per-user store: the merge is computed at
 * read time and handed to consumers as plain values.
 */
import { authFetch } from './api'
import { safeGetItem } from './utils/localStorage'
import {
  STORAGE_KEY_AI_MODE,
  STORAGE_KEY_THEME,
  STORAGE_KEY_TOUR_COMPLETED,
} from './constants'
import type { DashboardCardPlacement, UnifiedDashboardConfig } from './unified/types'

/** Fetch timeout for the read path (ms). */
const CONSOLE_CONFIG_FETCH_TIMEOUT_MS = 5_000

/** Wire shape of GET /api/console-configuration. */
export interface ConsoleConfigurationSnapshot {
  hasActiveDeclaration: boolean
  dashboards: Record<string, ConsoleConfigurationDashboard>
  presets: Record<string, ConsoleConfigurationPreset>
  settings: ConsoleConfigurationSettings
  missionControl: ConsoleConfigurationMissionControl
  sourceName: string
  sourceGeneration: number
}

export interface ConsoleConfigurationDashboard {
  id: string
  cards: DashboardCardPlacement[]
  storageKeyOverride?: string
}

export interface ConsoleConfigurationPreset {
  id: string
  enabled: boolean
  pinned?: boolean
}

export interface ConsoleConfigurationSettings {
  theme?: string
  aiMode?: string
  defaultDashboard?: string
  tourCompleted?: boolean
  refreshIntervalSeconds?: number
}

export interface ConsoleConfigurationMissionControl {
  groupByController?: boolean
  showSyncState?: boolean
}

/** The snapshot with no active declaration: every consumer keeps its
 * compiled-in default. Shared so callers can distinguish "fetched, none
 * active" from "not fetched yet". */
export const EMPTY_CONSOLE_CONFIGURATION: ConsoleConfigurationSnapshot = {
  hasActiveDeclaration: false,
  dashboards: {},
  presets: {},
  settings: {},
  missionControl: {},
  sourceName: '',
  sourceGeneration: 0,
}

/** localStorage keys the first-visit settings defaults consult — the
 * same keys settingsSync.ts maps onto AllSettings fields, so "the user
 * has a local value" means exactly what the settings UI persists. */
const SETTINGS_LOCAL_KEYS = {
  theme: STORAGE_KEY_THEME,
  aiMode: STORAGE_KEY_AI_MODE,
  tourCompleted: STORAGE_KEY_TOUR_COMPLETED,
} as const

/** Parse a snapshot payload defensively: an unexpected shape (proxy HTML,
 * partial deploy) degrades to the no-declaration snapshot rather than
 * throwing at boot. */
export function parseConsoleConfiguration(raw: unknown): ConsoleConfigurationSnapshot {
  if (typeof raw !== 'object' || raw === null) return EMPTY_CONSOLE_CONFIGURATION
  const value = raw as Partial<ConsoleConfigurationSnapshot>
  if (value.hasActiveDeclaration !== true) return EMPTY_CONSOLE_CONFIGURATION
  return {
    hasActiveDeclaration: true,
    dashboards: isRecord(value.dashboards) ? value.dashboards : {},
    presets: isRecord(value.presets) ? value.presets : {},
    settings: isRecord(value.settings) ? value.settings : {},
    missionControl: isRecord(value.missionControl) ? value.missionControl : {},
    sourceName: typeof value.sourceName === 'string' ? value.sourceName : '',
    sourceGeneration: typeof value.sourceGeneration === 'number' ? value.sourceGeneration : 0,
  }
}

function isRecord(value: unknown): value is Record<string, never> {
  return typeof value === 'object' && value !== null
}

/** Fetch the cluster-defaults snapshot. Never throws: any failure
 * (offline, 401 before login, timeout) returns the no-declaration
 * snapshot so the console keeps its compiled-in defaults. */
export async function fetchConsoleConfiguration(): Promise<ConsoleConfigurationSnapshot> {
  try {
    const response = await authFetch('/api/console-configuration', {
      signal: AbortSignal.timeout(CONSOLE_CONFIG_FETCH_TIMEOUT_MS),
    })
    if (!response.ok) return EMPTY_CONSOLE_CONFIGURATION
    return parseConsoleConfiguration(await response.json())
  } catch {
    return EMPTY_CONSOLE_CONFIGURATION
  }
}

/**
 * Declared dashboard default for one dashboard id, or the compiled-in
 * default when the declaration does not list it (rule 2: replace only
 * the listed ids).
 *
 * The returned placements feed the `fallbackCards` argument of
 * loadDashboardCardsFromStorage: a saved per-browser layout still wins,
 * because that function only reads the fallback when localStorage has
 * no valid entry for the storage key.
 */
export async function declaredDashboardCards(
  snapshot: ConsoleConfigurationSnapshot,
  dashboardId: string,
): Promise<DashboardCardPlacement[]> {
  const declared = snapshot.dashboards[dashboardId]
  if (snapshot.hasActiveDeclaration && declared && Array.isArray(declared.cards) && declared.cards.length > 0) {
    return declared.cards
  }
  const compiledIn = await compiledInDashboardConfig(dashboardId)
  return compiledIn?.cards ?? []
}

/**
 * Compiled-in dashboard config, loaded lazily. The ./index barrel
 * carries all ~60 dashboard config modules and this module sits in the
 * eager entry graph (AppRoutes imports the hooks that import this), so
 * a static import pulled the registry into the entry chunk (issue
 * #25883). The lazy-seam rule for this file: `config/dashboards/index`
 * is only ever imported dynamically.
 */
async function compiledInDashboardConfig(dashboardId: string): Promise<UnifiedDashboardConfig | undefined> {
  const { getDashboardConfig } = await import('../config/dashboards')
  return getDashboardConfig(dashboardId)
}

/**
 * First-visit settings defaults: each declared default applies only
 * when the user has no local value for it (contract rule 1, the
 * browser-local-over-declaration precedence the issue names as this
 * merge point's enforcement). A local value — even one that differs —
 * wins; the declaration changes only what a first-visit user sees.
 */
export interface MergedSettingsDefaults {
  theme: string | undefined
  aiMode: string | undefined
  defaultDashboard: string | undefined
  tourCompleted: boolean | undefined
  refreshIntervalSeconds: number | undefined
}

export function mergeSettingsDefaults(
  snapshot: ConsoleConfigurationSnapshot,
  hasLocalValue: (key: 'theme' | 'aiMode' | 'tourCompleted' | 'defaultDashboard' | 'refreshInterval') => boolean = hasLocalSetting,
): MergedSettingsDefaults {
  if (!snapshot.hasActiveDeclaration) {
    return {
      theme: undefined,
      aiMode: undefined,
      defaultDashboard: undefined,
      tourCompleted: undefined,
      refreshIntervalSeconds: undefined,
    }
  }
  const declared = snapshot.settings
  return {
    theme: hasLocalValue('theme') ? undefined : declared.theme || undefined,
    aiMode: hasLocalValue('aiMode') ? undefined : declared.aiMode || undefined,
    defaultDashboard: hasLocalValue('defaultDashboard')
      ? undefined
      : declared.defaultDashboard || undefined,
    tourCompleted: hasLocalValue('tourCompleted') ? undefined : declared.tourCompleted,
    refreshIntervalSeconds: hasLocalValue('refreshInterval')
      ? undefined
      : declared.refreshIntervalSeconds,
  }
}

/** Default local-value probe: reads the localStorage keys the settings
 * UI persists (settingsSync's LS_KEYS). defaultDashboard and refresh
 * have no dedicated local key, so they count as "no local value" until
 * the user picks one — exactly the first-visit default the declaration
 * seeds. */
function hasLocalSetting(key: 'theme' | 'aiMode' | 'tourCompleted' | 'defaultDashboard' | 'refreshInterval'): boolean {
  switch (key) {
    case 'theme':
      return safeGetItem(SETTINGS_LOCAL_KEYS.theme) !== null
    case 'aiMode':
      return safeGetItem(SETTINGS_LOCAL_KEYS.aiMode) !== null
    case 'tourCompleted':
      return safeGetItem(SETTINGS_LOCAL_KEYS.tourCompleted) !== null
    default:
      return false
  }
}

// ────────────────────────────────────────────────────────────────────────
// App-boot snapshot loader
// ────────────────────────────────────────────────────────────────────────

/**
 * The last fetched cluster-defaults snapshot, plus a subscribe channel
 * for React consumers. The snapshot loads once per page load (the
 * declared defaults change only when the platform team re-applies a
 * declaration; a reload picks that up) and every dashboard read goes
 * through it, so N dashboards cost one fetch.
 */
let currentSnapshot: ConsoleConfigurationSnapshot = EMPTY_CONSOLE_CONFIGURATION
let snapshotLoaded = false
const snapshotListeners = new Set<() => void>()

function publishSnapshot(snapshot: ConsoleConfigurationSnapshot): void {
  currentSnapshot = snapshot
  snapshotLoaded = true
  for (const listener of snapshotListeners) listener()
}

function subscribeSnapshot(listener: () => void): () => void {
  snapshotListeners.add(listener)
  return () => snapshotListeners.delete(listener)
}

function getSnapshotState(): ConsoleConfigurationSnapshot {
  return currentSnapshot
}

function isSnapshotLoaded(): boolean {
  return snapshotLoaded
}

/**
 * Load the cluster-defaults snapshot once per page load. Safe to call
 * from anywhere (idempotent, never throws); the merge helpers above
 * read whatever is loaded, so the boot call only decides WHEN the
 * declaration is visible, not WHETHER the merge runs.
 */
export async function initConsoleConfiguration(): Promise<void> {
  if (snapshotLoaded) return
  const snapshot = await fetchConsoleConfiguration()
  publishSnapshot(snapshot)
}

/** Test seam: publish a snapshot directly, bypassing the fetch. Only
 * tests import this; production code goes through
 * initConsoleConfiguration. */
export function __setSnapshotForTests(snapshot: ConsoleConfigurationSnapshot): void {
  publishSnapshot(snapshot)
}

/** Test seam: reset the store to its pre-boot state. */
export function __resetSnapshotForTests(): void {
  currentSnapshot = EMPTY_CONSOLE_CONFIGURATION
  snapshotLoaded = false
}

export const consoleConfigurationStore = {
  subscribe: subscribeSnapshot,
  getSnapshot: getSnapshotState,
  isLoaded: isSnapshotLoaded,
}

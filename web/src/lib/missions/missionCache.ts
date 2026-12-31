/**
 * Module-level mission cache — survives dialog open/close and tab switches.
 * Also persisted to localStorage so data is instant on page reload.
 * Cache refreshes only when user clicks refresh or after CACHE_TTL_MS elapses.
 */
import type { MissionExport, MissionMatch } from './types'
import type { ClusterContext } from './clusterContext'
import { MS_PER_HOUR, MS_PER_MINUTE } from '../constants/time'
import { logger } from '../logger'

/** Cache time-to-live: 6 hours */
const MISSION_CACHE_TTL_MS = 6 * MS_PER_HOUR
/** Recommendation cache TTL: 10 minutes (shorter since it depends on cluster context) */
const RECOMMENDATION_CACHE_TTL_MS = 10 * MS_PER_MINUTE
/** localStorage key for persisted mission cache */
export const MISSION_CACHE_STORAGE_KEY = 'kc-mission-cache'
/** Legacy DOMException error code for QuotaExceededError (WebKit / older browsers) */
const QUOTA_EXCEEDED_ERR_CODE = 22
/** Legacy Firefox DOMException error code for NS_ERROR_DOM_QUOTA_REACHED */
const FIREFOX_QUOTA_EXCEEDED_ERR_CODE = 1014
/** Fraction of oldest cached mission entries to prune per quota-overflow pass (20%) */
const QUOTA_EVICTION_RATIO = 0.2
/** Minimum number of cached mission entries to evict per quota-overflow pass */
const MIN_EVICT_COUNT = 1
/** Maximum eviction-and-retry attempts when localStorage quota is exceeded */
const MAX_QUOTA_EVICTION_RETRIES = 5
/** Fallback timestamp when a mission entry has no recorded access or metadata timestamp */
const DEFAULT_ENTRY_TIMESTAMP = 0

/** Most recent persistence error (if any) — for callers to surface non-critical degradation */
const lastPersistErrorHolder = { current: null as Error | DOMException | null }
export const lastPersistError = {
  get value(): Error | DOMException | null {
    return lastPersistErrorHolder.current
  },
  set value(err: Error | DOMException | null) {
    lastPersistErrorHolder.current = err
  },
  reset(): void {
    lastPersistErrorHolder.current = null
  },
}

export interface MissionCache {
  installers: MissionExport[]
  fixes: MissionExport[]
  installersFetching: boolean
  fixesFetching: boolean
  installersDone: boolean
  fixesDone: boolean
  listeners: Set<() => void>
  abortController: AbortController | null
  fetchedAt: number
  fetchError: string | null
}

export const missionCache: MissionCache = {
  installers: [],
  fixes: [],
  installersFetching: false,
  fixesFetching: false,
  installersDone: false,
  fixesDone: false,
  listeners: new Set(),
  abortController: null,
  fetchedAt: 0,
  fetchError: null,
}

interface StoredMissionCache {
  installers: MissionExport[]
  fixes: MissionExport[]
  fetchedAt: number
  /** LRU access timestamps (ms) keyed by mission cache key */
  accessTimestamps?: Record<string, number>
}

interface TaggedMissionEntry {
  bucket: 'installers' | 'fixes'
  bucketIndex: number
  order: number
  key: string
  timestamp: number
}

/** Tracks most recent access timestamp (ms) per mission key for LRU eviction */
const missionAccessTimestamps = new Map<string, number>()

/** Derive a stable cache key for a mission entry */
export function getMissionCacheKey(mission: MissionExport): string {
  return mission.metadata?.source || mission.name || mission.title
}

/** Record an access timestamp so recently used missions are retained during LRU eviction */
export function recordMissionAccess(mission: MissionExport, timestamp: number = Date.now()): void {
  const key = getMissionCacheKey(mission)
  if (key) {
    missionAccessTimestamps.set(key, timestamp)
  }
}

/**
 * Detect localStorage quota-exceeded errors across modern and legacy browsers
 * (DOMException name/code variants and Error instances named QuotaExceededError).
 */
export function isQuotaExceededError(err: unknown): boolean {
  if (err instanceof DOMException) {
    return (
      err.name === 'QuotaExceededError' ||
      err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err.code === QUOTA_EXCEEDED_ERR_CODE ||
      err.code === FIREFOX_QUOTA_EXCEEDED_ERR_CODE
    )
  }
  if (err instanceof Error) {
    return err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED'
  }
  if (typeof err === 'object' && err !== null) {
    const candidate = err as { name?: unknown; code?: unknown }
    return (
      candidate.name === 'QuotaExceededError' ||
      candidate.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      candidate.code === QUOTA_EXCEEDED_ERR_CODE ||
      candidate.code === FIREFOX_QUOTA_EXCEEDED_ERR_CODE
    )
  }
  return false
}

function parseMetadataTimestamp(value?: string): number {
  if (!value) return DEFAULT_ENTRY_TIMESTAMP
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? DEFAULT_ENTRY_TIMESTAMP : parsed
}

function getMissionTimestamp(mission: MissionExport): number {
  const key = getMissionCacheKey(mission)
  const accessTs = key ? missionAccessTimestamps.get(key) : undefined
  const updatedTs = parseMetadataTimestamp(mission.metadata?.updatedAt)
  const createdTs = parseMetadataTimestamp(mission.metadata?.createdAt)
  return Math.max(accessTs ?? DEFAULT_ENTRY_TIMESTAMP, updatedTs, createdTs)
}

function buildPersistedAccessTimestamps(
  installers: MissionExport[],
  fixes: MissionExport[],
): Record<string, number> | undefined {
  const result: Record<string, number> = {}
  let hasEntries = false
  for (const mission of [...(installers || []), ...(fixes || [])]) {
    const key = getMissionCacheKey(mission)
    const ts = key ? missionAccessTimestamps.get(key) : undefined
    if (key && ts !== undefined) {
      result[key] = ts
      hasEntries = true
    }
  }
  return hasEntries ? result : undefined
}

/**
 * Prune the oldest 20% (at least 1) cached mission entries by LRU/metadata timestamp,
 * preserving the optional protected entry currently being saved.
 */
function pruneOldestEntries(
  installers: MissionExport[],
  fixes: MissionExport[],
  protectedKey?: string,
): { pruned: boolean; installers: MissionExport[]; fixes: MissionExport[]; evictedCount: number } {
  const safeInstallers = installers || []
  const safeFixes = fixes || []
  const entries: TaggedMissionEntry[] = []
  let order = 0

  for (let i = 0; i < safeInstallers.length; i++) {
    const mission = safeInstallers[i]
    entries.push({
      bucket: 'installers',
      bucketIndex: i,
      order: order++,
      key: getMissionCacheKey(mission),
      timestamp: getMissionTimestamp(mission),
    })
  }
  for (let i = 0; i < safeFixes.length; i++) {
    const mission = safeFixes[i]
    entries.push({
      bucket: 'fixes',
      bucketIndex: i,
      order: order++,
      key: getMissionCacheKey(mission),
      timestamp: getMissionTimestamp(mission),
    })
  }

  if (entries.length === 0) {
    return { pruned: false, installers: safeInstallers, fixes: safeFixes, evictedCount: 0 }
  }

  const candidates = protectedKey
    ? entries.filter(entry => entry.key !== protectedKey)
    : entries

  if (candidates.length === 0) {
    return { pruned: false, installers: safeInstallers, fixes: safeFixes, evictedCount: 0 }
  }

  const evictCount = Math.min(
    candidates.length,
    Math.max(MIN_EVICT_COUNT, Math.ceil(entries.length * QUOTA_EVICTION_RATIO)),
  )

  const sorted = [...candidates].sort((a, b) => {
    if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp
    return a.order - b.order
  })
  const toEvict = sorted.slice(0, evictCount)

  const evictedInstallerIndices = new Set<number>()
  const evictedFixIndices = new Set<number>()
  for (const entry of toEvict) {
    if (entry.bucket === 'installers') {
      evictedInstallerIndices.add(entry.bucketIndex)
    } else {
      evictedFixIndices.add(entry.bucketIndex)
    }
  }

  return {
    pruned: toEvict.length > 0,
    installers: safeInstallers.filter((_, idx) => !evictedInstallerIndices.has(idx)),
    fixes: safeFixes.filter((_, idx) => !evictedFixIndices.has(idx)),
    evictedCount: toEvict.length,
  }
}

/** Try to restore mission cache from localStorage on module load */
export function restoreCacheFromStorage(): boolean {
  try {
    const raw = localStorage.getItem(MISSION_CACHE_STORAGE_KEY)
    if (!raw) return false
    const stored = JSON.parse(raw) as StoredMissionCache
    if (typeof stored.fetchedAt !== 'number' || Date.now() - stored.fetchedAt > MISSION_CACHE_TTL_MS) {
      return false
    }
    missionCache.installers = Array.isArray(stored.installers) ? stored.installers : []
    missionCache.fixes = Array.isArray(stored.fixes) ? stored.fixes : []
    missionCache.installersDone = true
    missionCache.fixesDone = true
    missionCache.fetchedAt = stored.fetchedAt
    missionAccessTimestamps.clear()
    if (stored.accessTimestamps && typeof stored.accessTimestamps === 'object') {
      for (const [key, ts] of Object.entries(stored.accessTimestamps)) {
        if (typeof ts === 'number' && Number.isFinite(ts)) {
          missionAccessTimestamps.set(key, ts)
        }
      }
    }
    return true
  } catch {
    return false
  }
}

/**
 * Persist current mission cache to localStorage.
 * On QuotaExceededError, prunes the oldest 20% (at least 1) cached entries by
 * LRU/timestamp and retries up to MAX_QUOTA_EVICTION_RETRIES times.
 * Clears stale storage and logs cleanly if quota remains exceeded after eviction.
 */
export function persistCacheToStorage(protectedMissionKey?: string): boolean {
  let installersToPersist = [...(missionCache.installers || [])]
  let fixesToPersist = [...(missionCache.fixes || [])]

  const writePayload = (installers: MissionExport[], fixes: MissionExport[]): boolean => {
    const payload: StoredMissionCache = {
      installers,
      fixes,
      fetchedAt: missionCache.fetchedAt,
    }
    const accessTimestamps = buildPersistedAccessTimestamps(installers, fixes)
    if (accessTimestamps) {
      payload.accessTimestamps = accessTimestamps
    }
    try {
      localStorage.setItem(MISSION_CACHE_STORAGE_KEY, JSON.stringify(payload))
      return true
    } catch (err) {
      lastPersistError.value = err instanceof Error || err instanceof DOMException ? err : new Error(String(err))
      throw err
    }
  }

  // Clear any previous error on new attempt
  lastPersistError.reset()

  try {
    if (writePayload(installersToPersist, fixesToPersist)) {
      lastPersistError.reset()
      return true
    }
    return false
  } catch (initialErr: unknown) {
    if (!isQuotaExceededError(initialErr)) {
      logger.error('[MissionBrowser] Failed to persist mission cache to localStorage:', initialErr)
      return false
    }

    let totalEvicted = 0
    for (let attempt = 0; attempt < MAX_QUOTA_EVICTION_RETRIES; attempt++) {
      const pruned = pruneOldestEntries(installersToPersist, fixesToPersist, protectedMissionKey)
      if (!pruned.pruned) {
        break
      }
      installersToPersist = pruned.installers
      fixesToPersist = pruned.fixes
      totalEvicted += pruned.evictedCount

      // Do not persist an empty cache snapshot, which would mask an empty store as fresh on reload
      if (installersToPersist.length === 0 && fixesToPersist.length === 0) {
        break
      }

      try {
        if (writePayload(installersToPersist, fixesToPersist)) {
          logger.error(
            `[MissionBrowser] localStorage quota exceeded; pruned ${totalEvicted} oldest cached mission entries and persisted remaining cache`,
          )
          lastPersistError.reset()
          return true
        }
        return false
      } catch (retryErr: unknown) {
        if (!isQuotaExceededError(retryErr)) {
          logger.error('[MissionBrowser] Failed to persist mission cache after eviction:', retryErr)
          return false
        }
      }
    }

    logger.error(
      `[MissionBrowser] localStorage quota still exceeded after pruning ${totalEvicted} cached mission entries; clearing persisted cache`,
    )
    try {
      localStorage.removeItem(MISSION_CACHE_STORAGE_KEY)
    } catch {
      // Ignore cleanup failure when storage is unavailable
    }
    return false
  }
}

// Restore cache immediately on module load
restoreCacheFromStorage()

export function notifyCacheListeners() {
  missionCache.listeners.forEach(fn => fn())
}

/** Path to the pre-built fixes index (single file, ~400KB) */
const FIXES_INDEX_PATH = 'fixes/index.json'

/**
 * Index entry shape from fixes/index.json — lightweight metadata
 * for browsing without loading full mission files.
 */
interface IndexEntry {
  path: string
  title: string
  description: string
  category?: string
  missionClass?: string
  author?: string
  authorGithub?: string
  authorAvatar?: string
  tags?: string[]
  cncfProjects?: string[]
  targetResourceKinds?: string[]
  difficulty?: string
  issueTypes?: string[]
  type?: string
  installMethods?: string[]
  /** CNCF project version (e.g., "1.4.1") — present for install missions */
  projectVersion?: string
  /** CNCF maturity level: graduated, incubating, or sandbox */
  maturity?: string
  /** Auto-generated quality score (0-100) */
  qualityScore?: number
  createdAt?: string
  updatedAt?: string
}

/** File format version used by console-kb mission files */
const MISSION_FILE_FORMAT_VERSION = 'kc-mission-v1'

/** Convert an index entry to a MissionExport (browsing metadata only — steps loaded on demand) */
function indexEntryToMission(entry: IndexEntry): MissionExport {
  // Derive stable name from path: "fixes/cncf-install/install-opa.json" → "install-opa"
  const name = entry.path
    ? entry.path.replace(/^.*\//, '').replace(/\.json$/, '')
    : undefined
  return {
    version: MISSION_FILE_FORMAT_VERSION,
    name,
    title: entry.title || '',
    description: entry.description || '',
    type: (entry.type as MissionExport['type']) || 'custom',
    tags: entry.tags || [],
    category: entry.category,
    cncfProject: entry.cncfProjects?.[0],
    missionClass: entry.missionClass === 'install' ? 'install' : 'fixer',
    difficulty: entry.difficulty,
    installMethods: entry.installMethods,
    author: entry.author,
    authorGithub: entry.authorGithub,
    steps: [], // loaded on demand when user selects a mission
    metadata: {
      source: entry.path,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      projectVersion: entry.projectVersion,
      maturity: entry.maturity,
      qualityScore: entry.qualityScore,
    },
  }
}

/** Timeout for fetching individual mission files (ms) */
export const MISSION_FILE_FETCH_TIMEOUT_MS = 15_000

/**
 * Fetch the full mission file and extract steps.
 *
 * Mission files in console-kb store steps under a nested `mission` object:
 *   { mission: { steps, uninstall, upgrade, troubleshooting, ... }, metadata, ... }
 *
 * This function fetches the file, extracts the nested data, and merges it
 * into the index-based MissionExport so all sections (install, uninstall,
 * upgrade, troubleshooting) are available in the detail view.
 */
export async function fetchMissionContent(
  indexMission: MissionExport,
): Promise<{ mission: MissionExport; raw: string }> {
  recordMissionAccess(indexMission)
  const sourcePath = indexMission.metadata?.source
  if (!sourcePath) return { mission: indexMission, raw: JSON.stringify(indexMission, null, 2) }

  const url = `/api/missions/file?path=${encodeURIComponent(sourcePath)}`
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(MISSION_FILE_FETCH_TIMEOUT_MS) })
    if (!response.ok) return { mission: indexMission, raw: JSON.stringify(indexMission, null, 2) }

    const text = await response.text()
    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(text)
    } catch {
      // Non-JSON response (e.g. 502 HTML error page) — fall back to index data
      return { mission: indexMission, raw: text }
    }

    // Extract steps from the nested `mission` object (console-kb file format)
    // Falls back to top-level fields if the nested structure isn't present
    const nested = ((parsed as Record<string, unknown>).mission || {}) as Partial<MissionExport>
    const topLevel = parsed as Partial<MissionExport>
    const fileMeta = ((parsed as Record<string, unknown>).metadata || {}) as NonNullable<MissionExport['metadata']>
    const merged: MissionExport = {
      ...indexMission,
      steps: nested.steps || topLevel.steps || indexMission.steps,
      uninstall: nested.uninstall || topLevel.uninstall,
      upgrade: nested.upgrade || topLevel.upgrade,
      troubleshooting: nested.troubleshooting || topLevel.troubleshooting,
      resolution: nested.resolution || topLevel.resolution,
      prerequisites: topLevel.prerequisites || indexMission.prerequisites,
      metadata: {
        ...indexMission.metadata,
        qualityScore: fileMeta.qualityScore,
        maturity: fileMeta.maturity,
        projectVersion: fileMeta.projectVersion,
        sourceUrls: fileMeta.sourceUrls,
      },
    }

    return { mission: merged, raw: text }
  } catch (err) {
    // Network error, timeout, or unexpected failure — fall back gracefully (#11033)
    console.error('[MissionBrowser] fetchMissionContent failed:', err)
    missionCache.fetchError = 'Failed to load full mission content. Showing cached mission details.'
    notifyCacheListeners()
    return { mission: indexMission, raw: JSON.stringify(indexMission, null, 2) }
  }
}

/** Request timeout for the index fetch in milliseconds */
const INDEX_FETCH_TIMEOUT_MS = 30_000

/** Maximum retry attempts for transient index fetch failures (#10966) */
const INDEX_FETCH_MAX_RETRIES = 2

/** Base delay between retry attempts in milliseconds */
const INDEX_FETCH_RETRY_BASE_DELAY_MS = 500

/**
 * Load all missions from the pre-built index in a single API call.
 * Splits results into installers and fixes, populating both caches at once.
 * Persists to localStorage for instant restore on next page load.
 * Retries transient failures (5xx, network) with exponential backoff (#10966).
 */
async function fetchAllFromIndex() {
  try {
    // Use direct fetch — /api/missions/file is a public endpoint and should not
    // be gated by the api.get() backend-availability check (which can block when
    // the health check hasn't resolved yet on initial page load).
    const url = `/api/missions/file?path=${encodeURIComponent(FIXES_INDEX_PATH)}`

    let response: Response | null = null
    for (let attempt = 0; attempt <= INDEX_FETCH_MAX_RETRIES; attempt++) {
      if (attempt > 0) {
        await new Promise((r) => setTimeout(r, INDEX_FETCH_RETRY_BASE_DELAY_MS * (1 << (attempt - 1))))
      }
      try {
        response = await fetch(url, { signal: AbortSignal.timeout(INDEX_FETCH_TIMEOUT_MS) })
        // Success or client error (4xx) — don't retry
        if (response.ok || response.status < 500) break
        // 5xx — retry if attempts remain
        console.warn(`[MissionBrowser] Index fetch returned ${response.status}, attempt ${attempt + 1}/${INDEX_FETCH_MAX_RETRIES + 1}`)
      } catch (err) {
        // Network error — retry if attempts remain
        if (attempt === INDEX_FETCH_MAX_RETRIES) throw err
        console.warn(`[MissionBrowser] Index fetch network error, attempt ${attempt + 1}/${INDEX_FETCH_MAX_RETRIES + 1}:`, err)
      }
    }

    if (!response || !response.ok) {
      throw new Error(`Index fetch failed: ${response?.status ?? 'no response'}`)
    }
    const parsed = await response.json()
    const missions: IndexEntry[] = parsed?.missions || []

    // Clear arrays before populating to prevent duplicates when refetching
    // after cache expiry while localStorage entries are still present (#5217)
    missionCache.installers = []
    missionCache.fixes = []

    for (const entry of missions) {
      const mission = indexEntryToMission(entry)
      if (entry.missionClass === 'install') {
        missionCache.installers.push(mission)
      } else {
        missionCache.fixes.push(mission)
      }
    }
    missionCache.fetchedAt = Date.now()
    missionCache.fetchError = null
    persistCacheToStorage()
  } catch (err: unknown) {
    console.error('[MissionBrowser] Failed to fetch index:', err)
    missionCache.fetchError = err instanceof Error ? err.message : 'Failed to load missions. Please try again.'
  } finally {
    missionCache.installersDone = true
    missionCache.installersFetching = false
    missionCache.fixesDone = true
    missionCache.fixesFetching = false
    notifyCacheListeners()
  }
}

/**
 * Start fetching missions if cache is empty or stale.
 * Skips fetch if localStorage cache was restored and is still fresh.
 */
export function startMissionCacheFetch() {
  // Already loaded from localStorage or a previous fetch — skip
  if (missionCache.installersDone && missionCache.fixesDone) {
    // Check if cache is stale (older than TTL)
    if (missionCache.fetchedAt > 0 && Date.now() - missionCache.fetchedAt < MISSION_CACHE_TTL_MS) {
      notifyCacheListeners()
      return
    }
    // Cache is stale — clear and refetch
    missionCache.installers = []
    missionCache.fixes = []
    missionCache.installersDone = false
    missionCache.fixesDone = false
  }
  missionCache.installersFetching = true
  missionCache.fixesFetching = true
  notifyCacheListeners()
  fetchAllFromIndex()
}

/** Force refresh: clear cache and refetch from index */
export function resetMissionCache() {
  missionCache.installers = []
  missionCache.fixes = []
  missionCache.installersDone = false
  missionCache.fixesDone = false
  missionCache.installersFetching = false
  missionCache.fixesFetching = false
  missionCache.fetchedAt = 0
  missionCache.fetchError = null
  missionAccessTimestamps.clear()
  lastPersistError.reset()
  // Also invalidate recommendation cache when mission data is refreshed
  resetRecommendationCache()
  try { localStorage.removeItem(MISSION_CACHE_STORAGE_KEY) } catch { /* ok */ }
  notifyCacheListeners()
  startMissionCacheFetch()
}

// ============================================================================
// Recommendation cache — avoids re-running matchMissionsToCluster on every dialog open
// ============================================================================

interface RecommendationCacheEntry {
  /** Cached recommendation results */
  recommendations: MissionMatch[]
  /** Number of fixes when recommendations were computed (invalidation key) */
  fixerCount: number
  /** Timestamp of last computation */
  computedAt: number
  /** Fingerprint of the cluster context used to compute recommendations */
  clusterFingerprint: string
}

/**
 * Generate a stable fingerprint string from a ClusterContext.
 * Used to invalidate the recommendation cache when the user switches clusters
 * or when cluster state changes (new operators, different issues, etc.).
 * Returns a fixed string for null context (no cluster connected).
 */
const NO_CLUSTER_FINGERPRINT = '__no_cluster__'

export function computeClusterFingerprint(ctx: ClusterContext | null): string {
  if (!ctx) return NO_CLUSTER_FINGERPRINT
  // Sort arrays for stability — the order of resources/issues/labels
  // can vary between renders without meaning the cluster actually changed.
  const resources = [...ctx.resources].sort().join(',')
  const issues = [...ctx.issues].sort().join(',')
  const labelEntries = Object.entries(ctx.labels).sort(([a], [b]) => a.localeCompare(b))
  const labels = labelEntries.map(([k, v]) => `${k}=${v}`).join(',')
  return `${ctx.name}|${ctx.provider ?? ''}|${ctx.version ?? ''}|${resources}|${issues}|${labels}`
}

let recommendationCacheEntry: RecommendationCacheEntry | null = null

/**
 * Get cached recommendations if the cache is still valid.
 * Returns null if the cache is stale, empty, the fixer count has changed
 * (indicating new data was fetched), or the cluster context has changed.
 */
export function getCachedRecommendations(clusterCtx: ClusterContext | null): MissionMatch[] | null {
  if (!recommendationCacheEntry) return null
  // Invalidate if fixes changed (new data arrived)
  if (recommendationCacheEntry.fixerCount !== missionCache.fixes.length) return null
  // Invalidate if TTL expired
  if (Date.now() - recommendationCacheEntry.computedAt > RECOMMENDATION_CACHE_TTL_MS) return null
  // Invalidate if cluster context changed (different cluster, new operators, etc.)
  if (recommendationCacheEntry.clusterFingerprint !== computeClusterFingerprint(clusterCtx)) return null
  return recommendationCacheEntry.recommendations
}

/**
 * Store computed recommendations in the module-level cache.
 */
export function setCachedRecommendations(recommendations: MissionMatch[], clusterCtx: ClusterContext | null) {
  recommendationCacheEntry = {
    recommendations,
    fixerCount: missionCache.fixes.length,
    computedAt: Date.now(),
    clusterFingerprint: computeClusterFingerprint(clusterCtx),
  }
}

/** Clear the recommendation cache (used on explicit refresh) */
export function resetRecommendationCache() {
  recommendationCacheEntry = null
}

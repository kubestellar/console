/**
 * Shared networking state and the services localStorage cache.
 *
 * Split from hooks/mcp/networking.ts (Auto-QA large-files report, issue
 * #25884). Owns the module-level cache-reset notification bus that all
 * three networking hooks (services/ingresses/network policies) subscribe
 * to, plus the services cache that useServices reads and writes and the
 * mode-transition coordinator clears.
 */
import type { Service } from '../types'
import { SERVICES_CACHE_TTL_MS } from '../../../lib/constants/network'

// ---------------------------------------------------------------------------
// Shared Networking State - enables cache reset notifications to all consumers
// ---------------------------------------------------------------------------

export interface NetworkingSharedState {
  cacheVersion: number
  isResetting: boolean
}

let networkingSharedState: NetworkingSharedState = {
  cacheVersion: 0,
  isResetting: false,
}

type NetworkingSubscriber = (state: NetworkingSharedState) => void
const networkingSubscribers = new Set<NetworkingSubscriber>()

function notifyNetworkingSubscribers() {
  Array.from(networkingSubscribers).forEach(subscriber => subscriber(networkingSharedState))
}

export function subscribeNetworkingCache(callback: NetworkingSubscriber): () => void {
  networkingSubscribers.add(callback)
  return () => networkingSubscribers.delete(callback)
}

/** Bump the shared reset state and notify every subscriber. */
export function setNetworkingResetting(isResetting: boolean) {
  networkingSharedState = isResetting
    ? { cacheVersion: networkingSharedState.cacheVersion + 1, isResetting: true }
    : { ...networkingSharedState, isResetting: false }
  notifyNetworkingSubscribers()
}

// ---------------------------------------------------------------------------
// Services localStorage cache (persists across navigation)
// ---------------------------------------------------------------------------

const SERVICES_CACHE_KEY = 'kubestellar-services-cache'

interface ServicesCache {
  data: Service[]
  timestamp: Date
  key: string
}
let servicesCache: ServicesCache | null = null

// Load services cache from localStorage
export function loadServicesCacheFromStorage(cacheKey: string): { data: Service[], timestamp: Date } | null {
  try {
    const stored = localStorage.getItem(SERVICES_CACHE_KEY)
    if (stored) {
      const parsed = JSON.parse(stored)
      if (parsed.key === cacheKey && Array.isArray(parsed.data) && parsed.data.length > 0) {
        const timestamp = parsed.timestamp ? new Date(parsed.timestamp) : new Date()
        // Enforce cache TTL — discard stale entries so stale data is never
        // served after a fetch failure (#7125)
        const cacheAgeMs = Date.now() - timestamp.getTime()
        if (cacheAgeMs > SERVICES_CACHE_TTL_MS) {
          try { localStorage.removeItem(SERVICES_CACHE_KEY) } catch { /* ignore */ }
          return null
        }
        servicesCache = { data: parsed.data, timestamp, key: cacheKey }
        return { data: parsed.data, timestamp }
      }
    }
  } catch {
    // Ignore parse errors
  }
  return null
}

export function saveServicesCacheToStorage() {
  if (servicesCache) {
    try {
      localStorage.setItem(SERVICES_CACHE_KEY, JSON.stringify({
        data: servicesCache.data,
        timestamp: servicesCache.timestamp.toISOString(),
        key: servicesCache.key
      }))
    } catch {
      // Ignore storage errors
    }
  }
}

/** Read the in-memory services cache entry for `cacheKey`, if any. */
export function getServicesCache(cacheKey: string): { data: Service[], timestamp: Date } | null {
  if (servicesCache && servicesCache.key === cacheKey) {
    return { data: servicesCache.data, timestamp: servicesCache.timestamp }
  }
  return null
}

/** Overwrite the in-memory services cache entry. */
export function setServicesCache(data: Service[], timestamp: Date, cacheKey: string) {
  servicesCache = { data, timestamp, key: cacheKey }
}

/** True when an in-memory services cache entry exists for `cacheKey`. */
export function hasServicesCache(cacheKey: string): boolean {
  return Boolean(servicesCache && servicesCache.key === cacheKey)
}

/** Clear the services cache entry from localStorage. */
export function removeServicesCacheFromStorage() {
  try {
    localStorage.removeItem(SERVICES_CACHE_KEY)
  } catch {
    // Ignore storage errors
  }
}

export function resetServicesCache() {
  servicesCache = null
}

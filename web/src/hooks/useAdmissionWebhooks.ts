/**
 * Admission Webhooks Hook with real backend API and demo data fallback
 *
 * Fetches live webhook data from GET /api/admission-webhooks.
 * Falls back to demo data when the API returns 503 (no k8s client)
 * or on network error. In demo mode it serves demo data without a request.
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import { useClusters } from './useMCP'
import { useDemoMode } from './useDemoMode'
import { getStoredAuthTokenSync } from '../lib/authToken'
import { FETCH_DEFAULT_TIMEOUT_MS } from '../lib/constants/network'
import { DEFAULT_REFRESH_INTERVAL_MS as REFRESH_INTERVAL_MS } from '../lib/constants'
import { HTTP_SERVICE_UNAVAILABLE } from '../lib/constants/http'

// ============================================================================
// Constants
// ============================================================================

/** Cache expiry time — 5 minutes */
const CACHE_EXPIRY_MS = 300_000

/** Auto-refresh interval — 2 minutes */

/** Number of consecutive failures before marking as failed */
const FAILURE_THRESHOLD = 3

/** localStorage key for webhooks cache */
const CACHE_KEY = 'kc-admission-webhooks-cache'

// ============================================================================
// Types
// ============================================================================

export interface WebhookData {
  name: string
  type: 'mutating' | 'validating'
  failurePolicy: 'Fail' | 'Ignore'
  matchPolicy: string
  rules: number
  cluster: string
}

interface WebhookListResponse {
  webhooks: WebhookData[]
  isDemoData: boolean
}

interface CachedData {
  data: WebhookData[]
  timestamp: number
  isDemoData: boolean
}

// ============================================================================
// Auth Helper
// ============================================================================

function authHeaders(): Record<string, string> {
  const token = getStoredAuthTokenSync()
  const headers: Record<string, string> = { 'Accept': 'application/json' }
  if (token) headers['Authorization'] = `Bearer ${token}`
  return headers
}

// ============================================================================
// Cache Helpers
// ============================================================================

function loadFromCache(): CachedData | null {
  try {
    const stored = localStorage.getItem(CACHE_KEY)
    if (stored) {
      const parsed = JSON.parse(stored) as CachedData
      if (Date.now() - parsed.timestamp < CACHE_EXPIRY_MS) {
        return parsed
      }
    }
  } catch {
    // Ignore parse errors
  }
  return null
}

function saveToCache(data: WebhookData[], isDemoData: boolean): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      data,
      timestamp: Date.now(),
      isDemoData,
    }))
  } catch {
    // Ignore storage errors (quota, etc.)
  }
}

// ============================================================================
// Demo Data Generator
// ============================================================================

function getDemoWebhooks(clusterNames: string[]): WebhookData[] {
  const webhooks: WebhookData[] = []
  const names = clusterNames.length > 0 ? clusterNames : ['prod-us-east', 'prod-eu-west', 'staging']

  const templates: Omit<WebhookData, 'cluster'>[] = [
    { name: 'gatekeeper-validating', type: 'validating', failurePolicy: 'Ignore', matchPolicy: 'Exact', rules: 3 },
    { name: 'kyverno-resource-validating', type: 'validating', failurePolicy: 'Fail', matchPolicy: 'Equivalent', rules: 12 },
    { name: 'cert-manager-webhook', type: 'mutating', failurePolicy: 'Fail', matchPolicy: 'Exact', rules: 2 },
    { name: 'istio-sidecar-injector', type: 'mutating', failurePolicy: 'Ignore', matchPolicy: 'Exact', rules: 1 },
    { name: 'vault-agent-injector', type: 'mutating', failurePolicy: 'Ignore', matchPolicy: 'Exact', rules: 1 },
  ]

  for (const cluster of (names || [])) {
    const hash = cluster.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0)
    const count = 2 + (hash % 4) // 2-5 webhooks per cluster
    for (let i = 0; i < count && i < templates.length; i++) {
      webhooks.push({ ...templates[i], cluster })
    }
  }

  return webhooks
}

// ============================================================================
// Hook: useAdmissionWebhooks
// ============================================================================

export interface UseAdmissionWebhooksResult {
  webhooks: WebhookData[]
  isDemoData: boolean
  isLoading: boolean
  isRefreshing: boolean
  isFailed: boolean
  consecutiveFailures: number
  lastRefresh: number | null
  refetch: () => Promise<void>
}

export function useAdmissionWebhooks(): UseAdmissionWebhooksResult {
  const { deduplicatedClusters: clusters, isLoading: clustersLoading } = useClusters()
  const { isDemoMode } = useDemoMode()

  // Snapshot ref value to avoid reading ref during render
  const cachedData = useRef(loadFromCache())
  const cachedSnapshot = cachedData.current
  const [webhooks, setWebhooks] = useState<WebhookData[]>(cachedSnapshot?.data || [])
  // Start as false (show loading skeleton) when there is no cached snapshot;
  // the refetch will flip this to true if the first fetch fails (demo fallback).
  // Matches the CLAUDE.md card-cache pattern: isDemoFallback must be false while isLoading is true.
  const [isDemoData, setIsDemoData] = useState(cachedSnapshot?.isDemoData ?? false)
  const [isLoading, setIsLoading] = useState(!cachedSnapshot)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [consecutiveFailures, setConsecutiveFailures] = useState(0)
  const [lastRefresh, setLastRefresh] = useState<number | null>(
    cachedSnapshot?.timestamp || null
  )
  const initialLoadDone = useRef(!!cachedSnapshot)

  // Use refs so refetch doesn't depend on clusters/isDemoData references,
  // which would cause the auto-refresh useEffect to re-subscribe on every change.
  const clustersRef = useRef(clusters)
  clustersRef.current = clusters
  const isDemoDataRef = useRef(isDemoData)
  isDemoDataRef.current = isDemoData

  const refetch = useCallback(async (silent = false, signal?: AbortSignal) => {
    const showDemoWebhooks = () => {
      const clusterNames = (clustersRef.current || []).filter(c => c.reachable !== false).map(c => c.name)
      const demoWebhooks = getDemoWebhooks(clusterNames)
      setWebhooks(demoWebhooks)
      setIsDemoData(true)
      isDemoDataRef.current = true
      setLastRefresh(Date.now())
      initialLoadDone.current = true
      return demoWebhooks
    }

    // The demo site has no backend, so a request here would only count as a
    // failure and end in the error state.
    if (isDemoMode) {
      showDemoWebhooks()
      setConsecutiveFailures(0)
      setIsLoading(false)
      return
    }

    if (!silent && !initialLoadDone.current) {
      setIsLoading(true)
    }
    if (silent) {
      setIsRefreshing(true)
    }

    try {
      const res = await fetch('/api/admission-webhooks', {
        headers: authHeaders(),
        signal: signal ?? AbortSignal.timeout(FETCH_DEFAULT_TIMEOUT_MS),
      })

      if (res.status === HTTP_SERVICE_UNAVAILABLE) {
        throw new Error('Service unavailable')
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText}`)
      }

      const data = (await res.json()) as WebhookListResponse

      if (data.isDemoData) {
        throw new Error('Backend returned demo data indicator')
      }

      // An empty array is a legitimate result (no webhooks configured)

      setWebhooks(data.webhooks || [])
      setIsDemoData(false)
      isDemoDataRef.current = false
      setConsecutiveFailures(0)
      setLastRefresh(Date.now())
      initialLoadDone.current = true
      saveToCache(data.webhooks || [], false)
    } catch (err: unknown) {
      // Aborted requests (unmount / navigation) should not count as failures
      if (err instanceof DOMException && err.name === 'AbortError') return

      // Only fall back to demo data if we have no real data yet.
      // If we already have real (non-demo) data, a transient error should
      // not overwrite it — otherwise a valid empty-webhook state is silently
      // replaced with fake demo webhooks.
      setConsecutiveFailures(prev => prev + 1)
      if (isDemoDataRef.current || !initialLoadDone.current) {
        saveToCache(showDemoWebhooks(), true)
      }
      initialLoadDone.current = true
    } finally {
      setIsLoading(false)
      setIsRefreshing(false)
    }
  }, [isDemoMode]) // No dependency on clusters — uses refs instead

  // Initial load, and reload when demo mode is switched — abort in-flight request on cleanup
  useEffect(() => {
    if (!clustersLoading) {
      const controller = new AbortController()
      refetch(false, controller.signal)
      return () => controller.abort()
    }
  }, [clustersLoading, refetch])

  // Auto-refresh
  useEffect(() => {
    if (clustersLoading) return

    const interval = setInterval(() => {
      refetch(true)
    }, REFRESH_INTERVAL_MS)

    return () => clearInterval(interval)
  }, [clustersLoading, refetch])

  return {
    webhooks,
    isDemoData,
    isLoading: isLoading || clustersLoading,
    isRefreshing,
    isFailed: consecutiveFailures >= FAILURE_THRESHOLD,
    consecutiveFailures,
    lastRefresh,
    refetch: () => refetch(false),
  }
}

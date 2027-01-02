/**
 * Hook to fetch Kyverno policy data from connected clusters.
 *
 * Uses parallel cluster checks with progressive streaming:
 * - Phase 1: CRD existence check per cluster (3s timeout)
 * - Phase 2: Fetch policies/reports from installed clusters (15s timeout)
 * - Clusters checked with bounded concurrency (default 8 parallel)
 * - Results stream to the card as each cluster completes
 * - localStorage cache with auto-refresh
 * - Demo fallback when no clusters are connected
 */

import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useClusters } from './useMCP'
import { kubectlProxy } from '../lib/kubectlProxy'
import { settledWithConcurrency } from '../lib/utils/concurrency'
import { useDemoMode } from './useDemoMode'
import { registerRefetch, registerCacheReset, unregisterCacheReset } from '../lib/modeTransition'
import { STORAGE_KEY_KYVERNO_CACHE, STORAGE_KEY_KYVERNO_CACHE_TIME } from '../lib/constants/storage'
import { DEFAULT_REFRESH_INTERVAL_MS as REFRESH_INTERVAL_MS } from '../lib/constants'
import { CRD_CHECK_TIMEOUT_MS, CRD_DATA_FETCH_TIMEOUT_MS } from '../lib/constants/network'
import { isInClusterMode } from './useBackendHealth'

// ── Types ────────────────────────────────────────────────────────────────

export interface KyvernoPolicy {
  name: string
  kind: 'ClusterPolicy' | 'Policy'
  namespace?: string
  cluster: string
  category: string
  status: 'enforcing' | 'audit' | 'unknown'
  violations: number
  description: string
  background: boolean
}

export interface KyvernoPolicyReport {
  name: string
  namespace: string
  cluster: string
  pass: number
  fail: number
  warn: number
  error: number
  skip: number
}

export interface KyvernoClusterStatus {
  cluster: string
  installed: boolean
  loading: boolean
  error?: string
  policies: KyvernoPolicy[]
  reports: KyvernoPolicyReport[]
  totalPolicies: number
  totalViolations: number
  enforcingCount: number
  auditCount: number
}

interface CacheData {
  statuses: Record<string, KyvernoClusterStatus>
  timestamp: number
}

function safeJsonParse<T>(raw: string, fallback: T, context: string): T {
  try {
    return JSON.parse(raw) as T
  } catch (err) {
    // Non-critical: malformed optional cache data; log for debugging and fall back to default
    console.error(`[useKyverno] Failed to parse ${context}, using default`, err)
    reportKyvernoParseError(context, err)
    return fallback
  }
}

/**
 * #26907 — surface a corrupted kyverno cache to the user. A malformed
 * `kubestellar-kyverno-cache` blob previously fell back to defaults with
 * only a console log, the same silent-failure shape #25716 fixed for
 * useCertManager's sessionStorage cache. ErrorToastListener renders the
 * `storage-error` event as a critical toast.
 */
function reportKyvernoParseError(context: string, err: unknown): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('storage-error', {
    detail: {
      operation: 'parse',
      key: encodeURIComponent(context),
      error: err instanceof Error ? err.message : String(err),
      severity: 'critical',
    },
  }))
}

// ── Cache helpers ────────────────────────────────────────────────────────

function loadFromCache(): CacheData | null {
  try {
    const cached = localStorage.getItem(STORAGE_KEY_KYVERNO_CACHE)
    const cacheTime = localStorage.getItem(STORAGE_KEY_KYVERNO_CACHE_TIME)
    if (!cached || !cacheTime) return null
    // Stale-while-revalidate: always return cached data. Auto-refresh handles freshness.
    return {
      statuses: safeJsonParse<Record<string, KyvernoClusterStatus>>(cached, {}, 'localStorage cache'),
      timestamp: parseInt(cacheTime, 10),
    }
  } catch {
    return null
  }
}

function saveToCache(statuses: Record<string, KyvernoClusterStatus>): void {
  try {
    // Only cache completed (non-loading, non-error) statuses
    const completed = Object.fromEntries(
      Object.entries(statuses).filter(([, s]) => !s.loading)
    )
    if (Object.keys(completed).length > 0) {
      localStorage.setItem(STORAGE_KEY_KYVERNO_CACHE, JSON.stringify(completed))
      localStorage.setItem(STORAGE_KEY_KYVERNO_CACHE_TIME, Date.now().toString())
    }
  } catch {
    // Ignore storage errors
  }
}

/** Clear localStorage cache so stale data doesn't persist across mode transitions */
function clearCache(): void {
  try {
    localStorage.removeItem(STORAGE_KEY_KYVERNO_CACHE)
    localStorage.removeItem(STORAGE_KEY_KYVERNO_CACHE_TIME)
  } catch {
    // Ignore storage errors
  }
}

// ── Demo data ────────────────────────────────────────────────────────────

function getDemoPolicies(cluster: string): KyvernoPolicy[] {
  return [
    { name: 'disallow-privileged', kind: 'ClusterPolicy', cluster, category: 'Pod Security', status: 'audit', violations: 2, description: 'Disallow privileged containers', background: true },
    { name: 'require-labels', kind: 'ClusterPolicy', cluster, category: 'Best Practices', status: 'audit', violations: 8, description: 'Require app and team labels', background: true },
    { name: 'restrict-image-registries', kind: 'ClusterPolicy', cluster, category: 'Supply Chain', status: 'audit', violations: 5, description: 'Only allow images from approved registries', background: false },
    { name: 'add-network-policy', kind: 'ClusterPolicy', cluster, category: 'Network', status: 'audit', violations: 0, description: 'Automatically add default network policy', background: true },
    { name: 'validate-resources', kind: 'Policy', namespace: 'default', cluster, category: 'Resources', status: 'audit', violations: 12, description: 'Validate resource requests and limits', background: true },
  ]
}

function getDemoStatus(cluster: string): KyvernoClusterStatus {
  const policies = getDemoPolicies(cluster)
  return {
    cluster,
    installed: true,
    loading: false,
    policies,
    reports: [],
    totalPolicies: policies.length,
    totalViolations: policies.reduce((sum, p) => sum + p.violations, 0),
    enforcingCount: policies.filter(p => p.status === 'enforcing').length,
    auditCount: policies.filter(p => p.status === 'audit').length }
}

// ── Kubernetes resource types ────────────────────────────────────────────

interface KyvernoPolicyResource {
  metadata: { name: string; namespace?: string; annotations?: Record<string, string> }
  spec: {
    validationFailureAction?: string
    background?: boolean
    rules?: Array<{ name: string }>
  }
  status?: {
    conditions?: Array<{ type: string; status: string }>
    rulecount?: { validate?: number; mutate?: number; generate?: number }
  }
}

interface PolicyReportResult {
  policy: string
  rule: string
  result: 'pass' | 'fail' | 'warn' | 'error' | 'skip'
  message?: string
  source?: string
  resources?: Array<{ name: string; namespace?: string; kind: string }>
}

interface PolicyReportResource {
  metadata: { name: string; namespace: string }
  summary?: { pass: number; fail: number; warn: number; error: number; skip: number }
  results?: PolicyReportResult[]
}

// ── Empty status helper ──────────────────────────────────────────────────

function emptyStatus(cluster: string, installed: boolean, error?: string): KyvernoClusterStatus {
  return {
    cluster, installed, loading: false, error, policies: [], reports: [],
    totalPolicies: 0, totalViolations: 0, enforcingCount: 0, auditCount: 0 }
}

// ── Single-cluster fetch (used in parallel) ──────────────────────────────

async function fetchSingleCluster(cluster: string): Promise<KyvernoClusterStatus> {
  try {
    // Phase 1: CRD check
    const crdCheck = await kubectlProxy.exec(
      ['get', 'crd', 'clusterpolicies.kyverno.io', '-o', 'name'],
      { context: cluster, timeout: CRD_CHECK_TIMEOUT_MS }
    )

    if (crdCheck.exitCode !== 0) {
      return emptyStatus(cluster, false)
    }

    // Phase 2: Fetch ClusterPolicies
    const policies: KyvernoPolicy[] = []

    const cpResult = await kubectlProxy.exec(
      ['get', 'clusterpolicies', '-o', 'json'],
      { context: cluster, timeout: CRD_DATA_FETCH_TIMEOUT_MS }
    )

    if (cpResult.exitCode !== 0) {
      return emptyStatus(
        cluster, true,
        cpResult.output?.trim() || 'Failed to fetch Kyverno policies'
      )
    }

    if (cpResult.output) {
      const data = safeJsonParse<{ items?: KyvernoPolicyResource[] }>(cpResult.output, { items: [] }, `${cluster} clusterpolicies`)
      for (const item of (data.items || []) as KyvernoPolicyResource[]) {
        const action = (item.spec.validationFailureAction || 'Audit').toLowerCase()
        policies.push({
          name: item.metadata.name,
          kind: 'ClusterPolicy',
          cluster,
          category: item.metadata.annotations?.['policies.kyverno.io/category'] || 'Other',
          status: action === 'enforce' ? 'enforcing' : 'audit',
          violations: 0, // Will be populated from reports
          description: item.metadata.annotations?.['policies.kyverno.io/description'] || '',
          background: item.spec.background !== false })
      }
    }

    // Fetch namespaced Policies
    const pResult = await kubectlProxy.exec(
      ['get', 'policies', '-A', '-o', 'json'],
      { context: cluster, timeout: CRD_DATA_FETCH_TIMEOUT_MS }
    )

    if (pResult.exitCode === 0 && pResult.output) {
      const data = safeJsonParse<{ items?: KyvernoPolicyResource[] }>(pResult.output, { items: [] }, `${cluster} policies`)
      for (const item of (data.items || []) as KyvernoPolicyResource[]) {
        const action = (item.spec.validationFailureAction || 'Audit').toLowerCase()
        policies.push({
          name: item.metadata.name,
          kind: 'Policy',
          namespace: item.metadata.namespace,
          cluster,
          category: item.metadata.annotations?.['policies.kyverno.io/category'] || 'Other',
          status: action === 'enforce' ? 'enforcing' : 'audit',
          violations: 0,
          description: item.metadata.annotations?.['policies.kyverno.io/description'] || '',
          background: item.spec.background !== false })
      }
    }

    // Build lookup map for O(1) policy matching in report processing (#15005)
    const policyByName = new Map(policies.map(p => [p.name, p]))

    // Fetch PolicyReports for violation counts
    const reports: KyvernoPolicyReport[] = []
    const reportResult = await kubectlProxy.exec(
      ['get', 'policyreports', '-A', '-o', 'json'],
      { context: cluster, timeout: CRD_DATA_FETCH_TIMEOUT_MS }
    )

    let totalViolations = 0
    if (reportResult.exitCode === 0 && reportResult.output) {
      const data = safeJsonParse<{ items?: PolicyReportResource[] }>(reportResult.output, { items: [] }, `${cluster} policyreports`)
      for (const item of (data.items || []) as PolicyReportResource[]) {
        const summary = item.summary || { pass: 0, fail: 0, warn: 0, error: 0, skip: 0 }
        reports.push({
          name: item.metadata.name,
          namespace: item.metadata.namespace,
          cluster,
          pass: summary.pass,
          fail: summary.fail,
          warn: summary.warn,
          error: summary.error,
          skip: summary.skip })
        totalViolations += summary.fail

        // Back-populate per-policy violation counts from report results
        if (item.results) {
          for (const result of (item.results || [])) {
            if (result.result === 'fail' && result.policy) {
              const matchingPolicy = policyByName.get(result.policy)
              if (matchingPolicy) {
                matchingPolicy.violations += 1
              }
            }
          }
        }
      }
    }

    // Also check ClusterPolicyReports
    const clusterReportResult = await kubectlProxy.exec(
      ['get', 'clusterpolicyreports', '-o', 'json'],
      { context: cluster, timeout: CRD_DATA_FETCH_TIMEOUT_MS }
    )

    if (clusterReportResult.exitCode === 0 && clusterReportResult.output) {
      const data = safeJsonParse<{ items?: PolicyReportResource[] }>(clusterReportResult.output, { items: [] }, `${cluster} clusterpolicyreports`)
      for (const item of (data.items || []) as PolicyReportResource[]) {
        const summary = item.summary || { pass: 0, fail: 0, warn: 0, error: 0, skip: 0 }
        totalViolations += summary.fail

        // Back-populate per-policy violation counts from cluster report results
        if (item.results) {
          for (const result of (item.results || [])) {
            if (result.result === 'fail' && result.policy) {
              const matchingPolicy = policyByName.get(result.policy)
              if (matchingPolicy) {
                matchingPolicy.violations += 1
              }
            }
          }
        }
      }
    }

    return {
      cluster,
      installed: true,
      loading: false,
      policies,
      reports,
      totalPolicies: policies.length,
      totalViolations,
      enforcingCount: policies.filter(p => p.status === 'enforcing').length,
      auditCount: policies.filter(p => p.status === 'audit').length }
  } catch (err: unknown) {
    const isDemoError = err instanceof Error && err.message.includes('demo mode')
    if (!isDemoError) {
      console.error(`[useKyverno] Error fetching from ${cluster}:`, err)
    }
    return emptyStatus(
      cluster, false,
      err instanceof Error ? err.message : 'Connection failed'
    )
  }
}

// ── Hook ─────────────────────────────────────────────────────────────────

export function useKyverno() {
  const { isDemoMode } = useDemoMode()
  const { deduplicatedClusters: allClusters, isLoading: clustersLoading } = useClusters()

  // Snapshot ref value to avoid reading ref during render
  const cachedData = useRef(loadFromCache())
  const cachedSnapshot = cachedData.current
  const [statuses, setStatuses] = useState<Record<string, KyvernoClusterStatus>>(
    cachedSnapshot?.statuses || {}
  )
  const [isLoading, setIsLoading] = useState(!cachedSnapshot)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [lastRefresh, setLastRefresh] = useState<Date | null>(
    cachedSnapshot?.timestamp ? new Date(cachedSnapshot.timestamp) : null
  )
  /** Number of clusters that have completed checking (for progressive UI) */
  const [clustersChecked, setClustersChecked] = useState(0)
  /** Tracks consecutive full-refresh failures for useCardLoadingState */
  const [consecutiveFailures, setConsecutiveFailures] = useState(0)
  const [unavailableReason, setUnavailableReason] = useState<string | null>(null)
  const initialLoadDone = useRef(!!cachedSnapshot)
  /** Guard to prevent concurrent refetch calls from flooding the request queue */
  const fetchInProgress = useRef(false)

  const clusters = useMemo(
    () => allClusters.filter(c => c.reachable === true).map(c => c.name),
    [allClusters]
  )
  const clusterNamesKey = useMemo(() => (clusters || []).join('|'), [clusters])

  const refetch = useCallback(async (silent = false) => {
    // In-cluster mode: kubectlProxy requires kc-agent which isn't available.
    // Return unavailable state instead of silently showing zeros. (#11747)
    if (isInClusterMode() && !isDemoMode) {
      setStatuses({})
      setIsLoading(false)
      setIsRefreshing(false)
      setUnavailableReason('Kyverno scanning requires kc-agent (not available in-cluster deployments)')
      return
    }

    if (clusters.length === 0) {
      setIsLoading(false)
      return
    }

    // Skip if a fetch is already in progress to prevent queue flooding
    if (fetchInProgress.current) return
    fetchInProgress.current = true

    try {
    if (!silent) {
      setIsRefreshing(true)
      if (!initialLoadDone.current) setIsLoading(true)
    }
    setClustersChecked(0)

    // (#6857) Each callback returns { cluster, status } instead of mutating
    // a shared allStatuses object. React setState calls inside the callback
    // are safe (batched by React) but the bracket-assignment was flagged by
    // concurrent-mutation-safety.test.ts.
    const tasks = (clusters || []).map(cluster => async () => {
      const status = await fetchSingleCluster(cluster)
      // Stream each result immediately — card re-renders progressively
      setStatuses(prev => ({ ...prev, [cluster]: status }))
      setClustersChecked(prev => prev + 1)
      // Clear loading state once first cluster with data arrives
      if (!initialLoadDone.current && status.installed) {
        initialLoadDone.current = true
        setIsLoading(false)
      }
      return { cluster, status }
    })

    const settled = await settledWithConcurrency(tasks)

    // Aggregate after all tasks settle — no shared mutation during concurrency
    const allStatuses: Record<string, KyvernoClusterStatus> = {}
    for (const result of (settled || [])) {
      if (result.status === 'fulfilled') {
        allStatuses[result.value.cluster] = result.value.status
      }
    }

    // Final: save complete cache and clear refresh state
    const allErrored = Object.keys(allStatuses).length > 0 &&
      Object.values(allStatuses).every(s => !!s.error)
    if (allErrored) {
      setConsecutiveFailures(prev => prev + 1)
    } else {
      setConsecutiveFailures(0)
    }
    saveToCache(allStatuses)
    setLastRefresh(new Date())
    initialLoadDone.current = true
    setIsLoading(false)
    setIsRefreshing(false)
    } finally {
      fetchInProgress.current = false
    }
  }, [clusters])

  // Demo mode
  useEffect(() => {
    if (isDemoMode) {
      const demoNames = clusters.length > 0
        ? clusters
        : ['us-east-1', 'eu-central-1', 'us-west-2']
      const demoStatuses: Record<string, KyvernoClusterStatus> = {}
      for (const name of (demoNames || [])) {
        demoStatuses[name] = getDemoStatus(name)
      }
      setStatuses(demoStatuses)
      setClustersChecked(demoNames.length)
      setIsLoading(false)
      setLastRefresh(new Date())
      initialLoadDone.current = true
      return
    }

    if (clusters.length > 0) {
      refetch()
    } else if (!clustersLoading) {
      // Only clear loading when cluster list has actually been fetched
      // (prevents premature empty state while useClusters is still resolving)
      setIsLoading(false)
    }
  }, [clusterNamesKey, clustersLoading, isDemoMode, refetch])

  // Register with unified mode transition system so skeleton/refetch works
  // in sync with all other cards when demo mode is toggled
  useEffect(() => {
    registerCacheReset('kyverno', () => {
      clearCache()
      setStatuses({})
      setIsLoading(true)
      setLastRefresh(null)
      setClustersChecked(0)
      initialLoadDone.current = false
    })

    const unregisterRefetch = registerRefetch('kyverno', () => {
      refetch(false)
    })

    return () => {
      unregisterCacheReset('kyverno')
      unregisterRefetch()
    }
  }, [refetch])

  // Auto-refresh — always poll when clusters exist so we detect tools
  // that get installed later or clusters that become reachable
  useEffect(() => {
    if (isDemoMode || clusters.length === 0) return

    const interval = setInterval(() => refetch(true), REFRESH_INTERVAL_MS)
    return () => clearInterval(interval)
  }, [clusters.length, refetch, isDemoMode])

  const isDemoData = isDemoMode
  const installed = Object.values(statuses).some(s => s.installed)

  /** True when at least one cluster had a fetch error (distinct from "not installed") */
  const hasErrors = Object.values(statuses).some(s => !!s.error)

  return {
    statuses,
    isLoading,
    isRefreshing,
    lastRefresh,
    installed,
    /** True when at least one cluster had a fetch error */
    hasErrors,
    isDemoData,
    /** Number of consecutive full-refresh failures (all clusters errored) */
    consecutiveFailures,
    /** Number of clusters checked so far (for progressive UI) */
    clustersChecked,
    /** Total number of clusters being checked */
    totalClusters: clusters.length,
    /** Set when scanning is unavailable (e.g. in-cluster mode without kc-agent) */
    unavailableReason,
    refetch }
}

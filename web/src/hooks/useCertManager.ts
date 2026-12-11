import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useClusters } from './useMCP'
import { kubectlProxy } from '../lib/kubectlProxy'
import { useDemoMode } from './useDemoMode'
import { DEFAULT_REFRESH_INTERVAL_MS as REFRESH_INTERVAL_MS } from '../lib/constants'
import { KUBECTL_DEFAULT_TIMEOUT_MS, KUBECTL_MEDIUM_TIMEOUT_MS, METRICS_SERVER_TIMEOUT_MS } from '../lib/constants/network'
import { MS_PER_DAY } from '../lib/constants/time'


// Days before expiration to consider "expiring soon"
const EXPIRING_SOON_DAYS = 30

// sessionStorage cache key and helpers
// security: stored in sessionStorage, not localStorage — cert-manager data contains
// cluster certificate metadata; sessionStorage clears on tab close to reduce exposure window
const CACHE_KEY = 'kc-cert-manager-cache'

interface CacheData {
  certificates: Certificate[]
  issuers: Issuer[]
  installed: boolean
  timestamp: number
}

function safeJsonParse<T>(raw: string, fallback: T, context: string): T {
  try {
    return JSON.parse(raw) as T
  } catch (err) {
    console.error(`[useCertManager] Failed to parse ${context}, using default`, err)
    reportCertManagerParseError(context, err)
    return fallback
  }
}

/**
 * #25716 — surface a corrupted cert-manager cache parse to the user
 * (ErrorToastListener renders `storage-error` toasts) instead of silently
 * falling back to defaults.
 */
function reportCertManagerParseError(context: string, err: unknown): void {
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

function loadFromCache(): CacheData | null {
  try {
    const stored = sessionStorage.getItem(CACHE_KEY)
    if (!stored) return null
    const data = safeJsonParse<CacheData | null>(stored, null, 'sessionStorage cache')
    if (!data) {
      return null
    }
    // Convert date strings back to Date objects
    data.certificates = data.certificates.map(c => ({
      ...c,
      notBefore: c.notBefore ? new Date(c.notBefore) : undefined,
      notAfter: c.notAfter ? new Date(c.notAfter) : undefined,
      renewalTime: c.renewalTime ? new Date(c.renewalTime) : undefined }))
    return data
  } catch {
    return null
  }
}

function saveToCache(certificates: Certificate[], issuers: Issuer[], installed: boolean): void {
  try {
    // Deliberate accepted risk: cert metadata cached in sessionStorage for UX; cleared on tab close.
    // Data contains certificate names and expiry dates only — no private keys or secrets.
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ // lgtm[js/clear-text-storage-of-sensitive-data]
      certificates,
      issuers,
      installed,
      timestamp: Date.now() }))
  } catch {
    // Ignore storage errors
  }
}

export interface Certificate {
  id: string
  name: string
  namespace: string
  cluster: string
  dnsNames: string[]
  issuerName: string
  issuerKind: 'Issuer' | 'ClusterIssuer'
  secretName: string
  status: 'ready' | 'pending' | 'failed' | 'expiring' | 'expired'
  notBefore?: Date
  notAfter?: Date
  renewalTime?: Date
  message?: string
}

export interface Issuer {
  id: string
  name: string
  namespace?: string // undefined for ClusterIssuers
  cluster: string
  kind: 'Issuer' | 'ClusterIssuer'
  type: 'ACME' | 'CA' | 'SelfSigned' | 'Vault' | 'Venafi' | 'Other'
  status: 'ready' | 'not-ready' | 'unknown'
  certificateCount: number
}

export interface CertManagerStatus {
  installed: boolean
  totalCertificates: number
  validCertificates: number
  expiringSoon: number
  expired: number
  pending: number
  failed: number
  issuers: Issuer[]
  recentRenewals: number // renewals in last 24h
}

interface CertificateResource {
  metadata: {
    name: string
    namespace: string
    creationTimestamp?: string
  }
  spec: {
    dnsNames?: string[]
    issuerRef: {
      name: string
      kind?: string
    }
    secretName?: string
    duration?: string
    renewBefore?: string
  }
  status?: {
    conditions?: Array<{
      type: string
      status: string
      reason?: string
      message?: string
      lastTransitionTime?: string
    }>
    notBefore?: string
    notAfter?: string
    renewalTime?: string
  }
}

interface IssuerResource {
  metadata: {
    name: string
    namespace?: string
  }
  spec: {
    acme?: object
    ca?: object
    selfSigned?: object
    vault?: object
    venafi?: object
  }
  status?: {
    conditions?: Array<{
      type: string
      status: string
    }>
  }
}

function detectIssuerType(spec: IssuerResource['spec']): Issuer['type'] {
  if (spec.acme) return 'ACME'
  if (spec.ca) return 'CA'
  if (spec.selfSigned) return 'SelfSigned'
  if (spec.vault) return 'Vault'
  if (spec.venafi) return 'Venafi'
  return 'Other'
}

function getCertificateStatus(cert: CertificateResource): Certificate['status'] {
  const conditions = cert.status?.conditions || []
  const readyCondition = conditions.find(c => c.type === 'Ready')

  if (!readyCondition) return 'pending'

  if (readyCondition.status === 'True') {
    // Check expiration
    const notAfter = cert.status?.notAfter ? new Date(cert.status.notAfter) : null
    if (notAfter) {
      const now = new Date()
      if (notAfter < now) return 'expired'

      const daysUntilExpiry = (notAfter.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
      if (daysUntilExpiry <= EXPIRING_SOON_DAYS) return 'expiring'
    }
    return 'ready'
  }

  if (readyCondition.reason === 'Failed' || readyCondition.reason === 'Error') {
    return 'failed'
  }

  return 'pending'
}

function getIssuerStatus(issuer: IssuerResource): Issuer['status'] {
  const conditions = issuer.status?.conditions || []
  const readyCondition = conditions.find(c => c.type === 'Ready')

  if (!readyCondition) return 'unknown'
  return readyCondition.status === 'True' ? 'ready' : 'not-ready'
}

/**
 * Hook to fetch cert-manager data from clusters
 */
// Demo certificates for demo mode
function getDemoCertificates(): Certificate[] {
  return [
    { id: 'demo/default/app-tls', name: 'app-tls', namespace: 'default', cluster: 'us-east-1', dnsNames: ['app.example.com'], issuerName: 'letsencrypt-prod', issuerKind: 'ClusterIssuer', secretName: 'app-tls-secret', status: 'ready', notAfter: new Date(Date.now() + 60 * 86400000) },
    { id: 'demo/monitoring/grafana-tls', name: 'grafana-tls', namespace: 'monitoring', cluster: 'us-east-1', dnsNames: ['grafana.example.com'], issuerName: 'letsencrypt-prod', issuerKind: 'ClusterIssuer', secretName: 'grafana-tls', status: 'ready', notAfter: new Date(Date.now() + 45 * 86400000) },
    { id: 'demo/ingress/api-tls', name: 'api-tls', namespace: 'ingress', cluster: 'eu-central-1', dnsNames: ['api.example.com', 'api-v2.example.com'], issuerName: 'letsencrypt-staging', issuerKind: 'ClusterIssuer', secretName: 'api-tls', status: 'expiring', notAfter: new Date(Date.now() + 15 * 86400000) },
    { id: 'demo/default/old-cert', name: 'old-cert', namespace: 'default', cluster: 'us-west-2', dnsNames: ['old.example.com'], issuerName: 'self-signed', issuerKind: 'Issuer', secretName: 'old-cert', status: 'expired', notAfter: new Date(Date.now() - 5 * 86400000) },
  ]
}

function getDemoIssuers(): Issuer[] {
  return [
    { id: 'demo/letsencrypt-prod', name: 'letsencrypt-prod', cluster: 'us-east-1', kind: 'ClusterIssuer', type: 'ACME', status: 'ready', certificateCount: 2 },
    { id: 'demo/letsencrypt-staging', name: 'letsencrypt-staging', cluster: 'eu-central-1', kind: 'ClusterIssuer', type: 'ACME', status: 'ready', certificateCount: 1 },
    { id: 'demo/default/self-signed', name: 'self-signed', namespace: 'default', cluster: 'us-west-2', kind: 'Issuer', type: 'SelfSigned', status: 'ready', certificateCount: 1 },
  ]
}

function getClusterDependencyKey(clusters: string[]): string {
  return [...(clusters || [])].sort().join(',')
}

export function useCertManager() {
  const { isDemoMode: demoMode } = useDemoMode()
  const { deduplicatedClusters: allClusters } = useClusters()

  // Initialize state from cache — snapshot ref value to avoid reading ref during render
  const cachedData = useRef(loadFromCache())
  const cachedSnapshot = cachedData.current
  const [certificates, setCertificates] = useState<Certificate[]>(cachedSnapshot?.certificates || [])
  const [issuers, setIssuers] = useState<Issuer[]>(cachedSnapshot?.issuers || [])
  const [installed, setInstalled] = useState(cachedSnapshot?.installed || false)
  const [isLoading, setIsLoading] = useState(!cachedSnapshot) // Only show loading if no cache
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [isDemoData, setIsDemoData] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [consecutiveFailures, setConsecutiveFailures] = useState(0)
  const [lastRefresh, setLastRefresh] = useState<Date | null>(
    cachedSnapshot?.timestamp ? new Date(cachedSnapshot.timestamp) : null
  )
  const initialLoadDone = useRef(!!cachedSnapshot)
  /** Guard to prevent concurrent refetch calls from flooding the request queue */
  const fetchInProgress = useRef(false)

  // Filter to reachable clusters
  const clusters = useMemo(
    () => (allClusters || []).filter(c => c.reachable === true).map(c => c.name),
    [allClusters],
  )
  const clusterDependencyKey = useMemo(() => getClusterDependencyKey(clusters), [clusters])
  const clustersRef = useRef(clusters)
  clustersRef.current = clusters

  const refetch = useCallback(async (silent = false) => {
    const currentClusters = clustersRef.current

    if (currentClusters.length === 0) {
      setIsDemoData(false)
      setIsLoading(false)
      return
    }

    // Skip if a fetch is already in progress to prevent queue flooding
    if (fetchInProgress.current) return
    fetchInProgress.current = true
    setIsDemoData(false)

    if (!silent) {
      setIsRefreshing(true)
      if (!initialLoadDone.current) {
        setIsLoading(true)
      }
    }

    const allCertificates: Certificate[] = []
    const allIssuers: Issuer[] = []
    let certManagerFound = false

    try {
      for (const cluster of (currentClusters || [])) {
        try {
          // First check if cert-manager CRD exists
          const crdCheck = await kubectlProxy.exec(
            ['get', 'crd', 'certificates.cert-manager.io', '-o', 'name'],
            { context: cluster, timeout: METRICS_SERVER_TIMEOUT_MS }
          )

          if (crdCheck.exitCode !== 0) {
            // cert-manager not installed on this cluster
            continue
          }

          certManagerFound = true

          // Fetch Certificates
          const certResponse = await kubectlProxy.exec(
            ['get', 'certificates', '-A', '-o', 'json'],
            { context: cluster, timeout: KUBECTL_MEDIUM_TIMEOUT_MS }
          )

          if (certResponse.exitCode === 0 && certResponse.output) {
            const data = safeJsonParse<{ items?: CertificateResource[] }>(certResponse.output, { items: [] }, `${cluster} certificates`)
            const items = (data.items || []) as CertificateResource[]

            for (const cert of (items || [])) {
              const status = getCertificateStatus(cert)
              allCertificates.push({
                id: `${cluster}/${cert.metadata.namespace}/${cert.metadata.name}`,
                name: cert.metadata.name,
                namespace: cert.metadata.namespace,
                cluster,
                dnsNames: cert.spec.dnsNames || [],
                issuerName: cert.spec.issuerRef.name,
                issuerKind: (cert.spec.issuerRef.kind || 'Issuer') as 'Issuer' | 'ClusterIssuer',
                secretName: cert.spec.secretName || cert.metadata.name,
                status,
                notBefore: cert.status?.notBefore ? new Date(cert.status.notBefore) : undefined,
                notAfter: cert.status?.notAfter ? new Date(cert.status.notAfter) : undefined,
                renewalTime: cert.status?.renewalTime ? new Date(cert.status.renewalTime) : undefined,
                message: cert.status?.conditions?.find(c => c.type === 'Ready')?.message })
            }
          }

          // Fetch Issuers
          const issuerResponse = await kubectlProxy.exec(
            ['get', 'issuers', '-A', '-o', 'json'],
            { context: cluster, timeout: KUBECTL_DEFAULT_TIMEOUT_MS }
          )

          if (issuerResponse.exitCode === 0 && issuerResponse.output) {
            const data = safeJsonParse<{ items?: IssuerResource[] }>(issuerResponse.output, { items: [] }, `${cluster} issuers`)
            const items = (data.items || []) as IssuerResource[]

            for (const issuer of (items || [])) {
              allIssuers.push({
                id: `${cluster}/${issuer.metadata.namespace}/${issuer.metadata.name}`,
                name: issuer.metadata.name,
                namespace: issuer.metadata.namespace,
                cluster,
                kind: 'Issuer',
                type: detectIssuerType(issuer.spec),
                status: getIssuerStatus(issuer),
                certificateCount: 0, // Will be calculated later
              })
            }
          }

          // Fetch ClusterIssuers
          const clusterIssuerResponse = await kubectlProxy.exec(
            ['get', 'clusterissuers', '-o', 'json'],
            { context: cluster, timeout: KUBECTL_DEFAULT_TIMEOUT_MS }
          )

          if (clusterIssuerResponse.exitCode === 0 && clusterIssuerResponse.output) {
            const data = safeJsonParse<{ items?: IssuerResource[] }>(clusterIssuerResponse.output, { items: [] }, `${cluster} clusterissuers`)
            const items = (data.items || []) as IssuerResource[]

            for (const issuer of (items || [])) {
              allIssuers.push({
                id: `${cluster}/${issuer.metadata.name}`,
                name: issuer.metadata.name,
                namespace: undefined,
                cluster,
                kind: 'ClusterIssuer',
                type: detectIssuerType(issuer.spec),
                status: getIssuerStatus(issuer),
                certificateCount: 0 })
            }
          }
        } catch (err: unknown) {
          // Silence expected errors in demo mode (agent unavailable)
          const isDemoError = err instanceof Error && err.message.includes('demo mode')
          if (!isDemoError) {
            console.error(`[useCertManager] Error fetching from ${cluster}:`, err)
            // #25716 — surface per-cluster fetch failures to the user instead
            // of console-only; keeps demo-mode noise suppressed as before.
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('drilldown-ws-error', {
                detail: {
                  operation: `fetch cert-manager issuers for ${cluster}`,
                  error: err instanceof Error ? err.message : String(err),
                },
              }))
            }
          }
        }
      }

      // Calculate certificate counts per issuer
      for (const issuer of (allIssuers || [])) {
        issuer.certificateCount = allCertificates.filter(cert =>
          cert.cluster === issuer.cluster &&
          cert.issuerName === issuer.name &&
          (issuer.kind === 'ClusterIssuer' || cert.namespace === issuer.namespace)
        ).length
      }

      setCertificates(allCertificates)
      setIssuers(allIssuers)
      setInstalled(certManagerFound)
      setIsDemoData(false)
      setError(null)
      setConsecutiveFailures(0)
      setLastRefresh(new Date())
      initialLoadDone.current = true

      // Save to localStorage cache
      saveToCache(allCertificates, allIssuers, certManagerFound)
    } catch (err: unknown) {
      console.error('[useCertManager] Error:', err)
      setError(err instanceof Error ? err.message : 'Failed to fetch cert-manager data')
      setConsecutiveFailures(prev => prev + 1)
    } finally {
      setIsLoading(false)
      setIsRefreshing(false)
      fetchInProgress.current = false
    }
  }, [clusterDependencyKey])

  // Return demo data when in demo mode
  useEffect(() => {
    if (demoMode) {
      setCertificates(getDemoCertificates())
      setIssuers(getDemoIssuers())
      setInstalled(true)
      setIsDemoData(true)
      setIsLoading(false)
      setError(null)
      setConsecutiveFailures(0)
      setLastRefresh(new Date())
      initialLoadDone.current = true
      return
    }

    // Live mode: clear any stale demo badge state and fetch from clusters
    setIsDemoData(false)
    if (clusters.length > 0) {
      refetch()
    } else {
      setIsLoading(false)
    }
  }, [clusterDependencyKey, demoMode, refetch])

  // Auto-refresh (only in live mode)
  useEffect(() => {
    if (demoMode) return
    if (!installed) return

    const interval = setInterval(() => {
      refetch(true)
    }, REFRESH_INTERVAL_MS)

    return () => clearInterval(interval)
  }, [installed, refetch, demoMode])

  // Calculate status
  const status = useMemo((): CertManagerStatus => {
    const validCerts = certificates.filter(c => c.status === 'ready')
    const expiringSoon = certificates.filter(c => c.status === 'expiring')
    const expired = certificates.filter(c => c.status === 'expired')
    const pending = certificates.filter(c => c.status === 'pending')
    const failed = certificates.filter(c => c.status === 'failed')

    // Count recent renewals (certificates with renewalTime in last 24h)
    const oneDayAgo = new Date(Date.now() - MS_PER_DAY)
    const recentRenewals = certificates.filter(c =>
      c.renewalTime && c.renewalTime > oneDayAgo
    ).length

    return {
      installed,
      totalCertificates: certificates.length,
      validCertificates: validCerts.length,
      expiringSoon: expiringSoon.length,
      expired: expired.length,
      pending: pending.length,
      failed: failed.length,
      issuers,
      recentRenewals }
  }, [certificates, issuers, installed])

  return {
    certificates,
    issuers,
    status,
    isLoading,
    isRefreshing,
    isDemoData,
    error,
    consecutiveFailures,
    lastRefresh,
    refetch,
    isFailed: consecutiveFailures >= 3 }
}

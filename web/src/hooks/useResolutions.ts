/**
 * Resolution Memory System
 *
 * Saves successful resolutions from AI missions and automatically surfaces
 * them in future missions, showing users that their past knowledge is being leveraged.
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import { useAuth } from '../lib/auth'
import { getOrCreateAnonymousId } from '../lib/analytics-session'

export interface IssueSignature {
  /** Issue type: CrashLoopBackOff, OOMKilled, ImagePullBackOff, etc. */
  type: string
  /** Regex or keywords from error message */
  errorPattern?: string
  /** Resource kind: Pod, Deployment, Service, etc. */
  resourceKind?: string
  /** Optional namespace pattern */
  namespace?: string
}

export interface ResolutionSteps {
  /** Brief description of the fix */
  summary: string
  /** Step-by-step commands/actions */
  steps: string[]
  /** Config snippets if applicable */
  yaml?: string
}

export interface ResolutionContext {
  cluster?: string
  /** Operators involved: Istio, OPA, Kyverno, etc. */
  operators?: string[]
  k8sVersion?: string
}

export interface ResolutionEffectiveness {
  timesUsed: number
  timesSuccessful: number
  lastUsed?: string // ISO date string
}

export interface Resolution {
  id: string
  /** Source mission ID */
  missionId: string
  /** Creator user ID */
  userId: string
  /** User-editable title */
  title: string
  /** Personal or org-wide */
  visibility: 'private' | 'shared'
  /** Username if shared */
  sharedBy?: string
  issueSignature: IssueSignature
  resolution: ResolutionSteps
  context: ResolutionContext
  effectiveness: ResolutionEffectiveness
  createdAt: string // ISO date string
  updatedAt: string // ISO date string
}

const RESOLUTIONS_STORAGE_KEY = 'kc_resolutions'
const SHARED_RESOLUTIONS_KEY = 'kc_shared_resolutions'
const RESOLUTIONS_UPDATED_EVENT = 'kc:resolutions-updated'

interface ResolutionStoreSnapshot {
  resolutions: Resolution[]
  sharedResolutions: Resolution[]
}

// Common Kubernetes issue patterns for auto-detection
const ISSUE_PATTERNS: { pattern: RegExp; type: string; resourceKind?: string }[] = [
  { pattern: /crashloopbackoff/i, type: 'CrashLoopBackOff', resourceKind: 'Pod' },
  { pattern: /oomkilled|out of memory|memory limit/i, type: 'OOMKilled', resourceKind: 'Pod' },
  { pattern: /imagepullbackoff|errimagepull/i, type: 'ImagePullBackOff', resourceKind: 'Pod' },
  { pattern: /pending.*unschedulable/i, type: 'Unschedulable', resourceKind: 'Pod' },
  { pattern: /readiness probe failed/i, type: 'ReadinessProbe', resourceKind: 'Pod' },
  { pattern: /liveness probe failed/i, type: 'LivenessProbe', resourceKind: 'Pod' },
  { pattern: /failed to pull image/i, type: 'ImagePull', resourceKind: 'Pod' },
  { pattern: /insufficient (cpu|memory)/i, type: 'InsufficientResources', resourceKind: 'Node' },
  { pattern: /certificate.*expired/i, type: 'CertificateExpired' },
  { pattern: /connection refused/i, type: 'ConnectionRefused' },
  { pattern: /service.*not found/i, type: 'ServiceNotFound', resourceKind: 'Service' },
  { pattern: /configmap.*not found/i, type: 'ConfigMapNotFound', resourceKind: 'ConfigMap' },
  { pattern: /secret.*not found/i, type: 'SecretNotFound', resourceKind: 'Secret' },
  { pattern: /pvc.*pending/i, type: 'PVCPending', resourceKind: 'PersistentVolumeClaim' },
  { pattern: /node.*not ready/i, type: 'NodeNotReady', resourceKind: 'Node' },
  { pattern: /deployment.*failed/i, type: 'DeploymentFailed', resourceKind: 'Deployment' },
  { pattern: /rollout.*stuck/i, type: 'RolloutStuck', resourceKind: 'Deployment' },
  { pattern: /quota.*exceeded/i, type: 'QuotaExceeded' },
  { pattern: /network policy/i, type: 'NetworkPolicy', resourceKind: 'NetworkPolicy' },
  { pattern: /rbac|unauthorized|forbidden/i, type: 'RBAC' },
  { pattern: /opa|gatekeeper.*violation/i, type: 'PolicyViolation' },
]

/**
 * Auto-detect issue signature from text content (mission title, description, messages)
 */
export function detectIssueSignature(content: string): Partial<IssueSignature> {
  const normalizedContent = content.toLowerCase()

  for (const { pattern, type, resourceKind } of ISSUE_PATTERNS) {
    if (pattern.test(normalizedContent)) {
      // Extract namespace if mentioned
      const nsMatch = content.match(/namespace[:\s]+["']?([a-z0-9-]+)["']?/i)

      return {
        type,
        resourceKind,
        namespace: nsMatch?.[1],
        errorPattern: extractErrorPattern(content) }
    }
  }

  return {
    type: 'Unknown',
    errorPattern: extractErrorPattern(content) }
}

/**
 * Extract meaningful error pattern from text
 */
function extractErrorPattern(content: string): string | undefined {
  // Look for error messages in quotes or after common prefixes
  const errorPatterns = [
    /error[:\s]+["']?([^"'\n]{10,100})["']?/i,
    /failed[:\s]+["']?([^"'\n]{10,100})["']?/i,
    /reason[:\s]+["']?([^"'\n]{10,100})["']?/i,
    /message[:\s]+["']?([^"'\n]{10,100})["']?/i,
  ]

  for (const pattern of (errorPatterns || [])) {
    const match = content.match(pattern)
    if (match) {
      return match[1].trim()
    }
  }

  return undefined
}

/**
 * Calculate similarity score between two issue signatures (0-1)
 */
export function calculateSignatureSimilarity(a: IssueSignature, b: IssueSignature): number {
  let score = 0
  let factors = 0

  // Issue type match (most important)
  if (a.type && b.type) {
    factors += 3
    if (a.type.toLowerCase() === b.type.toLowerCase()) {
      score += 3
    }
  }

  // Resource kind match
  if (a.resourceKind && b.resourceKind) {
    factors += 1
    if (a.resourceKind.toLowerCase() === b.resourceKind.toLowerCase()) {
      score += 1
    }
  }

  // Namespace match (optional, less weight)
  if (a.namespace && b.namespace) {
    factors += 0.5
    if (a.namespace.toLowerCase() === b.namespace.toLowerCase()) {
      score += 0.5
    }
  }

  // Error pattern similarity (fuzzy match)
  if (a.errorPattern && b.errorPattern) {
    factors += 1
    const similarity = calculateStringSimilarity(a.errorPattern, b.errorPattern)
    score += similarity
  }

  return factors > 0 ? score / factors : 0
}

/**
 * Simple string similarity using Jaccard index on words
 */
function calculateStringSimilarity(a: string, b: string): number {
  const wordsA = new Set(a.toLowerCase().split(/\s+/).filter(w => w.length > 2))
  const wordsB = new Set(b.toLowerCase().split(/\s+/).filter(w => w.length > 2))

  const intersection = new Set([...wordsA].filter(x => wordsB.has(x)))
  const union = new Set([...wordsA, ...wordsB])

  return union.size > 0 ? intersection.size / union.size : 0
}

/**
 * Load resolutions from localStorage.
 * #25716 — storage failures dispatch the `storage-error` event that
 * ErrorToastListener toasts (critical severity) instead of staying
 * console-only.
 */
function loadResolutions(): Resolution[] {
  try {
    const stored = localStorage.getItem(RESOLUTIONS_STORAGE_KEY)
    if (stored) {
      return JSON.parse(stored)
    }
  } catch (e: unknown) {
    console.error('Failed to load resolutions from localStorage:', e)
    dispatchResolutionStorageError('getItem', RESOLUTIONS_STORAGE_KEY, e)
  }
  return []
}

/**
 * Save resolutions to localStorage
 */
function saveResolutions(resolutions: Resolution[]): void {
  try {
    localStorage.setItem(RESOLUTIONS_STORAGE_KEY, JSON.stringify(resolutions))
  } catch (e: unknown) {
    console.error('Failed to save resolutions to localStorage:', e)
    dispatchResolutionStorageError('setItem', RESOLUTIONS_STORAGE_KEY, e)
  }
}

/**
 * Load shared resolutions from localStorage (simulates org-wide in MVP)
 */
function loadSharedResolutions(): Resolution[] {
  try {
    const stored = localStorage.getItem(SHARED_RESOLUTIONS_KEY)
    if (stored) {
      return JSON.parse(stored)
    }
  } catch (e: unknown) {
    console.error('Failed to load shared resolutions from localStorage:', e)
    dispatchResolutionStorageError('getItem', SHARED_RESOLUTIONS_KEY, e)
  }
  return []
}

/**
 * Save shared resolutions to localStorage
 */
function saveSharedResolutions(resolutions: Resolution[]): void {
  try {
    localStorage.setItem(SHARED_RESOLUTIONS_KEY, JSON.stringify(resolutions))
  } catch (e: unknown) {
    console.error('Failed to save shared resolutions to localStorage:', e)
    dispatchResolutionStorageError('setItem', SHARED_RESOLUTIONS_KEY, e)
  }
}

/**
 * Report a resolution-store storage failure through the shared
 * `storage-error` window event (severity: critical — a failed save means
 * the user's resolution data is lost, which ErrorToastListener toasts).
 */
function dispatchResolutionStorageError(operation: string, key: string, error: unknown): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('storage-error', {
    detail: {
      operation,
      key: encodeURIComponent(key),
      error: error instanceof Error ? error.message : String(error),
      severity: 'critical',
    },
  }))
}

function loadResolutionSnapshot(): ResolutionStoreSnapshot {
  return {
    resolutions: loadResolutions(),
    sharedResolutions: loadSharedResolutions(),
  }
}

function persistResolutionSnapshot(snapshot: ResolutionStoreSnapshot): void {
  saveResolutions(snapshot.resolutions)
  saveSharedResolutions(snapshot.sharedResolutions)

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<ResolutionStoreSnapshot>(RESOLUTIONS_UPDATED_EVENT, {
      detail: snapshot,
    }))
  }
}

export interface SimilarResolution {
  resolution: Resolution
  similarity: number
  source: 'personal' | 'shared'
}

/**
 * Standalone function to find similar resolutions without needing the hook.
 * Reads directly from localStorage. Use in places where hooks can't be called.
 */
export function findSimilarResolutionsStandalone(
  signature: IssueSignature,
  options?: { minSimilarity?: number; limit?: number }
): SimilarResolution[] {
  const minSimilarity = options?.minSimilarity ?? 0.5
  const limit = options?.limit ?? 5

  const resolutions = loadResolutions()
  const sharedResolutions = loadSharedResolutions()
  const results: SimilarResolution[] = []

  for (const resolution of (resolutions || [])) {
    const similarity = calculateSignatureSimilarity(signature, resolution.issueSignature)
    if (similarity >= minSimilarity) {
      results.push({ resolution, similarity, source: 'personal' })
    }
  }

  for (const resolution of (sharedResolutions || [])) {
    const similarity = calculateSignatureSimilarity(signature, resolution.issueSignature)
    if (similarity >= minSimilarity) {
      results.push({ resolution, similarity, source: 'shared' })
    }
  }

  return results.sort((a, b) => b.similarity - a.similarity).slice(0, limit)
}

/**
 * Generate AI prompt context from similar resolutions.
 * Use this to inject resolution knowledge into AI prompts.
 */
export function generateResolutionPromptContext(similarResolutions: SimilarResolution[]): string {
  if (similarResolutions.length === 0) return ''

  const lines = [
    '\n---',
    'PREVIOUS SUCCESSFUL RESOLUTIONS (from your knowledge base):',
  ]

  for (let i = 0; i < Math.min(3, similarResolutions.length); i++) {
    const { resolution, source } = similarResolutions[i]
    const eff = resolution.effectiveness
    const successRate = eff.timesUsed > 0
      ? `${Math.round((eff.timesSuccessful / eff.timesUsed) * 100)}% success rate`
      : 'new resolution'

    lines.push(`\n${i + 1}. [${source === 'personal' ? 'Your history' : 'Team knowledge'}] "${resolution.title}" (${successRate})`)
    lines.push(`   Issue type: ${resolution.issueSignature.type}`)
    lines.push(`   Fix: ${resolution.resolution.summary}`)
    if (resolution.resolution.steps.length > 0) {
      lines.push(`   Steps: ${resolution.resolution.steps.slice(0, 3).join(' → ')}`)
    }
  }

  lines.push('\nConsider these past resolutions when diagnosing and recommending fixes.')
  lines.push('---\n')

  return lines.join('\n')
}

/**
 * Hook for managing resolution memory
 */
export function useResolutions() {
  const { user } = useAuth()
  const [{ resolutions, sharedResolutions }, setSnapshot] = useState<ResolutionStoreSnapshot>(() => loadResolutionSnapshot())
  const resolutionsRef = useRef(resolutions)
  const sharedResolutionsRef = useRef(sharedResolutions)

  const syncSnapshot = useCallback((nextSnapshot: ResolutionStoreSnapshot) => {
    resolutionsRef.current = nextSnapshot.resolutions
    sharedResolutionsRef.current = nextSnapshot.sharedResolutions
    setSnapshot(nextSnapshot)
  }, [])

  useEffect(() => {
    resolutionsRef.current = resolutions
    sharedResolutionsRef.current = sharedResolutions
  }, [resolutions, sharedResolutions])

  useEffect(() => {
    if (typeof window === 'undefined') return

    const handleResolutionsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<ResolutionStoreSnapshot>).detail
      syncSnapshot(detail ?? loadResolutionSnapshot())
    }

    const handleStorage = (event: StorageEvent) => {
      if (event.key && event.key !== RESOLUTIONS_STORAGE_KEY && event.key !== SHARED_RESOLUTIONS_KEY) {
        return
      }
      syncSnapshot(loadResolutionSnapshot())
    }

    window.addEventListener(RESOLUTIONS_UPDATED_EVENT, handleResolutionsUpdated as EventListener)
    window.addEventListener('storage', handleStorage)

    return () => {
      window.removeEventListener(RESOLUTIONS_UPDATED_EVENT, handleResolutionsUpdated as EventListener)
      window.removeEventListener('storage', handleStorage)
    }
  }, [syncSnapshot])

  const commitSnapshot = (nextSnapshot: ResolutionStoreSnapshot): void => {
    syncSnapshot(nextSnapshot)
    persistResolutionSnapshot(nextSnapshot)
  }

  /**
   * Find similar resolutions based on issue signature
   */
  const findSimilarResolutions = (
    signature: IssueSignature,
    options?: { minSimilarity?: number; limit?: number }
  ): SimilarResolution[] => {
    const minSimilarity = options?.minSimilarity ?? 0.5
    const limit = options?.limit ?? 10

    const results: SimilarResolution[] = []

    // Search personal resolutions
    for (const resolution of (resolutions || [])) {
      const similarity = calculateSignatureSimilarity(signature, resolution.issueSignature)
      if (similarity >= minSimilarity) {
        results.push({ resolution, similarity, source: 'personal' })
      }
    }

    // Search shared resolutions
    for (const resolution of (sharedResolutions || [])) {
      const similarity = calculateSignatureSimilarity(signature, resolution.issueSignature)
      if (similarity >= minSimilarity) {
        results.push({ resolution, similarity, source: 'shared' })
      }
    }

    // Sort by effectiveness (success rate) then similarity
    return results
      .sort((a, b) => {
        // Calculate success rate
        const rateA = a.resolution.effectiveness.timesUsed > 0
          ? a.resolution.effectiveness.timesSuccessful / a.resolution.effectiveness.timesUsed
          : 0
        const rateB = b.resolution.effectiveness.timesUsed > 0
          ? b.resolution.effectiveness.timesSuccessful / b.resolution.effectiveness.timesUsed
          : 0

        // Primary sort by success rate, secondary by similarity
        if (Math.abs(rateA - rateB) > 0.1) {
          return rateB - rateA
        }
        return b.similarity - a.similarity
      })
      .slice(0, limit)
  }

  /**
   * Save a new resolution
   */
  const saveResolution = (
    params: {
      missionId: string
      title: string
      issueSignature: IssueSignature
      resolution: ResolutionSteps
      context?: ResolutionContext
      visibility?: 'private' | 'shared'
    }
  ): Resolution => {
    const now = new Date().toISOString()
    const newResolution: Resolution = {
      id: `res-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      missionId: params.missionId,
      userId: user?.id ?? getOrCreateAnonymousId(),
      title: params.title,
      visibility: params.visibility ?? 'private',
      issueSignature: params.issueSignature,
      resolution: params.resolution,
      context: params.context ?? {},
      effectiveness: {
        timesUsed: 0,
        timesSuccessful: 0,
      },
      createdAt: now,
      updatedAt: now,
    }

    const nextSnapshot = params.visibility === 'shared'
      ? {
          resolutions: resolutionsRef.current,
          sharedResolutions: [{ ...newResolution, sharedBy: 'You' }, ...sharedResolutionsRef.current],
        }
      : {
          resolutions: [newResolution, ...resolutionsRef.current],
          sharedResolutions: sharedResolutionsRef.current,
        }

    commitSnapshot(nextSnapshot)
    return nextSnapshot.sharedResolutions[0]?.id === newResolution.id
      ? nextSnapshot.sharedResolutions[0]
      : nextSnapshot.resolutions[0]
  }

  /**
   * Update an existing resolution
   */
  const updateResolution = (
    id: string,
    updates: Partial<Omit<Resolution, 'id' | 'createdAt'>>
  ): void => {
    const updateFn = (items: Resolution[]) =>
      items.map(r => r.id === id ? { ...r, ...updates, updatedAt: new Date().toISOString() } : r)

    commitSnapshot({
      resolutions: updateFn(resolutionsRef.current),
      sharedResolutions: updateFn(sharedResolutionsRef.current),
    })
  }

  /**
   * Delete a resolution
   */
  const deleteResolution = (id: string): void => {
    commitSnapshot({
      resolutions: resolutionsRef.current.filter(r => r.id !== id),
      sharedResolutions: sharedResolutionsRef.current.filter(r => r.id !== id),
    })
  }

  /**
   * Record usage of a resolution (after user applies it)
   */
  const recordUsage = (id: string, successful: boolean): void => {
    const updateFn = (items: Resolution[]) =>
      items.map(r => {
        if (r.id !== id) return r
        return {
          ...r,
          effectiveness: {
            timesUsed: r.effectiveness.timesUsed + 1,
            timesSuccessful: r.effectiveness.timesSuccessful + (successful ? 1 : 0),
            lastUsed: new Date().toISOString(),
          },
          updatedAt: new Date().toISOString(),
        }
      })

    commitSnapshot({
      resolutions: updateFn(resolutionsRef.current),
      sharedResolutions: updateFn(sharedResolutionsRef.current),
    })
  }

  /**
   * Share a personal resolution to org
   */
  const shareResolution = (id: string): void => {
    const resolution = resolutionsRef.current.find(r => r.id === id)
    if (!resolution) return

    commitSnapshot({
      resolutions: resolutionsRef.current.filter(r => r.id !== id),
      sharedResolutions: [{
        ...resolution,
        visibility: 'shared',
        sharedBy: 'You',
        updatedAt: new Date().toISOString(),
      }, ...sharedResolutionsRef.current],
    })
  }

  /**
   * Get resolution by ID
   */
  const getResolution = (id: string): Resolution | undefined => {
    return resolutions.find(r => r.id === id) ?? sharedResolutions.find(r => r.id === id)
  }

  /**
   * Generate AI prompt context from related resolutions
   */
  const generatePromptContext = (similarResolutions: SimilarResolution[]): string => {
    if (similarResolutions.length === 0) return ''

    const lines = ['Previous successful resolutions for similar issues:']

    for (let i = 0; i < Math.min(3, similarResolutions.length); i++) {
      const { resolution, source } = similarResolutions[i]
      const eff = resolution.effectiveness
      const successRate = eff.timesUsed > 0
        ? `${Math.round((eff.timesSuccessful / eff.timesUsed) * 100)}% success`
        : 'not yet tested'

      lines.push(`${i + 1}. [${source === 'personal' ? 'Personal' : 'Org'}] ${resolution.title} (${successRate})`)
      lines.push(`   Fix: ${resolution.resolution.summary}`)
      if (resolution.resolution.steps.length > 0) {
        lines.push(`   Steps: ${resolution.resolution.steps.slice(0, 2).join('; ')}${resolution.resolution.steps.length > 2 ? '...' : ''}`)
      }
    }

    return lines.join('\n')
  }

  return {
    resolutions,
    sharedResolutions,
    allResolutions: [...resolutions, ...sharedResolutions],
    findSimilarResolutions,
    saveResolution,
    updateResolution,
    deleteResolution,
    recordUsage,
    shareResolution,
    getResolution,
    generatePromptContext,
    detectIssueSignature }
}

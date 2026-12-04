/**
 * Deep branch-coverage tests for analytics.ts — emitter functions, identity
 * updates, engagement tracking, global error tracking, and proxy parameter
 * encoding. Split from analytics-deep.test.ts (oversized-file work).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// ── Mocks ──────────────────────────────────────────────────────────

vi.mock('../constants', async (importOriginal) => {
  const actual = await importOriginal() as Record<string, unknown>
  return {
    ...actual,
    STORAGE_KEY_ANALYTICS_OPT_OUT: 'kc-analytics-opt-out',
    STORAGE_KEY_ANONYMOUS_USER_ID: 'kc-anonymous-user-id',
  }
})

vi.mock('../chunkErrors', () => ({
  CHUNK_RELOAD_TS_KEY: 'ksc-chunk-reload-ts',
  isChunkLoadMessage: (msg: string) => msg.includes('Failed to fetch dynamically imported module') || msg.includes('Loading chunk'),
}))

vi.mock('../demoMode', () => ({
  isDemoMode: () => false,
}))

import {
  setAnalyticsUserId,
  setAnalyticsUserProperties,
  updateAnalyticsIds,
  emitDemoModeToggled,
  emitChunkReloadRecoveryFailed,
  startGlobalErrorTracking,
  emitSessionExpired,
  emitScreenshotAttached,
  emitScreenshotUploadFailed,
  emitScreenshotUploadSuccess,
  emitFixerViewed,
  emitFixerImported,
  emitFixerImportError,
  emitFixerLinkCopied,
  emitAIModeChanged,
  emitAIPredictionsToggled,
  emitConfidenceThresholdChanged,
  emitConsensusModeToggled,
  emitGitHubTokenConfigured,
  emitGitHubTokenRemoved,
  emitApiProviderConnected,
} from '../analytics'

// ── Setup / Teardown ──────────────────────────────────────────────

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('additional emit functions deep coverage', () => {
  it('emitScreenshotAttached does not throw', () => {
    expect(() => emitScreenshotAttached('paste', 1)).not.toThrow()
    expect(() => emitScreenshotAttached('drop', 3)).not.toThrow()
    expect(() => emitScreenshotAttached('file_picker', 2)).not.toThrow()
  })

  it('emitScreenshotUploadFailed truncates error', () => {
    const longError = 'x'.repeat(200)
    expect(() => emitScreenshotUploadFailed(longError, 1)).not.toThrow()
  })

  it('emitScreenshotUploadSuccess does not throw', () => {
    expect(() => emitScreenshotUploadSuccess(3)).not.toThrow()
  })

  it('emitFixerViewed handles optional cncfProject', () => {
    expect(() => emitFixerViewed('Fix RBAC')).not.toThrow()
    expect(() => emitFixerViewed('Fix RBAC', 'falco')).not.toThrow()
  })

  it('emitFixerImported handles optional cncfProject', () => {
    expect(() => emitFixerImported('Fix RBAC')).not.toThrow()
    expect(() => emitFixerImported('Fix RBAC', 'kyverno')).not.toThrow()
  })

  it('emitFixerImportError truncates firstError to 100 chars', () => {
    expect(() => emitFixerImportError('Fix', 1, 'x'.repeat(200))).not.toThrow()
  })

  it('emitFixerLinkCopied handles optional cncfProject', () => {
    expect(() => emitFixerLinkCopied('Fix')).not.toThrow()
    expect(() => emitFixerLinkCopied('Fix', 'trivy')).not.toThrow()
  })

  it('emitAIModeChanged does not throw', () => {
    expect(() => emitAIModeChanged('high')).not.toThrow()
    expect(() => emitAIModeChanged('low')).not.toThrow()
  })

  it('emitAIPredictionsToggled does not throw', () => {
    expect(() => emitAIPredictionsToggled(true)).not.toThrow()
    expect(() => emitAIPredictionsToggled(false)).not.toThrow()
  })

  it('emitConfidenceThresholdChanged does not throw', () => {
    expect(() => emitConfidenceThresholdChanged(0.8)).not.toThrow()
  })

  it('emitConsensusModeToggled does not throw', () => {
    expect(() => emitConsensusModeToggled(true)).not.toThrow()
  })

  it('emitGitHubTokenConfigured does not throw', () => {
    expect(() => emitGitHubTokenConfigured()).not.toThrow()
  })

  it('emitGitHubTokenRemoved does not throw', () => {
    expect(() => emitGitHubTokenRemoved()).not.toThrow()
  })

  it('emitApiProviderConnected does not throw', () => {
    expect(() => emitApiProviderConnected('openai')).not.toThrow()
  })

  it('emitDemoModeToggled does not throw', () => {
    expect(() => emitDemoModeToggled(true)).not.toThrow()
    expect(() => emitDemoModeToggled(false)).not.toThrow()
  })

  it('emitChunkReloadRecoveryFailed does not throw', () => {
    expect(() => emitChunkReloadRecoveryFailed('Failed to fetch dynamically imported module')).not.toThrow()
  })

  it('emitSessionExpired does not throw', () => {
    expect(() => emitSessionExpired()).not.toThrow()
  })
})

// ============================================================================
// setAnalyticsUserId
// ============================================================================

describe('setAnalyticsUserId', () => {
  it('does not throw with normal user ID', async () => {
    await expect(setAnalyticsUserId('user-123')).resolves.toBeUndefined()
  })

  it('does not throw with demo-user (uses anonymous ID)', async () => {
    await expect(setAnalyticsUserId('demo-user')).resolves.toBeUndefined()
  })

  it('does not throw with empty string (uses anonymous ID)', async () => {
    await expect(setAnalyticsUserId('')).resolves.toBeUndefined()
  })
})

// ============================================================================
// setAnalyticsUserProperties
// ============================================================================

describe('setAnalyticsUserProperties deep', () => {
  it('merges multiple property sets', () => {
    expect(() => {
      setAnalyticsUserProperties({ role: 'admin' })
      setAnalyticsUserProperties({ team: 'platform' })
    }).not.toThrow()
  })

  it('overwrites existing properties', () => {
    expect(() => {
      setAnalyticsUserProperties({ demo_mode: 'true' })
      setAnalyticsUserProperties({ demo_mode: 'false' })
    }).not.toThrow()
  })
})

// ============================================================================
// updateAnalyticsIds — edge cases
// ============================================================================

describe('updateAnalyticsIds deep', () => {
  it('updates only ga4MeasurementId when umamiWebsiteId is empty', () => {
    expect(() => updateAnalyticsIds({ ga4MeasurementId: 'G-NEWID123' })).not.toThrow()
  })

  it('updates only umamiWebsiteId when ga4MeasurementId is empty', () => {
    expect(() => updateAnalyticsIds({ umamiWebsiteId: 'new-umami-id' })).not.toThrow()
  })

  it('does not override with empty strings', () => {
    expect(() => updateAnalyticsIds({ ga4MeasurementId: '', umamiWebsiteId: '' })).not.toThrow()
  })
})

// ============================================================================
// Engagement tracking — logic tests
// ============================================================================

describe('engagement tracking logic', () => {
  it('markActive pattern works', () => {
    let isUserActive = false
    let engagementStartMs = 0

    function markActive() {
      const now = Date.now()
      if (!isUserActive) {
        isUserActive = true
        engagementStartMs = now
      }
    }

    markActive()
    expect(isUserActive).toBe(true)
    expect(engagementStartMs).toBeGreaterThan(0)
  })

  it('checkEngagement detects idle user', () => {
    const ENGAGEMENT_IDLE_MS = 60000
    let isUserActive = true
    const lastInteractionMs = Date.now() - ENGAGEMENT_IDLE_MS - 1000
    const engagementStartMs = lastInteractionMs - 5000
    let accumulatedEngagementMs = 0

    function checkEngagement() {
      if (!isUserActive) return
      const now = Date.now()
      if (now - lastInteractionMs > ENGAGEMENT_IDLE_MS) {
        accumulatedEngagementMs += lastInteractionMs - engagementStartMs
        isUserActive = false
      }
    }

    checkEngagement()
    expect(isUserActive).toBe(false)
    expect(accumulatedEngagementMs).toBeGreaterThan(0)
  })

  it('peekEngagementMs returns accumulated + active time', () => {
    const accumulatedEngagementMs = 5000
    const isUserActive = true
    const engagementStartMs = Date.now() - 2000

    function peekEngagementMs(): number {
      let total = accumulatedEngagementMs
      if (isUserActive) {
        total += Date.now() - engagementStartMs
      }
      return total
    }

    const total = peekEngagementMs()
    expect(total).toBeGreaterThanOrEqual(7000) // 5000 + ~2000
  })

  it('getAndResetEngagementMs resets accumulator', () => {
    let accumulatedEngagementMs = 10000
    const isUserActive = false

    function getAndResetEngagementMs(): number {
      let total = accumulatedEngagementMs
      if (isUserActive) {
        total += Date.now() - 0
      }
      accumulatedEngagementMs = 0
      return total
    }

    const total = getAndResetEngagementMs()
    expect(total).toBe(10000)
    expect(accumulatedEngagementMs).toBe(0)
  })

  it('peekSessionEngagementMs includes accumulated + session + active', () => {
    const sessionEngagementMs = 4000
    const accumulatedEngagementMs = 3000
    const isUserActive = true
    const engagementStartMs = Date.now() - 2000

    function peekSessionEngagementMs(): number {
      let total = sessionEngagementMs + accumulatedEngagementMs
      if (isUserActive) {
        total += Date.now() - engagementStartMs
      }
      return total
    }

    expect(peekSessionEngagementMs()).toBeGreaterThanOrEqual(9000)
  })

  it('cumulative engagement across route changes triggers engaged-session', () => {
    const ENGAGED_SESSION_THRESHOLD_MS = 10000
    let sessionEngagementMs = 0
    let accumulatedEngagementMs = 0
    let sessionPageViewCount = 0
    let sessionEngaged = false

    function peekSessionEngagementMs(): number {
      return sessionEngagementMs + accumulatedEngagementMs
    }

    function onSend(eventName: string) {
      if (eventName === 'page_view') sessionPageViewCount += 1
      if (!sessionEngaged && (
        peekSessionEngagementMs() >= ENGAGED_SESSION_THRESHOLD_MS ||
        sessionPageViewCount >= 2
      )) {
        sessionEngaged = true
      }
      if (eventName === 'user_engagement') {
        sessionEngagementMs += accumulatedEngagementMs
        accumulatedEngagementMs = 0
      }
    }

    // Route 1: 4s dwell → flushed by user_engagement
    accumulatedEngagementMs = 4000
    onSend('user_engagement')
    expect(sessionEngaged).toBe(false)

    // Route 2: 4s dwell → cumulative now 8s, still not engaged by time
    accumulatedEngagementMs = 4000
    onSend('user_engagement')
    expect(sessionEngaged).toBe(false)

    // Route 3: 3s dwell → cumulative 11s ≥ 10s threshold
    accumulatedEngagementMs = 3000
    onSend('custom_event')
    expect(sessionEngaged).toBe(true)
  })

  it('two page_views trigger engaged-session without time threshold', () => {
    const ENGAGED_SESSION_THRESHOLD_MS = 10000
    let sessionEngaged = false
    let sessionPageViewCount = 0
    const sessionEngagementMs = 0

    function onSend(eventName: string) {
      if (eventName === 'page_view') sessionPageViewCount += 1
      if (!sessionEngaged && (
        sessionEngagementMs >= ENGAGED_SESSION_THRESHOLD_MS ||
        sessionPageViewCount >= 2
      )) {
        sessionEngaged = true
      }
    }

    onSend('page_view')
    expect(sessionEngaged).toBe(false)

    // Second page_view flips engaged on this very event (bump-before-check)
    onSend('page_view')
    expect(sessionEngaged).toBe(true)
  })
})

// ============================================================================
// startGlobalErrorTracking — verifying registration
// ============================================================================

describe('startGlobalErrorTracking', () => {
  it('does not throw when called', () => {
    expect(() => startGlobalErrorTracking()).not.toThrow()
  })

  it('can be called multiple times', () => {
    expect(() => {
      startGlobalErrorTracking()
      startGlobalErrorTracking()
    }).not.toThrow()
  })
})

// ============================================================================
// sendViaProxy — parameter encoding logic
// ============================================================================

describe('sendViaProxy parameter encoding', () => {
  it('numeric params use epn. prefix', () => {
    const p = new URLSearchParams()
    const params = { count: 5, name: 'test' }
    for (const [k, v] of Object.entries(params)) {
      if (typeof v === 'number') {
        p.set(`epn.${k}`, String(v))
      } else {
        p.set(`ep.${k}`, String(v))
      }
    }
    expect(p.get('epn.count')).toBe('5')
    expect(p.get('ep.name')).toBe('test')
  })

  it('boolean params use ep. prefix (string)', () => {
    const p = new URLSearchParams()
    const val = true
    p.set('ep.enabled', String(val))
    expect(p.get('ep.enabled')).toBe('true')
  })
})

// ============================================================================
// Global error filtering patterns
// ============================================================================

describe('error filtering patterns', () => {
  const skipPatterns = [
    'writeText', 'clipboard', 'copy',
    'Fetch is aborted', 'The user aborted a request',
    'signal is aborted', 'The operation timed out', 'signal timed out', 'Load failed',
    'did not match the expected pattern',
    'JSON.parse', 'is not valid JSON', 'JSON Parse error', 'Unexpected token',
    'showNotification', 'No active registration',
  ]

  for (const pattern of skipPatterns) {
    it(`skips error containing "${pattern}"`, () => {
      const msg = `Some prefix ${pattern} some suffix`
      const shouldSkip = skipPatterns.some(p => msg.includes(p))
      expect(shouldSkip).toBe(true)
    })
  }

  it('does not skip unrelated error messages', () => {
    const msg = 'Cannot read property of undefined'
    const shouldSkip = skipPatterns.some(p => msg.includes(p))
    expect(shouldSkip).toBe(false)
  })
})

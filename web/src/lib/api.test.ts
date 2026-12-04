import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Use the real api module (opt out of the global setup.ts mock so
// checkBackendAvailability / ApiClient call global.fetch and can be
// verified by fetchMock assertions).
vi.unmock('./api')

import {
  api,
  checkBackendAvailability,
  checkOAuthConfigured,
  checkOAuthConfiguredWithRetry,
  isBackendUnavailable,
  UnauthenticatedError,
  UnauthorizedError,
  RateLimitError,
  BackendUnavailableError,
  resetApiClientStateForTests,
} from './api'
import {
  getStoredAuthToken,
} from './authToken'

// Mock dependencies
vi.mock('./authToken', () => ({
  getStoredAuthToken: vi.fn(),
  getStoredAuthTokenSync: vi.fn(),
  clearStoredAuthToken: vi.fn(),
}))

vi.mock('./analytics', () => ({
  emitSessionExpired: vi.fn(),
  emitHttpError: vi.fn(),
}))

vi.mock('./backendHealthEvents', () => ({
  reportBackendAvailable: vi.fn(),
  reportBackendUnavailable: vi.fn(),
  shouldMarkBackendUnavailable: vi.fn(() => true),
}))

vi.mock('./errors/handleError', () => ({
  reportAppError: vi.fn(),
}))

describe('api.ts - HTTP client layer', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = vi.fn()
    global.fetch = fetchMock
    vi.clearAllMocks()
    resetApiClientStateForTests()
    localStorage.clear()
    
    // Mock getStoredAuthToken to return a valid token by default
    vi.mocked(getStoredAuthToken).mockResolvedValue('test-token-123')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  describe('Error classes', () => {
    it('creates UnauthenticatedError with correct properties', () => {
      const error = new UnauthenticatedError()
      expect(error).toBeInstanceOf(Error)
      expect(error.name).toBe('UnauthenticatedError')
      expect(error.message).toBe('No authentication token available')
    })

    it('creates UnauthorizedError with correct properties', () => {
      const error = new UnauthorizedError()
      expect(error).toBeInstanceOf(Error)
      expect(error.name).toBe('UnauthorizedError')
      expect(error.message).toBe('Token is invalid or expired')
    })

    it('creates RateLimitError with retry-after seconds', () => {
      const error = new RateLimitError(60)
      expect(error).toBeInstanceOf(Error)
      expect(error.name).toBe('RateLimitError')
      expect(error.retryAfter).toBe(60)
      expect(error.message).toContain('60 seconds')
    })

    it('creates BackendUnavailableError with correct properties', () => {
      const error = new BackendUnavailableError()
      expect(error).toBeInstanceOf(Error)
      expect(error.message).toBe('Backend API is currently unavailable')
    })
  })

  describe('checkBackendAvailability', () => {
    it('returns true when /health responds with status < 500', async () => {
      fetchMock.mockResolvedValueOnce(new Response('{}', { status: 200 }))
      
      const result = await checkBackendAvailability()
      
      expect(result).toBe(true)
      expect(fetchMock).toHaveBeenCalledWith(
        '/health',
        expect.objectContaining({ method: 'GET' })
      )
    })

    it('returns false when /health responds with 5xx', async () => {
      fetchMock.mockResolvedValueOnce(new Response('', { status: 500 }))
      
      const result = await checkBackendAvailability()
      
      expect(result).toBe(false)
    })

    it('returns false when fetch throws network error', async () => {
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      
      const result = await checkBackendAvailability()
      
      expect(result).toBe(false)
    })

    it('caches result in localStorage on success', async () => {
      fetchMock.mockResolvedValueOnce(new Response('{}', { status: 200 }))
      
      await checkBackendAvailability()
      
      const cached = localStorage.getItem('kc-backend-status')
      expect(cached).toBeTruthy()
      const parsed = JSON.parse(cached!)
      expect(parsed.available).toBe(true)
      expect(parsed.timestamp).toBeGreaterThan(0)
    })

    it('does not cache false to localStorage (failure case)', async () => {
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      
      await checkBackendAvailability()
      
      const cached = localStorage.getItem('kc-backend-status')
      expect(cached).toBeNull()
    })

    it('deduplicates concurrent checks (only one fetch)', async () => {
      fetchMock.mockImplementation(() => 
        new Promise(resolve => setTimeout(() => resolve(new Response('{}', { status: 200 })), 100))
      )
      
      const [result1, result2, result3] = await Promise.all([
        checkBackendAvailability(),
        checkBackendAvailability(),
        checkBackendAvailability(),
      ])
      
      expect(result1).toBe(true)
      expect(result2).toBe(true)
      expect(result3).toBe(true)
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('bypasses cache when forceCheck=true', async () => {
      fetchMock.mockResolvedValue(new Response('{}', { status: 200 }))
      
      await checkBackendAvailability()
      expect(fetchMock).toHaveBeenCalledTimes(1)
      
      await checkBackendAvailability(true)
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
  })

  describe('checkOAuthConfigured', () => {
    it('returns backendUp=true and oauthConfigured=true when configured', async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ oauth_configured: true }), { status: 200 })
      )
      
      const result = await checkOAuthConfigured()
      
      expect(result).toEqual({ backendUp: true, oauthConfigured: true, inCluster: false })
    })

    it('returns backendUp=true and oauthConfigured=false when not configured', async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ oauth_configured: false }), { status: 200 })
      )
      
      const result = await checkOAuthConfigured()
      
      expect(result).toEqual({ backendUp: true, oauthConfigured: false, inCluster: false })
    })

    it('returns backendUp=false when /health returns non-200', async () => {
      fetchMock.mockResolvedValueOnce(new Response('', { status: 500 }))
      
      const result = await checkOAuthConfigured()
      
      expect(result).toEqual({ backendUp: false, oauthConfigured: false, inCluster: false })
    })

    it('returns backendUp=false on network error', async () => {
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      
      const result = await checkOAuthConfigured()
      
      expect(result).toEqual({ backendUp: false, oauthConfigured: false, inCluster: false })
    })

    it('handles empty response body gracefully', async () => {
      fetchMock.mockResolvedValueOnce(
        new Response('', { status: 200, headers: { 'content-length': '0' } })
      )
      
      const result = await checkOAuthConfigured()
      
      expect(result.backendUp).toBe(true)
    })
  })

  describe('checkOAuthConfiguredWithRetry', () => {
    it('returns immediately on first success', async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ oauth_configured: true }), { status: 200 })
      )
      
      const start = Date.now()
      const result = await checkOAuthConfiguredWithRetry()
      const elapsed = Date.now() - start
      
      expect(result).toEqual({ backendUp: true, oauthConfigured: true, inCluster: false })
      expect(elapsed).toBeLessThan(500) // Should not wait if first attempt succeeds
    })

    it('retries on failure and returns last result', async () => {
      fetchMock
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ oauth_configured: true }), { status: 200 })
        )
      
      const result = await checkOAuthConfiguredWithRetry()
      
      expect(result).toEqual({ backendUp: true, oauthConfigured: true, inCluster: false })
      expect(fetchMock).toHaveBeenCalledTimes(3)
    })
  })

  describe('isBackendUnavailable', () => {
    it('returns false when backend status is unknown', () => {
      expect(isBackendUnavailable()).toBe(false)
    })

    it('returns false when backend is available', async () => {
      fetchMock.mockResolvedValueOnce(new Response('{}', { status: 200 }))
      await checkBackendAvailability()
      
      expect(isBackendUnavailable()).toBe(false)
    })

    it('returns true immediately after backend failure', async () => {
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      await checkBackendAvailability()
      
      expect(isBackendUnavailable()).toBe(true)
    })
  })
})

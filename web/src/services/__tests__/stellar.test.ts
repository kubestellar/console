import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  stellarApi,
  getStellarState,
  getStellarNotifications,
  getStellarActions,
  getStellarMissions,
  getStellarTasks,
  approveStellarAction,
  rejectStellarAction,
  askStellar,
  markStellarNotificationRead,
  getStellarDigest,
} from '../stellar'
import type { StellarAction, StellarNotification, StellarOperationalState } from '../../types/stellar'
import type { AskResponse, UserProviderConfig } from '../stellar'

// Mock the API module with hoisted mock variables to resolve reference issues
const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  }
}))

vi.mock('../../lib/api', () => ({
  api: mockApi,
}))

// Helper to create auth errors
const makeAuthError = (msg: string) => {
  const err = new Error(msg)
  if (msg === 'UnauthenticatedError') {
    err.name = 'UnauthenticatedError'
  }
  return err
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe('stellarApi — isAuthError & getState error handling', () => {
  it('getState returns safe default when api.get rejects with "Unauthenticated" message', async () => {
    const authErr = makeAuthError('Unauthenticated access')
    mockApi.get.mockRejectedValueOnce(authErr)

    const result = await stellarApi.getState()
    expect(result.clustersWatching).toEqual([])
    expect(result.unreadAlerts).toBe(0)
  })

  it('getState returns safe default when api.get rejects with "No authentication token" message', async () => {
    const authErr = makeAuthError('No authentication token in request')
    mockApi.get.mockRejectedValueOnce(authErr)

    const result = await stellarApi.getState()
    expect(result.clustersWatching).toEqual([])
    expect(result.unreadAlerts).toBe(0)
  })

  it('getState returns safe default when api.get rejects with error name "UnauthenticatedError"', async () => {
    const authErr = makeAuthError('UnauthenticatedError')
    mockApi.get.mockRejectedValueOnce(authErr)

    const result = await stellarApi.getState()
    expect(result.clustersWatching).toEqual([])
    expect(result.unreadAlerts).toBe(0)
  })

  it('getState throws when api.get rejects with non-auth error and fallbackOnError=false', async () => {
    const dbErr = new Error('Database connection failed')
    mockApi.get.mockRejectedValueOnce(dbErr)

    await expect(stellarApi.getState({ fallbackOnError: false })).rejects.toThrow('Database connection failed')
  })

  it('getState returns safe default for non-auth error when fallbackOnError=true (default)', async () => {
    const dbErr = new Error('Database connection failed')
    mockApi.get.mockRejectedValueOnce(dbErr)

    const result = await stellarApi.getState()
    expect(result.clustersWatching).toEqual([])
    expect(result.unreadAlerts).toBe(0)
  })
})

describe('stellarApi.getState', () => {
  it('returns parsed data on success', async () => {
    const mockState: StellarOperationalState = {
      generatedAt: '2026-05-27T10:00:00Z',
      clustersWatching: ['cluster-1'],
      eventCounts: { critical: 2, warning: 1, info: 5 },
      recentEvents: [],
      unreadAlerts: 3,
      activeMissionIds: ['mission-1'],
      pendingActionIds: ['action-1'],
    }
    mockApi.get.mockResolvedValueOnce({ data: mockState })

    const result = await stellarApi.getState()
    expect(result).toEqual(mockState)
    // Non-brittle assertion: only assert the URL parameter (first arg of first call)
    expect(mockApi.get.mock.calls[0][0]).toBe('/api/stellar/state')
  })

  it('passes timeout and signal options to api.get', async () => {
    const controller = new AbortController()
    mockApi.get.mockResolvedValueOnce({ data: {} })

    await stellarApi.getState({ timeout: 5000, signal: controller.signal })
    expect(mockApi.get).toHaveBeenCalledWith('/api/stellar/state', { timeout: 5000, signal: controller.signal })
  })

  it('safe default contains required fields', async () => {
    mockApi.get.mockRejectedValueOnce(new Error('Some error'))

    const result = await stellarApi.getState()
    expect(result).toHaveProperty('generatedAt')
    expect(result.clustersWatching).toEqual([])
    expect(result.eventCounts).toEqual({ critical: 0, warning: 0, info: 0 })
    expect(result.recentEvents).toEqual([])
    expect(result.unreadAlerts).toBe(0)
    expect(result.activeMissionIds).toEqual([])
    expect(result.pendingActionIds).toEqual([])
  })
})

describe('stellarApi.getNotifications', () => {
  it('returns items array on success', async () => {
    const mockNotifications = [{ id: '1', title: 'Notification 1' }]
    mockApi.get.mockResolvedValueOnce({ data: { items: mockNotifications } })

    const result = await stellarApi.getNotifications()
    expect(result).toEqual(mockNotifications)
    expect(mockApi.get).toHaveBeenCalledWith('/api/stellar/notifications?limit=50')
  })

  it('returns empty array on auth error', async () => {
    mockApi.get.mockRejectedValueOnce(makeAuthError('Unauthenticated'))

    const result = await stellarApi.getNotifications()
    expect(result).toEqual([])
  })

  it('returns empty array on non-auth error', async () => {
    mockApi.get.mockRejectedValueOnce(new Error('Internal server error'))

    const result = await stellarApi.getNotifications()
    expect(result).toEqual([])
  })

  it('appends unread=true param when unreadOnly=true', async () => {
    mockApi.get.mockResolvedValueOnce({ data: { items: [] } })

    await stellarApi.getNotifications(10, true)
    expect(mockApi.get).toHaveBeenCalledWith('/api/stellar/notifications?limit=10&unread=true')
  })

  it('returns empty array (not null) when api response has no items field — array safety', async () => {
    mockApi.get.mockResolvedValueOnce({ data: {} })

    const result = await stellarApi.getNotifications()
    expect(result).toEqual([])
  })
})

// Helper to test typical read endpoints that return items or safe defaults on error (resolves Copilot review on duplication)
const testReadEndpoint = (
  name: string,
  callEndpoint: () => Promise<unknown[]>,
  mockItems: unknown[],
  expectedUrl: string
) => {
  describe(name, () => {
    it('returns items array on success', async () => {
      mockApi.get.mockResolvedValueOnce({ data: { items: mockItems } })
      expect(await callEndpoint()).toEqual(mockItems)
      expect(mockApi.get).toHaveBeenCalledWith(expectedUrl)
    })

    it('returns empty array on auth error', async () => {
      mockApi.get.mockRejectedValueOnce(makeAuthError('Unauthenticated'))
      expect(await callEndpoint()).toEqual([])
    })

    it('returns empty array on non-auth error', async () => {
      mockApi.get.mockRejectedValueOnce(new Error('Fatal'))
      expect(await callEndpoint()).toEqual([])
    })
  })
}

// Dynamically generate test blocks for all 4 duplicated entity endpoints
testReadEndpoint('stellarApi.getMissions', () => stellarApi.getMissions(), [{ id: 'mission-1' }], '/api/stellar/missions?limit=50')
testReadEndpoint('stellarApi.getTasks', () => stellarApi.getTasks(), [{ id: 'task-1' }], '/api/stellar/tasks')
testReadEndpoint('stellarApi.getActions', () => stellarApi.getActions('pending', 10), [{ id: 'action-1' }], '/api/stellar/actions?limit=10&status=pending')
testReadEndpoint('stellarApi.getWatches', () => stellarApi.getWatches(), [{ id: 'watch-1' }], '/api/stellar/watches')

// getAuditLog has separate test definition to allow testing default parameter configurations and non-brittle assertions
describe('stellarApi.getAuditLog', () => {
  it('returns items array on success', async () => {
    const mockItems = [{ id: 'audit-1' }]
    mockApi.get.mockResolvedValueOnce({ data: { items: mockItems } })
    expect(await stellarApi.getAuditLog(5)).toEqual(mockItems)
    // Non-brittle assertion: only assert the URL parameter (first arg of first call)
    expect(mockApi.get.mock.calls[0][0]).toBe('/api/stellar/audit?limit=5')
  })

  it('returns empty array on auth error', async () => {
    mockApi.get.mockRejectedValueOnce(makeAuthError('Unauthenticated'))
    expect(await stellarApi.getAuditLog()).toEqual([])
  })

  it('returns empty array on non-auth error', async () => {
    mockApi.get.mockRejectedValueOnce(new Error('Fatal'))
    expect(await stellarApi.getAuditLog()).toEqual([])
  })
})

describe('stellarApi — Digest & Providers fallback', () => {
  it('getDigest returns empty strings on auth error', async () => {
    mockApi.get.mockRejectedValueOnce(makeAuthError('Unauthenticated'))
    const result = await stellarApi.getDigest()
    expect(result).toEqual({ digest: '', model: '', provider: '' })
  })

  it('getProviders returns { global: [], user: [] } on auth error', async () => {
    mockApi.get.mockRejectedValueOnce(makeAuthError('Unauthenticated'))
    const result = await stellarApi.getProviders()
    expect(result).toEqual({ global: [], user: [] })
  })
})

describe('stellarApi.startSolve', () => {
  it('encodes validated UUID event IDs before posting solve requests', async () => {
    const eventID = '123e4567-e89b-12d3-a456-426614174000'
    const expected = { solveId: 'solve-1', status: 'running' }
    mockApi.post.mockResolvedValueOnce({ data: expected })

    await expect(stellarApi.startSolve(eventID)).resolves.toEqual(expected)
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/solve/123e4567-e89b-12d3-a456-426614174000')
  })

  it('rejects invalid UUID event IDs before making a request', async () => {
    await expect(stellarApi.startSolve('../api/settings')).rejects.toThrow('Invalid eventID')
    expect(mockApi.post).not.toHaveBeenCalled()
  })
})

describe('stellarApi — Write operations error propagation', () => {
  it('approveAction propagates error on api.post failure', async () => {
    const err = new Error('Action failed')
    mockApi.post.mockRejectedValueOnce(err)
    await expect(stellarApi.approveAction('id-1', 'token')).rejects.toThrow('Action failed')
  })

  it('rejectAction propagates error on api.post failure', async () => {
    const err = new Error('Reject failed')
    mockApi.post.mockRejectedValueOnce(err)
    await expect(stellarApi.rejectAction('id-1', 'reason')).rejects.toThrow('Reject failed')
  })

  it('ask propagates error on api.post failure', async () => {
    const err = new Error('AI failed')
    mockApi.post.mockRejectedValueOnce(err)
    await expect(stellarApi.ask({ prompt: 'test' })).rejects.toThrow('AI failed')
  })

  it('createTask propagates error on api.post failure', async () => {
    const err = new Error('Task creation failed')
    mockApi.post.mockRejectedValueOnce(err)
    await expect(stellarApi.createTask({ title: 'New Task' })).rejects.toThrow('Task creation failed')
  })

  it('executeAction propagates error on api.post failure', async () => {
    const err = new Error('Execution failed')
    mockApi.post.mockRejectedValueOnce(err)
    await expect(stellarApi.executeAction({ actionType: 'test', cluster: 'c1' })).rejects.toThrow('Execution failed')
  })
})

describe('Standalone wrapper functions', () => {
  it('getStellarState delegates to stellarApi.getState', async () => {
    const spy = vi.spyOn(stellarApi, 'getState').mockResolvedValueOnce({
      generatedAt: '123',
      clustersWatching: [],
      eventCounts: { critical: 0, warning: 0, info: 0 },
      recentEvents: [],
      unreadAlerts: 0,
      activeMissionIds: [],
      pendingActionIds: [],
    })

    const result = await getStellarState()
    expect(spy).toHaveBeenCalled()
    expect(result.generatedAt).toBe('123')
  })

  it('getStellarNotifications delegates to stellarApi.getNotifications', async () => {
    const spy = vi.spyOn(stellarApi, 'getNotifications').mockResolvedValueOnce([])

    await getStellarNotifications(10, true)
    expect(spy).toHaveBeenCalledWith(10, true)
  })

  it('getStellarActions delegates to stellarApi.getActions with status param', async () => {
    const spy = vi.spyOn(stellarApi, 'getActions').mockResolvedValueOnce([])

    await getStellarActions('pending', 20)
    expect(spy).toHaveBeenCalledWith('pending', 20)
  })

  it('getStellarMissions delegates to stellarApi.getMissions', async () => {
    const spy = vi.spyOn(stellarApi, 'getMissions').mockResolvedValueOnce([])
    await getStellarMissions(25)
    expect(spy).toHaveBeenCalledWith(25)
  })

  it('getStellarTasks delegates to stellarApi.getTasks', async () => {
    const spy = vi.spyOn(stellarApi, 'getTasks').mockResolvedValueOnce([])
    await getStellarTasks()
    expect(spy).toHaveBeenCalled()
  })

  it('approveStellarAction delegates to stellarApi.approveAction', async () => {
    const spy = vi.spyOn(stellarApi, 'approveAction').mockResolvedValueOnce({} as StellarAction)
    await approveStellarAction('action-1', 'token-1')
    expect(spy).toHaveBeenCalledWith('action-1', 'token-1')
  })

  it('rejectStellarAction delegates to stellarApi.rejectAction', async () => {
    const spy = vi.spyOn(stellarApi, 'rejectAction').mockResolvedValueOnce({} as StellarAction)
    await rejectStellarAction('action-1', 'not needed')
    expect(spy).toHaveBeenCalledWith('action-1', 'not needed')
  })

  it('askStellar delegates to stellarApi.ask with prompt and cluster', async () => {
    const spy = vi.spyOn(stellarApi, 'ask').mockResolvedValueOnce({} as AskResponse)
    await askStellar('summarize cluster', 'cluster-1')
    expect(spy).toHaveBeenCalledWith({ prompt: 'summarize cluster', cluster: 'cluster-1' })
  })

  it('markStellarNotificationRead delegates to stellarApi.acknowledgeNotification', async () => {
    const spy = vi.spyOn(stellarApi, 'acknowledgeNotification').mockResolvedValueOnce(undefined)
    await markStellarNotificationRead('notif-1')
    expect(spy).toHaveBeenCalledWith('notif-1')
  })

  it('getStellarDigest maps digest text onto overallHealth and stamps generatedAt/window', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-04T00:00:00Z'))
    try {
      const spy = vi.spyOn(stellarApi, 'getDigest').mockResolvedValueOnce({ digest: 'all clear', model: 'm1', provider: 'p1' })

      const result = await getStellarDigest()
      expect(spy).toHaveBeenCalled()
      expect(result.overallHealth).toBe('all clear')
      expect(result.generatedAt).toBe('2026-12-04T00:00:00.000Z')
      expect(result.windowHours).toBe(24)
      expect(result.incidents).toEqual([])
      expect(result.changes).toEqual([])
      expect(result.recommendedActions).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })
})

// Helper to test void write endpoints: posts/deletes to an exact URL and propagates errors.
// expectedBody defaults to the empty-object body the void POST endpoints send;
// pass null for api.delete calls, which take no body argument at all.
const testVoidWrite = (
  name: string,
  callEndpoint: () => Promise<void>,
  expectedUrl: string,
  mockFn: () => ReturnType<typeof vi.fn>,
  expectedBody: Record<string, unknown> | null = {}
) => {
  describe(name, () => {
    it('hits the exact endpoint on success', async () => {
      mockFn().mockResolvedValueOnce({ data: {} })
      await callEndpoint()
      if (expectedBody === null) {
        expect(mockFn()).toHaveBeenCalledWith(expectedUrl)
      } else {
        expect(mockFn()).toHaveBeenCalledWith(expectedUrl, expectedBody)
      }
    })

    it('propagates errors', async () => {
      mockFn().mockRejectedValueOnce(new Error('Write failed'))
      await expect(callEndpoint()).rejects.toThrow('Write failed')
    })
  })
}

describe('stellarApi — notification lifecycle writes', () => {
  testVoidWrite('acknowledgeNotification', () => stellarApi.acknowledgeNotification('notif-1'), '/api/stellar/notifications/notif-1/read', () => mockApi.post)

  it('investigateNotification posts the investigation summary', async () => {
    const expected = { id: 'notif-1' } as StellarNotification
    mockApi.post.mockResolvedValueOnce({ data: expected })
    await expect(stellarApi.investigateNotification('notif-1', 'checking kubelet')).resolves.toEqual(expected)
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/notifications/notif-1/investigate', { investigationSummary: 'checking kubelet' })
  })

  it('resolveNotification posts the resolution note', async () => {
    const expected = { id: 'notif-1' } as StellarNotification
    mockApi.post.mockResolvedValueOnce({ data: expected })
    await expect(stellarApi.resolveNotification('notif-1', 'restarted node')).resolves.toEqual(expected)
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/notifications/notif-1/resolve', { resolutionNote: 'restarted node' })
  })

  it('dismissNotification posts the dismissal reason', async () => {
    const expected = { id: 'notif-1' } as StellarNotification
    mockApi.post.mockResolvedValueOnce({ data: expected })
    await expect(stellarApi.dismissNotification('notif-1', 'stale')).resolves.toEqual(expected)
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/notifications/notif-1/dismiss', { dismissalReason: 'stale' })
  })
})

describe('stellarApi — task and action writes', () => {
  testVoidWrite('updateTaskStatus', () => stellarApi.updateTaskStatus('task-1', 'done'), '/api/stellar/tasks/task-1/status', () => mockApi.post, { status: 'done' })

  it('createAction posts the payload and returns the created action', async () => {
    const payload = { description: 'scale up', actionType: 'scale', parameters: { replicas: 3 }, cluster: 'cluster-1' }
    const expected = { id: 'action-9' } as StellarAction
    mockApi.post.mockResolvedValueOnce({ data: expected })
    await expect(stellarApi.createAction(payload)).resolves.toEqual(expected)
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/actions', payload)
  })
})

describe('stellarApi — provider management writes', () => {
  it('createProvider posts the payload and returns the config', async () => {
    const payload = { provider: 'openai', displayName: 'OpenAI', apiKey: 'sk-test', model: 'gpt-x', baseUrl: 'https://example.invalid' }
    const expected = { id: 'provider-1' } as UserProviderConfig
    mockApi.post.mockResolvedValueOnce({ data: expected })
    await expect(stellarApi.createProvider(payload)).resolves.toEqual(expected)
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/providers', payload)
  })

  it('testProvider posts to the test endpoint and returns the result', async () => {
    const expected = { available: true, latencyMs: 42 }
    mockApi.post.mockResolvedValueOnce({ data: expected })
    await expect(stellarApi.testProvider('provider-1')).resolves.toEqual(expected)
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/providers/provider-1/test', {})
  })

  testVoidWrite('deleteProvider', () => stellarApi.deleteProvider('provider-1'), '/api/stellar/providers/provider-1', () => mockApi.delete, null)

  testVoidWrite('setDefaultProvider', () => stellarApi.setDefaultProvider('provider-1'), '/api/stellar/providers/provider-1/default', () => mockApi.post)
})

describe('stellarApi — watch writes', () => {
  testVoidWrite('resolveWatch', () => stellarApi.resolveWatch('watch-1'), '/api/stellar/watches/watch-1/resolve', () => mockApi.post)

  testVoidWrite('dismissWatch', () => stellarApi.dismissWatch('watch-1'), '/api/stellar/watches/watch-1', () => mockApi.delete, null)

  it('snoozeWatch posts the snooze duration', async () => {
    mockApi.post.mockResolvedValueOnce({ data: {} })
    await stellarApi.snoozeWatch('watch-1', 30)
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/watches/watch-1/snooze', { minutes: 30 })
  })
})

describe('stellarApi — solves and activity reads', () => {
  it('listSolves returns items on success', async () => {
    const items = [{ id: 'solve-1' }]
    mockApi.get.mockResolvedValueOnce({ data: { items } })
    await expect(stellarApi.listSolves()).resolves.toEqual(items)
    expect(mockApi.get).toHaveBeenCalledWith('/api/stellar/solves?limit=100')
  })

  it('listSolves returns empty array on auth error', async () => {
    mockApi.get.mockRejectedValueOnce(makeAuthError('Unauthenticated'))
    await expect(stellarApi.listSolves()).resolves.toEqual([])
  })

  it('listActivity returns items on success', async () => {
    const items = [{ id: 'activity-1' }]
    mockApi.get.mockResolvedValueOnce({ data: { items } })
    await expect(stellarApi.listActivity(25)).resolves.toEqual(items)
    expect(mockApi.get).toHaveBeenCalledWith('/api/stellar/activity?limit=25')
  })

  it('listActivity returns empty array on non-auth error', async () => {
    mockApi.get.mockRejectedValueOnce(new Error('Fatal'))
    await expect(stellarApi.listActivity()).resolves.toEqual([])
  })
})

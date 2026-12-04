import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  stellarApi,
  getStellarState,
  getStellarNotifications,
  getStellarActions,
  markStellarNotificationRead,
  getStellarMissions,
  getStellarTasks,
  approveStellarAction,
  rejectStellarAction,
  askStellar,
  getStellarDigest,
} from '../stellar'
import type { StellarOperationalState } from '../../types/stellar'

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
})

describe('stellarApi — notification write operations', () => {
  it('acknowledgeNotification posts to the read endpoint with an empty body', async () => {
    mockApi.post.mockResolvedValueOnce({ data: {} })

    await stellarApi.acknowledgeNotification('notif-1')
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/notifications/notif-1/read', {})
  })

  it('investigateNotification posts the investigation summary', async () => {
    const expected = { id: 'notif-1', status: 'investigating' }
    mockApi.post.mockResolvedValueOnce({ data: expected })

    const result = await stellarApi.investigateNotification('notif-1', 'checked with owner')
    expect(result).toEqual(expected)
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/notifications/notif-1/investigate', { investigationSummary: 'checked with owner' })
  })

  it('resolveNotification posts the resolution note', async () => {
    const expected = { id: 'notif-1', status: 'resolved' }
    mockApi.post.mockResolvedValueOnce({ data: expected })

    const result = await stellarApi.resolveNotification('notif-1', 'restarted pod')
    expect(result).toEqual(expected)
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/notifications/notif-1/resolve', { resolutionNote: 'restarted pod' })
  })

  it('dismissNotification posts the dismissal reason', async () => {
    const expected = { id: 'notif-1', status: 'dismissed' }
    mockApi.post.mockResolvedValueOnce({ data: expected })

    const result = await stellarApi.dismissNotification('notif-1', 'duplicate')
    expect(result).toEqual(expected)
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/notifications/notif-1/dismiss', { dismissalReason: 'duplicate' })
  })
})

describe('stellarApi — task and action write operations', () => {
  it('updateTaskStatus posts the new status', async () => {
    mockApi.post.mockResolvedValueOnce({ data: {} })

    await stellarApi.updateTaskStatus('task-1', 'done')
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/tasks/task-1/status', { status: 'done' })
  })

  it('createAction posts the payload and returns the created action', async () => {
    const expected = { id: 'action-1', status: 'pending' }
    mockApi.post.mockResolvedValueOnce({ data: expected })

    const result = await stellarApi.createAction({
      description: 'restart deployment',
      actionType: 'restart',
      parameters: { name: 'api' },
      cluster: 'cluster-1',
    })
    expect(result).toEqual(expected)
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/actions', {
      description: 'restart deployment',
      actionType: 'restart',
      parameters: { name: 'api' },
      cluster: 'cluster-1',
    })
  })
})

describe('stellarApi — provider management', () => {
  it('createProvider posts the payload and returns the config', async () => {
    const expected = { provider: 'openai', displayName: 'OpenAI' }
    mockApi.post.mockResolvedValueOnce({ data: expected })

    const result = await stellarApi.createProvider({ provider: 'openai', displayName: 'OpenAI', apiKey: 'k', model: 'gpt' })
    expect(result).toEqual(expected)
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/providers', { provider: 'openai', displayName: 'OpenAI', apiKey: 'k', model: 'gpt' })
  })

  it('testProvider posts to the test endpoint with an empty body', async () => {
    const expected = { available: true, latencyMs: 42 }
    mockApi.post.mockResolvedValueOnce({ data: expected })

    const result = await stellarApi.testProvider('provider-1')
    expect(result).toEqual(expected)
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/providers/provider-1/test', {})
  })

  it('deleteProvider deletes the provider endpoint', async () => {
    mockApi.delete.mockResolvedValueOnce({ data: {} })

    await stellarApi.deleteProvider('provider-1')
    expect(mockApi.delete).toHaveBeenCalledWith('/api/stellar/providers/provider-1')
  })

  it('setDefaultProvider posts to the default endpoint with an empty body', async () => {
    mockApi.post.mockResolvedValueOnce({ data: {} })

    await stellarApi.setDefaultProvider('provider-1')
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/providers/provider-1/default', {})
  })
})

describe('stellarApi — watch operations', () => {
  it('resolveWatch posts to the resolve endpoint with an empty body', async () => {
    mockApi.post.mockResolvedValueOnce({ data: {} })

    await stellarApi.resolveWatch('watch-1')
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/watches/watch-1/resolve', {})
  })

  it('dismissWatch deletes the watch endpoint', async () => {
    mockApi.delete.mockResolvedValueOnce({ data: {} })

    await stellarApi.dismissWatch('watch-1')
    expect(mockApi.delete).toHaveBeenCalledWith('/api/stellar/watches/watch-1')
  })

  it('snoozeWatch posts the snooze duration', async () => {
    mockApi.post.mockResolvedValueOnce({ data: {} })

    await stellarApi.snoozeWatch('watch-1', 30)
    expect(mockApi.post).toHaveBeenCalledWith('/api/stellar/watches/watch-1/snooze', { minutes: 30 })
  })
})

describe('stellarApi.listSolves & listActivity', () => {
  it('listSolves returns items on success', async () => {
    const items = [{ id: 'solve-1' }]
    mockApi.get.mockResolvedValueOnce({ data: { items } })

    const result = await stellarApi.listSolves()
    expect(result).toEqual(items)
    expect(mockApi.get).toHaveBeenCalledWith('/api/stellar/solves?limit=100')
  })

  it('listSolves returns empty array on auth error', async () => {
    mockApi.get.mockRejectedValueOnce(makeAuthError('Unauthenticated'))

    expect(await stellarApi.listSolves()).toEqual([])
  })

  it('listActivity returns items on success', async () => {
    const items = [{ id: 'activity-1' }]
    mockApi.get.mockResolvedValueOnce({ data: { items } })

    const result = await stellarApi.listActivity()
    expect(result).toEqual(items)
    expect(mockApi.get).toHaveBeenCalledWith('/api/stellar/activity?limit=100')
  })

  it('listActivity returns empty array on non-auth error', async () => {
    mockApi.get.mockRejectedValueOnce(new Error('Server error'))

    expect(await stellarApi.listActivity()).toEqual([])
  })
})

describe('Remaining standalone wrapper functions', () => {
  it('markStellarNotificationRead delegates to stellarApi.acknowledgeNotification', async () => {
    const spy = vi.spyOn(stellarApi, 'acknowledgeNotification').mockResolvedValueOnce(undefined)

    await markStellarNotificationRead('notif-1')
    expect(spy).toHaveBeenCalledWith('notif-1')
  })

  it('getStellarMissions delegates to stellarApi.getMissions with limit', async () => {
    const spy = vi.spyOn(stellarApi, 'getMissions').mockResolvedValueOnce([])

    await getStellarMissions(15)
    expect(spy).toHaveBeenCalledWith(15)
  })

  it('getStellarTasks delegates to stellarApi.getTasks', async () => {
    const spy = vi.spyOn(stellarApi, 'getTasks').mockResolvedValueOnce([])

    await getStellarTasks()
    expect(spy).toHaveBeenCalledWith()
  })

  it('approveStellarAction delegates to stellarApi.approveAction', async () => {
    const spy = vi.spyOn(stellarApi, 'approveAction').mockResolvedValueOnce({ id: 'action-1' })

    await approveStellarAction('action-1', 'token')
    expect(spy).toHaveBeenCalledWith('action-1', 'token')
  })

  it('rejectStellarAction delegates to stellarApi.rejectAction', async () => {
    const spy = vi.spyOn(stellarApi, 'rejectAction').mockResolvedValueOnce({ id: 'action-1' })

    await rejectStellarAction('action-1', 'too risky')
    expect(spy).toHaveBeenCalledWith('action-1', 'too risky')
  })

  it('askStellar delegates to stellarApi.ask with prompt and cluster', async () => {
    const expected = { answer: 'ok', executionId: 'e1', model: 'm', provider: 'p', providerSource: 'auto', tokens: 1, durationMs: 1 }
    const spy = vi.spyOn(stellarApi, 'ask').mockResolvedValueOnce(expected)

    await askStellar('summarize', 'cluster-1')
    expect(spy).toHaveBeenCalledWith({ prompt: 'summarize', cluster: 'cluster-1' })
  })

  it('getStellarDigest maps the raw digest into a StellarDigest shape', async () => {
    const spy = vi.spyOn(stellarApi, 'getDigest').mockResolvedValueOnce({ digest: 'healthy', model: 'm', provider: 'p' })

    const result = await getStellarDigest()
    expect(spy).toHaveBeenCalled()
    expect(result.overallHealth).toBe('healthy')
    expect(result.windowHours).toBe(24)
    expect(result.incidents).toEqual([])
    expect(result.changes).toEqual([])
    expect(result.recommendedActions).toEqual([])
    expect(typeof result.generatedAt).toBe('string')
  })
})

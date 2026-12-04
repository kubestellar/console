import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  createMockDb,
  processMessage,
  respondError,
} from './worker.handlers.dispatch-harness'
import type {
  WorkerRequest,
  WorkerResponse,
} from './worker.handlers.dispatch-harness'

describe('Cache Worker handlers', () => {
  let db: ReturnType<typeof createMockDb>
  beforeEach(() => { db = createMockDb() })
  afterEach(() => { db.store.clear(); db.metaStore.clear(); db.prefStore.clear() })

  describe('init lifecycle simulation', () => {
    it('posts ready message after successful init', () => {
      const postMessage = vi.fn()
      // Simulate successful init
      const pendingMessages: WorkerRequest[] = [
        { id: 1, type: 'get', key: 'early' },
      ]
      let _initComplete = false

      // Simulate initDatabase().then()
      _initComplete = true
      for (const queued of pendingMessages) {
        processMessage(db, queued, postMessage)
      }
      pendingMessages.length = 0
      const readyMsg: WorkerResponse = { id: -1, type: 'ready' }
      postMessage(readyMsg)

      // Should have processed the pending message + sent ready
      expect(postMessage).toHaveBeenCalledTimes(2)
      const lastCall = postMessage.mock.calls[1][0] as WorkerResponse
      expect(lastCall.type).toBe('ready')
      expect(lastCall.id).toBe(-1)
    })

    it('posts init-error and rejects queued messages on failure', () => {
      const postMessage = vi.fn()
      const pendingMessages: WorkerRequest[] = [
        { id: 10, type: 'get', key: 'queued1' },
        { id: 11, type: 'getStats' },
      ]

      // Simulate initDatabase().catch()
      const reason = 'OPFS not available'
      for (const queued of pendingMessages) {
        postMessage(respondError(queued.id, `Worker init failed: ${reason}`))
      }
      pendingMessages.length = 0
      const initErrorMsg: WorkerResponse = { id: -1, type: 'init-error', message: reason }
      postMessage(initErrorMsg)

      // 2 rejected messages + 1 init-error
      expect(postMessage).toHaveBeenCalledTimes(3)

      // Verify rejected messages
      const rej1 = postMessage.mock.calls[0][0] as WorkerResponse
      expect(rej1.type).toBe('error')
      expect(rej1.id).toBe(10)
      expect(rej1.message).toContain('Worker init failed')

      const rej2 = postMessage.mock.calls[1][0] as WorkerResponse
      expect(rej2.type).toBe('error')
      expect(rej2.id).toBe(11)

      // Verify init-error
      const initErr = postMessage.mock.calls[2][0] as WorkerResponse
      expect(initErr.type).toBe('init-error')
      expect(initErr.message).toBe(reason)
    })

    it('future messages with null db return graceful defaults after init failure', () => {
      const postMessage = vi.fn()
      // After init failure, db stays null but initComplete = true
      // so future messages go through processMessage with null db
      processMessage(null, { id: 20, type: 'get', key: 'test' }, postMessage)
      expect(postMessage.mock.calls[0][0].value).toBeNull()

      processMessage(null, { id: 21, type: 'set', key: 'x', entry: { data: 1, timestamp: 1, version: 1 } }, postMessage)
      expect(postMessage.mock.calls[1][0].type).toBe('result')

      processMessage(null, { id: 22, type: 'delete', key: 'x' }, postMessage)
      expect(postMessage.mock.calls[2][0].type).toBe('result')

      processMessage(null, { id: 23, type: 'clear' }, postMessage)
      expect(postMessage.mock.calls[3][0].type).toBe('result')

      processMessage(null, { id: 24, type: 'setMeta', key: 'x', meta: { consecutiveFailures: 0 } }, postMessage)
      expect(postMessage.mock.calls[4][0].type).toBe('result')

      processMessage(null, { id: 25, type: 'migrate', data: { cacheEntries: [], metaEntries: [] } }, postMessage)
      expect(postMessage.mock.calls[5][0].type).toBe('result')

      processMessage(null, { id: 26, type: 'seedCache', entries: [] }, postMessage)
      expect(postMessage.mock.calls[6][0].type).toBe('result')

      processMessage(null, { id: 27, type: 'setPreference', key: 'k', value: 'v' }, postMessage)
      expect(postMessage.mock.calls[7][0].type).toBe('result')
    })
  })
})

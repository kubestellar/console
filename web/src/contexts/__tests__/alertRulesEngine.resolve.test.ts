import { describe, expect, it, vi } from 'vitest'
import type { Alert, AlertRule } from '../../types/alerts'
import { createAlertRulesEngine } from '../alertRulesEngine'

const ref = <T,>(current: T) => ({ current })

const podCrashRule: AlertRule = {
  id: 'rule', name: 'Pod crash', description: '', enabled: true, severity: 'warning', channels: [], aiDiagnose: false,
  condition: { type: 'pod_crash', threshold: 5 },
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
}

const firing = (id: string, fields: Partial<Alert>): Alert => ({
  id, ruleId: 'rule', ruleName: 'Pod crash', severity: 'warning', status: 'firing', message: '', details: {},
  cluster: 'c1', firedAt: '2026-01-01T00:00:00Z', ...fields,
})

/** Runs one evaluation and returns the status of each alert. */
function evaluate(rules: AlertRule[], alerts: Alert[], podIssues: unknown[] = [], clusters: unknown[] = [{ name: 'c1' }, { name: 'c2' }]) {
  let result = alerts
  const engine = createAlertRulesEngine({
    alertsRef: ref(alerts), gpuNodesRef: ref([]), podIssuesRef: ref(podIssues),
    clustersRef: ref(clusters), rulesRef: ref(rules), mutationAccRef: ref(null),
    cronJobResultsRef: ref({}), nightlyE2ERef: ref([]), nightlyAlertedRunsRef: ref(new Set<number>()), isEvaluatingRef: ref(false),
    isDemoMode: false, setIsEvaluating: vi.fn(), localSendNotifications: vi.fn(), queueBatchedNotifications: vi.fn(),
    dispatchBrowserNotification: vi.fn(), deleteNotifiedKey: vi.fn(), persistNotifiedAlertKeys: vi.fn(),
    setAlerts: (update: Alert[] | ((prev: Alert[]) => Alert[])) => { result = typeof update === 'function' ? update(result) : update },
  } as unknown as Parameters<typeof createAlertRulesEngine>[0])
  engine.evaluateConditions()
  return Object.fromEntries(result.map(alert => [alert.id, alert.status]))
}

describe('resolving alerts', () => {
  it('keeps the alert of a pod with the same name in another namespace', () => {
    const alerts = [firing('a', { resource: 'web-0', namespace: 'team-a' }), firing('b', { resource: 'web-0', namespace: 'team-b' })]
    const stillCrashing = [{ name: 'web-0', namespace: 'team-b', cluster: 'c1', restarts: 9, status: 'CrashLoopBackOff', issues: [] }]
    expect(evaluate([podCrashRule], alerts, stillCrashing)).toEqual({ a: 'resolved', b: 'firing' })
  })

  const gpuRule: AlertRule = { ...podCrashRule, condition: { type: 'gpu_usage', threshold: 90 } }

  it('resolves the alerts of a disabled rule', () => {
    expect(evaluate([{ ...gpuRule, enabled: false }], [firing('a', {})])).toEqual({ a: 'resolved' })
  })

  it('resolves the alerts of a deleted rule, also those without a cluster', () => {
    expect(evaluate([], [firing('a', {}), firing('b', { cluster: undefined })])).toEqual({ a: 'resolved', b: 'resolved' })
  })

  it('resolves alerts for a cluster that the rule no longer covers', () => {
    const rule = { ...gpuRule, condition: { ...gpuRule.condition, clusters: ['c2'] } }
    expect(evaluate([rule], [firing('a', {}), firing('b', { cluster: 'c2' })])).toEqual({ a: 'resolved', b: 'firing' })
  })

  it('keeps alerts of an enabled rule that covers the cluster', () => {
    expect(evaluate([gpuRule], [firing('a', {})])).toEqual({ a: 'firing' })
  })

  it.each([
    ['certificate', 'resolved'],
    ['timeout', 'firing'],
  ])('sets an unreachable alert whose cluster now has a %s error to %s', (errorType, status) => {
    const rule: AlertRule = { ...podCrashRule, condition: { type: 'cluster_unreachable' } }
    expect(evaluate([rule], [firing('a', {})], [], [{ name: 'c1', reachable: false, errorType }])).toEqual({ a: status })
  })
})

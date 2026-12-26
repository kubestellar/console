import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClusterEvent, Deployment, PodIssue } from '../../hooks/mcp/types'
import {
  detectCascadeImpact,
  detectConfigDrift,
  detectEventCorrelations,
  detectRestartCorrelation,
  trackRolloutProgress,
} from './analysis'
import { MAX_INSIGHTS_PER_CATEGORY } from './constants'

const FIXED_NOW = new Date('2025-01-01T00:00:00.000Z')

function makeDeployment(overrides: Partial<Deployment> = {}): Deployment {
  return {
    name: 'api',
    namespace: 'default',
    cluster: 'cluster-a',
    status: 'running',
    replicas: 3,
    readyReplicas: 3,
    updatedReplicas: 3,
    availableReplicas: 3,
    progress: 100,
    image: 'ghcr.io/example/api:v1.0.0',
    ...overrides,
  }
}

function makeEvent(overrides: Partial<ClusterEvent> = {}): ClusterEvent {
  return {
    type: 'Warning',
    reason: 'BackOff',
    message: 'container failed',
    object: 'pod/api-7b9c8d4f5f-abc12',
    namespace: 'default',
    cluster: 'cluster-a',
    count: 1,
    firstSeen: '2025-01-01T00:00:00.000Z',
    lastSeen: '2025-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function makePodIssue(overrides: Partial<PodIssue> = {}): PodIssue {
  return {
    name: 'api-7b9c8d4f5f-abc12',
    namespace: 'default',
    cluster: 'cluster-a',
    status: 'CrashLoopBackOff',
    issues: ['CrashLoopBackOff'],
    restarts: 4,
    ...overrides,
  }
}

describe('insights with more results than the limit per category', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(FIXED_NOW)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const indexes = Array.from({ length: MAX_INSIGHTS_PER_CATEGORY }, (_, index) => index)
  const HOUR_MS = 60 * 60 * 1000
  const hoursAgo = (hours: number) => new Date(FIXED_NOW.getTime() - hours * HOUR_MS).toISOString()

  it('keeps a failed rollout that comes last', () => {
    const deployments = [...indexes.map(index => `healthy-${index}`), 'broken'].flatMap(name => [
      makeDeployment({ name, cluster: 'cluster-a', image: 'api:v1.0.0', status: name === 'broken' ? 'failed' : 'running' }),
      makeDeployment({ name, cluster: 'cluster-b', image: 'api:v2.0.0' }),
    ])

    const insights = trackRolloutProgress(deployments)
    expect(insights).toHaveLength(MAX_INSIGHTS_PER_CATEGORY)
    expect(insights[0].id).toBe('rollout-tracker:default/broken')
  })

  it('keeps image drift ahead of replica drift', () => {
    const deployments = [
      ...indexes.flatMap(index => [
        makeDeployment({ name: `replicas-${index}`, cluster: 'cluster-a', replicas: 1 }),
        makeDeployment({ name: `replicas-${index}`, cluster: 'cluster-b', replicas: 2 }),
      ]),
      makeDeployment({ name: 'image', cluster: 'cluster-a', image: 'api:v1.0.0' }),
      makeDeployment({ name: 'image', cluster: 'cluster-b', image: 'api:v2.0.0' }),
    ]

    expect(detectConfigDrift(deployments)[0].id).toBe('config-drift:default/image')
  })

  it('keeps a critical infrastructure issue behind many app bugs', () => {
    const podIssues = indexes.flatMap(index => ['cluster-a', 'cluster-b'].map(cluster =>
      makePodIssue({ name: `app${index}-7b9c8d4f5f-abc12`, cluster, restarts: 3 })))

    const insights = detectRestartCorrelation(podIssues)
    expect(insights).toHaveLength(MAX_INSIGHTS_PER_CATEGORY)
    expect(insights.filter(insight => insight.severity === 'critical').map(insight => insight.affectedClusters))
      .toEqual([['cluster-a'], ['cluster-b']])
  })

  it.each([
    { name: 'event correlations', detect: detectEventCorrelations },
    { name: 'cascades', detect: detectCascadeImpact },
  ])('keeps the most recent $name', ({ detect }) => {
    const events = [...indexes, MAX_INSIGHTS_PER_CATEGORY].reverse().flatMap(hours => ['cluster-a', 'cluster-b'].map(cluster =>
      makeEvent({ cluster, lastSeen: hoursAgo(hours) })))

    const insights = detect(events)
    expect(insights).toHaveLength(MAX_INSIGHTS_PER_CATEGORY)
    expect(insights[0].detectedAt).toBe(hoursAgo(0))
  })
})

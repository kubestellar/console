import { describe, it, expect } from 'vitest'
import {
  controllerHealthPrompt,
  blockedReconciliationPrompt,
  dependencyFailurePrompt,
  GITOPS_MISSION_TITLES,
} from '../missionPrompts'

const baseCtx = {
  kind: 'Kustomization',
  name: 'apps',
  namespace: 'flux-system',
  cluster: 'dev',
}

describe('gitops mission prompt builders (issue #25987)', () => {
  it('controllerHealthPrompt names the kind and the read-only contract', () => {
    const prompt = controllerHealthPrompt(baseCtx)
    expect(prompt).toContain('Kustomization')
    expect(prompt).toContain('apps')
    expect(prompt).toContain('flux-system')
    expect(prompt).toContain('dev')
    expect(prompt).toContain('Do not change any cluster state')
    expect(prompt).not.toContain('upstream source')
  })

  it('controllerHealthPrompt carries the controller-reported status when given', () => {
    // The Argo CD launcher passes the app's health/sync status as
    // statusDetail; the mission must state what the controller itself
    // reported, not just that it is degraded.
    const prompt = controllerHealthPrompt({ ...baseCtx, statusDetail: 'health Degraded' })
    expect(prompt).toContain('health Degraded')
    expect(prompt).toContain('Do not change any cluster state')
  })

  it('blockedReconciliationPrompt names the upstream source when given', () => {
    // A healthy-but-OutOfSync Argo CD Application is blocked on its repo;
    // the prompt must carry the repoURL the launcher passes as sourceRef.
    const prompt = blockedReconciliationPrompt({
      ...baseCtx,
      statusDetail: 'sync OutOfSync',
      sourceRef: 'https://github.com/example-org/my-app',
    })
    expect(prompt).toContain('https://github.com/example-org/my-app')
    expect(prompt).toContain('sync OutOfSync')
  })

  it('blockedReconciliationPrompt carries the reported status and revision', () => {
    const prompt = blockedReconciliationPrompt({
      ...baseCtx,
      statusDetail: 'HealthCheck failed',
      revision: 'main@sha1:abc',
    })
    expect(prompt).toContain('HealthCheck failed')
    expect(prompt).toContain('main@sha1:abc')
    expect(prompt).toContain('blocked reconciliation')
    expect(prompt).toContain('Do not change any cluster state')
  })

  it('blockedReconciliationPrompt states the no-signal case without a statusDetail', () => {
    const prompt = blockedReconciliationPrompt(baseCtx)
    expect(prompt).toContain('has not reported a success condition')
  })

  it('dependencyFailurePrompt names the upstream source', () => {
    const prompt = dependencyFailurePrompt({
      ...baseCtx,
      kind: 'GitRepository',
      name: 'flux-system',
      sourceRef: 'flux-system GitRepository',
      statusDetail: 'artifact fetch failed',
    })
    expect(prompt).toContain('flux-system GitRepository')
    expect(prompt).toContain('artifact fetch failed')
    expect(prompt).toContain('upstream dependency')
    expect(prompt).toContain('Do not change any cluster state')
  })

  it('dependencyFailurePrompt states the unknown-source case', () => {
    const prompt = dependencyFailurePrompt({ ...baseCtx, kind: 'HelmRepository' })
    expect(prompt).toContain('upstream source is not reported')
  })

  it('sanitizes angle brackets from cluster-supplied fields', () => {
    const prompt = controllerHealthPrompt({
      ...baseCtx,
      name: 'apps<script>alert(1)</script>',
    })
    expect(prompt).not.toContain('<script>')
    expect(prompt).not.toContain('</script>')
  })

  it('caps overlong cluster-supplied fields', () => {
    const long = 'x'.repeat(1000)
    const prompt = controllerHealthPrompt({ ...baseCtx, name: long })
    expect(prompt).not.toContain('x'.repeat(400))
  })

  it('exposes the three family titles', () => {
    expect(GITOPS_MISSION_TITLES.controllerHealth).toBe('GitOps controller health')
    expect(GITOPS_MISSION_TITLES.blockedReconciliation).toBe('GitOps blocked reconciliation')
    expect(GITOPS_MISSION_TITLES.dependencyFailure).toBe('GitOps dependency failure')
  })
})

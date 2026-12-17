/**
 * Coverage for emitGitOpsMissionLaunched (GitOps RFC Track 3, issue
 * #25987): verifies the event name and payload shape fired when an
 * operator launches a GitOps guided mission from a degraded
 * controller row.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../analytics-core', () => ({
  send: vi.fn(),
}))

import { send } from '../analytics-core'
import { emitGitOpsMissionLaunched } from '../analytics-events/missions'

const mockSend = vi.mocked(send)

beforeEach(() => {
  mockSend.mockClear()
})

describe('emitGitOpsMissionLaunched', () => {
  it('sends ksc_gitops_mission_launched with controller kind and failure family', () => {
    emitGitOpsMissionLaunched('Kustomization', 'blocked-reconciliation')
    expect(mockSend).toHaveBeenCalledWith('ksc_gitops_mission_launched', {
      controller_kind: 'Kustomization',
      failure_family: 'blocked-reconciliation',
    })
  })

  it('carries the dependency-failure family for degraded Sources', () => {
    emitGitOpsMissionLaunched('GitRepository', 'dependency-failure')
    expect(mockSend).toHaveBeenCalledWith('ksc_gitops_mission_launched', {
      controller_kind: 'GitRepository',
      failure_family: 'dependency-failure',
    })
  })

  it('carries the controller-health family for degraded Argo CD Applications', () => {
    emitGitOpsMissionLaunched('Application', 'controller-health')
    expect(mockSend).toHaveBeenCalledWith('ksc_gitops_mission_launched', {
      controller_kind: 'Application',
      failure_family: 'controller-health',
    })
  })
})

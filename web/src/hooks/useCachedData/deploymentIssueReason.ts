import type { Deployment } from '../useMCP'

/**
 * Reason shown for a deployment that has fewer ready replicas than desired.
 *
 * The `/deployments` response has no condition reason, so derive it from the
 * status. A rollout that is still under way is reported as `Progressing`:
 * `ReplicaFailure` is the Kubernetes condition for pods that cannot be created.
 */
export function getDeploymentIssueReason(status: Deployment['status'] | undefined): string {
  if (status === 'failed') return 'DeploymentFailed'
  if (status === 'deploying') return 'Progressing'
  return 'ReplicaFailure'
}

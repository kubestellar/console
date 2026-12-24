import { useCallback } from 'react'
import { useMissions } from '../../hooks/useMissions'
import type { ArgoApplication } from '../../hooks/useArgoCD'
import {
  controllerHealthPrompt,
  blockedReconciliationPrompt,
  GITOPS_MISSION_TITLES,
} from '../../lib/gitops/missionPrompts'
import { emitGitOpsMissionLaunched } from '../../lib/analytics'

/** Launch the guided mission matching the Application's failure family
 *  (GitOps RFC Track 3, issue #25987): a Degraded/Missing app is a
 *  controller-health mission on the app's own state; an OutOfSync app
 *  that is otherwise healthy is a blocked-reconciliation mission on
 *  its sync loop. Read-only diagnosis either way.
 *
 *  Extracted from ArgoCDApplications.tsx so the launcher is reusable and
 *  testable in isolation, the same seam the sibling card's
 *  useAppSetGroupMission hook established (#26439). */
export function useArgoAppGuidedMission() {
  const { startMission } = useMissions()

  return useCallback((app: ArgoApplication) => {
    const isHealthFailure = app.healthStatus !== 'Healthy' && app.healthStatus !== 'Progressing'
    const isSyncBlocked = app.syncStatus === 'OutOfSync' || app.syncStatus === 'Unknown'
    const ctx = {
      kind: 'Application',
      name: app.name,
      namespace: app.namespace,
      cluster: app.cluster,
      statusDetail: isHealthFailure
        ? `health ${app.healthStatus}`
        : `sync ${app.syncStatus}`,
      sourceRef: app.source.repoURL,
    }
    if (isHealthFailure) {
      emitGitOpsMissionLaunched('Application', 'controller-health')
      startMission({
        title: GITOPS_MISSION_TITLES.controllerHealth,
        description: `Diagnose the degraded Argo CD Application ${app.name} in ${app.namespace}`,
        type: 'troubleshoot',
        cluster: app.cluster,
        initialPrompt: controllerHealthPrompt(ctx),
        context: { gitopsFamily: 'controller-health', ...ctx },
      })
    } else if (isSyncBlocked) {
      emitGitOpsMissionLaunched('Application', 'blocked-reconciliation')
      startMission({
        title: GITOPS_MISSION_TITLES.blockedReconciliation,
        description: `Diagnose the blocked sync of the Argo CD Application ${app.name} in ${app.namespace}`,
        type: 'troubleshoot',
        cluster: app.cluster,
        initialPrompt: blockedReconciliationPrompt({ ...ctx, revision: app.source.targetRevision }),
        context: { gitopsFamily: 'blocked-reconciliation', ...ctx },
      })
    }
  }, [startMission])
}

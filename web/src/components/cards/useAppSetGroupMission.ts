import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useMissions } from '../../hooks/useMissions'
import { sanitizeForPrompt } from '../../lib/sanitizeForPrompt'
import type { AppSetRolloutGroup } from './ArgoCDApplicationSets.GroupsPanel.helpers'

/** Launch a read-only diagnosis mission for a degraded rollout group
 *  (#25986): the mission prompt names the set, its member count, and the
 *  degraded members' statuses, so the agent starts from the grouped-rollout
 *  view the operator was looking at. Every cluster-supplied field is routed
 *  through sanitizeForPrompt before interpolation (issue #26008): an
 *  ApplicationSet name, namespace, or health status is whatever the cluster
 *  reports, including hostile strings, and the same defense the GitOps
 *  missionPrompts builders apply (contextLine) covers this launcher. */
export function useAppSetGroupMission() {
  const { t } = useTranslation('cards')
  const { startMission } = useMissions()

  return useCallback((group: AppSetRolloutGroup) => {
    // Prompt-injection bounds the missionPrompts.ts builders use for the
    // same fields (names/namespaces/clusters/statuses).
    const NAME_BOUND = 200
    const groupName = sanitizeForPrompt(group.name, NAME_BOUND)
    const setNamespace = sanitizeForPrompt(group.sets[0]?.namespace ?? 'argocd', NAME_BOUND)
    const degradedMembers = group.apps
      .filter(a => a.healthStatus !== 'Healthy' && a.healthStatus !== 'Progressing')
      .map(a => `${sanitizeForPrompt(a.name, NAME_BOUND)} (${sanitizeForPrompt(a.namespace, NAME_BOUND)}/${sanitizeForPrompt(a.cluster, NAME_BOUND)}, health ${sanitizeForPrompt(a.healthStatus, 40)})`)
    const cluster = group.apps[0]?.cluster ?? group.sets[0]?.cluster
    startMission({
      title: t('argoCDApplicationSets.groupMissionLauncherTitle', { name: group.name }),
      description: t('argoCDApplicationSets.groupMissionLauncherDescription', {
        name: group.name, count: group.degraded }),
      type: 'troubleshoot',
      cluster,
      initialPrompt: `Diagnose the degraded Argo CD ApplicationSet rollout "${groupName}".

The rollout group has ${group.apps.length} generated Application(s); ${group.degraded} are degraded and ${group.outOfSync} are out of sync.
Degraded members:
${degradedMembers.length > 0 ? degradedMembers.join('\n') : '(the set itself reports an Error condition)'}

Please:
1. Read the ApplicationSet object and its events to find the set-level failure reason (kubectl get/describe applicationset.argoproj.io ${groupName} -n ${setNamespace}).
2. For each degraded member Application, read its status and events to find whether the failure is the controller, the generated Application, or an upstream source.
3. Explain the rollout's failure in operator language: what the set generates, what broke, and which members are affected.
4. Recommend the smallest read-only next step for each failure family. Do not mutate cluster state.`,
      context: {
        kind: 'ApplicationSet',
        name: group.name,
        namespace: group.sets[0]?.namespace,
        cluster,
        gitopsFamily: 'controller-health',
        degradedCount: group.degraded,
        outOfSyncCount: group.outOfSync } })
  }, [t, startMission])
}

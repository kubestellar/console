/**
 * Argo Rollouts Status Card Configuration
 *
 * Argo Rollouts is a CNCF graduated progressive delivery controller. This
 * card surfaces rollout phases with strategy and step progress, analysis
 * run verdicts, and experiment counts so operators can spot halted or
 * failed rollouts.
 */

import type { UnifiedCardConfig } from '../../lib/unified/types'

export const argoRolloutsStatusConfig: UnifiedCardConfig = {
  type: 'argo_rollouts_status',
  title: 'Argo Rollouts',
  category: 'gitops',
  description: 'Argo Rollouts canary and blue-green rollout phases, analysis run verdicts, and revision history.',
  icon: 'Rocket',
  iconColor: 'text-purple-400',
  defaultWidth: 6,
  defaultHeight: 4,
  dataSource: { type: 'hook', hook: 'useCachedArgoRolloutsStatus' },
  isDemoData: false,
  isLive: true,
  content: {
    type: 'custom',
    componentName: 'ArgoRolloutsStatus',
  },
  emptyState: {
    icon: 'Rocket',
    title: 'Argo Rollouts not detected',
    message: 'No Argo Rollouts Rollout or AnalysisRun CRDs found on connected clusters. Install Argo Rollouts to monitor progressive delivery.',
    variant: 'info',
  },
  loadingState: {
    type: 'custom',
  },
}

export default argoRolloutsStatusConfig

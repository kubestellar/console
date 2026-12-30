/**
 * Karpenter Status Card Configuration
 *
 * Karpenter is a CNCF incubating node autoscaler. This card surfaces
 * NodePool readiness with disruption budgets and NodeClaim lifecycle
 * phases so operators can see node provisioning health at a glance.
 */

import type { UnifiedCardConfig } from '../../lib/unified/types'

export const karpenterStatusConfig: UnifiedCardConfig = {
  type: 'karpenter_status',
  title: 'Karpenter',
  category: 'compute',
  description: 'Karpenter NodePool readiness, disruption budgets, and NodeClaim lifecycle phases.',
  icon: 'Server',
  iconColor: 'text-blue-400',
  defaultWidth: 6,
  defaultHeight: 4,
  dataSource: { type: 'hook', hook: 'useCachedKarpenterStatus' },
  isDemoData: false,
  isLive: true,
  content: {
    type: 'custom',
    componentName: 'KarpenterStatus',
  },
  emptyState: {
    icon: 'Server',
    title: 'Karpenter not detected',
    message: 'No Karpenter NodePool or NodeClaim CRDs found on connected clusters. Install Karpenter to monitor node autoscaling.',
    variant: 'info',
  },
  loadingState: {
    type: 'custom',
  },
}

export default karpenterStatusConfig

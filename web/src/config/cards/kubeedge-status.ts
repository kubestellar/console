/**
 * KubeEdge Status Card Configuration
 *
 * KubeEdge is a CNCF incubating edge computing platform. This card
 * surfaces cloudcore health, cloud/edge node status, and device twin
 * state so operators can spot not-ready edge nodes and offline devices.
 */

import type { UnifiedCardConfig } from '../../lib/unified/types'

export const kubeEdgeStatusConfig: UnifiedCardConfig = {
  type: 'kubeedge_status',
  title: 'KubeEdge',
  // 'cluster-admin' is a dashboard route name, not a CardCategory; the
  // catalog already groups KubeEdge under "Runtime" (edge computing).
  category: 'runtime',
  description: 'KubeEdge cloudcore/edgecore node status, device twins, and edge workload health.',
  icon: 'Cloud',
  iconColor: 'text-cyan-400',
  defaultWidth: 6,
  defaultHeight: 4,
  dataSource: { type: 'hook', hook: 'useCachedKubeEdgeStatus' },
  isDemoData: false,
  isLive: true,
  content: {
    type: 'custom',
    componentName: 'KubeEdgeStatus',
  },
  emptyState: {
    icon: 'Cloud',
    title: 'KubeEdge not detected',
    message: 'No KubeEdge cloudcore pods found on connected clusters. Install KubeEdge to extend Kubernetes to edge devices.',
    variant: 'info',
  },
  loadingState: {
    type: 'custom',
  },
}

export default kubeEdgeStatusConfig

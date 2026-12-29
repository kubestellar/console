/**
 * Argo Events Status Card Configuration
 *
 * Argo Events is a CNCF graduated eventing framework. This card surfaces
 * event sources, sensors with trigger counts, and EventBus backbones so
 * operators can spot failed sources and unhealthy backbones.
 */

import type { UnifiedCardConfig } from '../../lib/unified/types'

export const argoEventsStatusConfig: UnifiedCardConfig = {
  type: 'argo_events_status',
  title: 'Argo Events',
  category: 'gitops',
  description: 'Argo Events event sources, sensors, triggers, and EventBus topology.',
  icon: 'Zap',
  iconColor: 'text-blue-400',
  defaultWidth: 6,
  defaultHeight: 4,
  dataSource: { type: 'hook', hook: 'useCachedArgoEventsStatus' },
  isDemoData: false,
  isLive: true,
  content: {
    type: 'custom',
    componentName: 'ArgoEventsStatus',
  },
  emptyState: {
    icon: 'Zap',
    title: 'Argo Events not detected',
    message: 'No Argo Events event sources, sensors, or EventBus CRDs found on connected clusters. Install Argo Events to monitor event-driven automation.',
    variant: 'info',
  },
  loadingState: {
    type: 'custom',
  },
}

export default argoEventsStatusConfig

/**
 * VictoriaMetrics Status Card Configuration
 *
 * VictoriaMetrics is a CNCF incubating time-series database. This card
 * surfaces VMSingle, VMCluster (select/storage/insert replica counts),
 * and VMAlert CR status so operators can see metrics-pipeline health.
 */

import type { UnifiedCardConfig } from '../../lib/unified/types'

export const victoriaMetricsStatusConfig: UnifiedCardConfig = {
  type: 'victoriametrics_status',
  title: 'VictoriaMetrics',
  category: 'observability',
  description: 'VictoriaMetrics VMSingle, VMCluster replica topology, and VMAlert component health.',
  icon: 'Database',
  iconColor: 'text-purple-400',
  defaultWidth: 6,
  defaultHeight: 4,
  dataSource: { type: 'hook', hook: 'useCachedVictoriaMetricsStatus' },
  isDemoData: false,
  isLive: true,
  content: {
    type: 'custom',
    componentName: 'VictoriaMetricsStatus',
  },
  emptyState: {
    icon: 'Database',
    title: 'VictoriaMetrics not detected',
    message: 'No VictoriaMetrics operator CRDs (VMSingle, VMCluster, VMAlert) found on connected clusters. Install the VictoriaMetrics operator to monitor it.',
    variant: 'info',
  },
  loadingState: {
    type: 'custom',
  },
}

export default victoriaMetricsStatusConfig

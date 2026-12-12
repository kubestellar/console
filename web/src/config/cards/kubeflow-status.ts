/**
 * Kubeflow Status Card Configuration
 *
 * Kubeflow is a CNCF incubating ML platform. This card surfaces pipeline
 * runs, notebook servers, and experiment counts across clusters so
 * operators can spot failed runs and not-ready notebooks.
 */

import type { UnifiedCardConfig } from '../../lib/unified/types'

export const kubeflowStatusConfig: UnifiedCardConfig = {
  type: 'kubeflow_status',
  title: 'Kubeflow',
  category: 'ai-ml',
  description: 'Kubeflow ML pipeline runs, notebook servers, and experiments.',
  icon: 'FlaskConical',
  iconColor: 'text-purple-400',
  defaultWidth: 6,
  defaultHeight: 4,
  dataSource: { type: 'hook', hook: 'useCachedKubeflowStatus' },
  isDemoData: false,
  isLive: true,
  content: {
    type: 'custom',
    componentName: 'KubeflowStatus',
  },
  emptyState: {
    icon: 'FlaskConical',
    title: 'Kubeflow not detected',
    message: 'No Kubeflow pipelines or notebooks CRDs found on connected clusters. Install Kubeflow to monitor ML workflows.',
    variant: 'info',
  },
  loadingState: {
    type: 'custom',
  },
}

export default kubeflowStatusConfig

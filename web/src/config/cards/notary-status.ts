/**
 * Notary Status Card Configuration
 *
 * Notary (Notary Project) is a CNCF incubating container image signing
 * project. This card surfaces the signing and trust components backing
 * image signing on the connected clusters.
 */

import type { UnifiedCardConfig } from '../../lib/unified/types'

export const notaryStatusConfig: UnifiedCardConfig = {
  type: 'notary_status',
  title: 'Notary',
  category: 'security',
  description: 'Notary container image signing components and trust policy health.',
  icon: 'ShieldCheck',
  iconColor: 'text-cyan-400',
  defaultWidth: 6,
  defaultHeight: 4,
  dataSource: { type: 'hook', hook: 'useCachedNotaryStatus' },
  isDemoData: false,
  isLive: true,
  content: {
    type: 'custom',
    componentName: 'NotaryStatus',
  },
  emptyState: {
    icon: 'ShieldCheck',
    title: 'Notary not detected',
    message:
      'No Notary signing components found on connected clusters. Deploy Notary to monitor image signing and trust policies.',
    variant: 'info',
  },
  loadingState: {
    type: 'custom',
  },
}

export default notaryStatusConfig

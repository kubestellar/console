/**
 * Metal3 Status Card Configuration
 *
 * Metal3 is a CNCF incubating bare-metal provisioning project. This card
 * surfaces BareMetalHost provisioning state, BMC power, and pool health
 * across clusters.
 */

import type { UnifiedCardConfig } from '../../lib/unified/types'

export const metal3StatusConfig: UnifiedCardConfig = {
  type: 'metal3_status',
  title: 'Metal3',
  category: 'provisioning',
  description: 'Metal3 bare metal host provisioning state, BMC power, and pool health.',
  icon: 'Server',
  iconColor: 'text-blue-400',
  defaultWidth: 6,
  defaultHeight: 4,
  dataSource: { type: 'hook', hook: 'useCachedMetal3Status' },
  isDemoData: false,
  isLive: true,
  content: {
    type: 'custom',
    componentName: 'Metal3Status',
  },
}

export default metal3StatusConfig

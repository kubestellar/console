/**
 * Operator Framework Status Card Configuration
 *
 * Displays OLM install plans and catalog sources across clusters — the two
 * Operator Framework resource kinds the operator_status (CSVs) and
 * operator_subscriptions cards do not cover. Live data comes from
 * /api/gitops/operator-framework and its SSE stream.
 */

import type { UnifiedCardConfig } from '../../lib/unified/types'

export const operatorFrameworkStatusConfig: UnifiedCardConfig = {
  type: 'operator_framework_status',
  title: 'Operator Framework',
  category: 'operators',
  description: 'OLM install plans and catalog sources across clusters',

  // Appearance
  icon: 'Package',
  iconColor: 'text-purple-400',
  defaultWidth: 6,
  defaultHeight: 3,

  // Data source
  dataSource: {
    type: 'hook',
    hook: 'useCachedOperatorFramework',
  },

  // Filters
  filters: [
    {
      field: 'search',
      type: 'text',
      placeholder: 'Search install plans and catalog sources...',
      searchFields: ['name', 'namespace', 'kind', 'phase', 'source'],
      storageKey: 'operator-framework-status',
    },
    {
      field: 'cluster',
      type: 'cluster-select',
      label: 'Cluster',
      storageKey: 'operator-framework-status-cluster',
    },
  ],

  // Content - List visualization
  content: {
    type: 'list',
    pageSize: 10,
    columns: [
      {
        field: 'cluster',
        header: 'Cluster',
        render: 'cluster-badge',
        width: 100,
      },
      {
        field: 'namespace',
        header: 'Namespace',
        render: 'namespace-badge',
        width: 100,
      },
      {
        field: 'name',
        header: 'Name',
        primary: true,
        render: 'truncate',
      },
      {
        field: 'kind',
        header: 'Kind',
        render: 'text',
        width: 110,
      },
      {
        field: 'phase',
        header: 'Phase',
        render: 'status-badge',
        width: 130,
      },
      {
        field: 'source',
        header: 'Source',
        render: 'truncate',
        width: 180,
      },
    ],
  },

  // Empty state
  emptyState: {
    icon: 'Package',
    title: 'No Operator Framework resources',
    message: 'No OLM install plans or catalog sources found in the selected clusters',
    variant: 'info',
  },

  // Loading state
  loadingState: {
    type: 'list',
    rows: 5,
    showSearch: true,
  },

  // Metadata
  isDemoData: false,
  isLive: true,
}

export default operatorFrameworkStatusConfig

/**
 * GitOps Dashboard Configuration
 *
 * Dashboard focused on GitOps sync status and deployments.
 */

import { DASHBOARD_DEFAULT_REFRESH_INTERVAL_MS } from './constants'
import type { UnifiedDashboardConfig } from '../../lib/unified/types'

export const gitopsDashboardConfig: UnifiedDashboardConfig = {
  id: 'gitops',
  name: 'GitOps',
  subtitle: 'Deployment and sync status',
  route: '/gitops',

  statsType: 'gitops',
  stats: {
    type: 'gitops',
    title: 'GitOps Status',
    collapsible: true,
    showConfigButton: true,
    blocks: [
      {
        id: 'deployments',
        name: 'Deployments',
        icon: 'Rocket',
        color: 'blue',
        visible: true,
        valueSource: { type: 'field', path: 'summary.totalDeployments' },
      },
      {
        id: 'synced',
        name: 'Synced',
        icon: 'CheckCircle2',
        color: 'green',
        visible: true,
        valueSource: { type: 'field', path: 'summary.syncedCount' },
      },
      {
        id: 'drifted',
        name: 'Drifted',
        icon: 'AlertTriangle',
        color: 'yellow',
        visible: true,
        valueSource: { type: 'field', path: 'summary.driftedCount' },
      },
      {
        id: 'failed',
        name: 'Failed',
        icon: 'XCircle',
        color: 'red',
        visible: true,
        valueSource: { type: 'field', path: 'summary.failedCount' },
      },
    ],
  },

  cards: [
    {
      id: 'gitops-1',
      cardType: 'deployment_status',
      position: { w: 6, h: 3, x: 0, y: 0 },
    },
    {
      id: 'gitops-2',
      cardType: 'gitops_drift',
      position: { w: 6, h: 3, x: 6, y: 0 },
    },
    {
      id: 'gitops-3',
      cardType: 'flux_status',
      title: 'Flux CD',
      position: { w: 6, h: 4, x: 0, y: 3 },
    },
    {
      id: 'gitops-4',
      cardType: 'argocd_applications',
      title: 'ArgoCD Applications',
      position: { w: 6, h: 4, x: 6, y: 3 },
    },
    {
      id: 'gitops-5',
      cardType: 'argocd_sync_status',
      title: 'ArgoCD Sync Status',
      position: { w: 6, h: 3, x: 0, y: 7 },
    },
    {
      id: 'gitops-6',
      cardType: 'argocd_health',
      title: 'ArgoCD Health',
      position: { w: 6, h: 3, x: 6, y: 7 },
    },
    {
      id: 'gitops-7',
      cardType: 'event_stream',
      position: { w: 6, h: 4, x: 0, y: 10 },
    },
    {
      id: 'gitops-8',
      cardType: 'events_timeline',
      position: { w: 6, h: 3, x: 6, y: 10 },
    },
  ],

  availableCardTypes: [
    'deployment_status',
    'gitops_drift',
    'flux_status',
    'argocd_applications',
    'argocd_sync_status',
    'argocd_health',
    'event_stream',
    'events_timeline',
  ],

  features: {
    dragDrop: true,
    autoRefresh: true,
    autoRefreshInterval: DASHBOARD_DEFAULT_REFRESH_INTERVAL_MS,
    addCard: true,
  },

  // Reset the saved layout key so the GitOps dashboard picks up the new
  // Flux + ArgoCD default cards; previously persisted layouts predate them.
  storageKey: 'kubestellar-unified-gitops-dashboard-v2',
}

export default gitopsDashboardConfig

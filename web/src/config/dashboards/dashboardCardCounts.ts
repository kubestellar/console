/**
 * Per-dashboard default card counts (issue #25883).
 *
 * The sidebar badge and the getting-started banner only need how many cards
 * each dashboard's default layout has, but they read DASHBOARD_CONFIGS from
 * the ./index barrel, which imports all ~60 dashboard config modules and so
 * pulled the whole registry into the eager entry chunk. This module carries
 * just the numbers, with getDashboardCardCount() matching getSidebarCardCount
 * semantics (cards length, first-tab cards length as fallback).
 *
 * Keep in sync with the config files under ./; the
 * dashboard-card-counts.test.ts suite fails when the numbers drift.
 */

/** Number of default cards per dashboard id (cards length, first tab as fallback). */
export const DASHBOARD_CARD_COUNTS: Readonly<Record<string, number>> = {
  'acmm': 3, 'ai-agents': 7, 'ai-ml': 15,
  'airgap-readiness': 3, 'alerts': 5, 'arcade': 22,
  'baa': 3, 'change-control': 3, 'ci-cd': 11,
  'cluster-admin': 24, 'clusters': 7, 'compliance': 11,
  'compliance-frameworks': 3, 'compliance-reports': 3, 'compute': 7,
  'cost': 6, 'data-compliance': 4, 'data-residency': 3,
  'deploy': 16, 'deployments': 6, 'disa-stig': 3,
  'drasi': 4, 'events': 4, 'fedramp': 3,
  'gitops': 8, 'gpu': 10, 'gxp': 3,
  'helm': 4, 'hipaa': 3, 'incident-response': 3,
  'insights': 7, 'karmada-ops': 6, 'llm-d-benchmarks': 8,
  'llm-d-monitoring': 7, 'logs': 4, 'main': 10,
  'multi-tenancy': 7, 'network': 4, 'nist-800-53': 3,
  'nodes': 5, 'oidc': 3, 'operators': 4,
  'pods': 6, 'quantum': 5, 'rbac-audit': 3,
  'risk-appetite': 3, 'risk-matrix': 3, 'risk-register': 3,
  'sbom': 3, 'security': 3, 'segregation-of-duties': 3,
  'services': 6, 'session-management': 3, 'siem': 3,
  'sigstore': 3, 'slsa': 3, 'storage': 4,
  'threat-intel': 3, 'workloads': 6,
}

/** Total number of registered dashboards. */
export const DASHBOARD_COUNT: number = Object.keys(DASHBOARD_CARD_COUNTS).length

/**
 * Get a dashboard's default card count, or null when the id is unknown
 * (mirrors getSidebarCardCount(undefined)).
 */
export function getDashboardCardCount(dashboardId: string | undefined): number | null {
  if (!dashboardId) return null
  const count = DASHBOARD_CARD_COUNTS[dashboardId]
  return count === undefined ? null : count
}

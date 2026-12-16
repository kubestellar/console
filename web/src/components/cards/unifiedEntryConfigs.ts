/**
 * Unified-card entry configs: the config objects the card registries need at
 * registration time, imported directly instead of through the ../../config/cards
 * barrel. The barrel re-exports all ~220 card config modules, so importing it
 * from the eagerly-loaded registries pulled the whole config tree into the
 * entry chunk (issue #25883). Only the unified status cards registered via
 * makeUnifiedEntry need configs at module-eval time; every other consumer
 * (UnifiedCardAdapter, DashboardGrid, the add/replace card modals) reaches
 * getCardConfig lazily behind its own chunk.
 */

import type { UnifiedCardConfig } from '../../lib/unified/types'
import { configMapStatusConfig } from '../../config/cards/configmap-status'
import { cronJobStatusConfig } from '../../config/cards/cronjob-status'
import { daemonSetStatusConfig } from '../../config/cards/daemonset-status'
import { hpaStatusConfig } from '../../config/cards/hpa-status'
import { ingressStatusConfig } from '../../config/cards/ingress-status'
import { jobStatusConfig } from '../../config/cards/job-status'
import { limitRangeStatusConfig } from '../../config/cards/limit-range-status'
import { namespaceStatusConfig } from '../../config/cards/namespace-status'
import { nodeStatusConfig } from '../../config/cards/node-status'
import { operatorSubscriptionStatusConfig } from '../../config/cards/operator-subscription-status'
import { pvStatusConfig } from '../../config/cards/pv-status'
import { replicaSetStatusConfig } from '../../config/cards/replicaset-status'
import { resourceQuotaStatusConfig } from '../../config/cards/resource-quota-status'
import { statefulSetStatusConfig } from '../../config/cards/statefulset-status'
import { networkPolicyStatusConfig } from '../../config/cards/network-policy-status'
import { roleBindingStatusConfig } from '../../config/cards/role-binding-status'
import { roleStatusConfig } from '../../config/cards/role-status'
import { secretStatusConfig } from '../../config/cards/secret-status'
import { serviceAccountStatusConfig } from '../../config/cards/service-account-status'

/** Configs for the unified status-card entries, keyed by card type id. */
export const UNIFIED_ENTRY_CONFIGS: Record<string, UnifiedCardConfig> = {
  configmap_status: configMapStatusConfig,
  cronjob_status: cronJobStatusConfig,
  daemonset_status: daemonSetStatusConfig,
  hpa_status: hpaStatusConfig,
  ingress_status: ingressStatusConfig,
  job_status: jobStatusConfig,
  limit_range_status: limitRangeStatusConfig,
  namespace_status: namespaceStatusConfig,
  node_status: nodeStatusConfig,
  operator_subscription_status: operatorSubscriptionStatusConfig,
  pv_status: pvStatusConfig,
  replicaset_status: replicaSetStatusConfig,
  resource_quota_status: resourceQuotaStatusConfig,
  statefulset_status: statefulSetStatusConfig,
  network_policy_status: networkPolicyStatusConfig,
  role_binding_status: roleBindingStatusConfig,
  role_status: roleStatusConfig,
  secret_status: secretStatusConfig,
  service_account_status: serviceAccountStatusConfig,
}

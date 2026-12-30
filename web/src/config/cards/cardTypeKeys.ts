/**
 * Unified card type keys: the type-id list of CARD_CONFIGS without the configs.
 *
 * The full registry (./cardConfigRegistry) eagerly imports all ~220 card config
 * modules, so any module that imports it lands in the eager entry chunk. This
 * module carries only the type-id strings, letting consumers that need to answer
 * "is this a unified card type?" (hasUnifiedConfig, getUnifiedCardTypes) stay
 * eager while the configs themselves load lazily (issue #25883).
 *
 * Keep in sync with CARD_CONFIGS in ./cardConfigRegistry; the
 * card-config-type-keys.test.ts suite fails when the two drift.
 */

/** Type ids of every registered unified card config, same order as CARD_CONFIGS. */
export const UNIFIED_CARD_TYPE_KEYS: readonly string[] = [
  'acmm_level', 'acmm_feedback_loops', 'acmm_recommendations',
  'active_alerts', 'alert_rules', 'app_status',
  'argocd_applications', 'argocd_health', 'argocd_sync_status',
  'argo_events_status', 'argo_rollouts_status', 'karpenter_status',
  'cert_manager', 'chart_versions', 'checkers',
  'cilium_status', 'cluster_comparison', 'cluster_costs',
  'cluster_focus', 'cluster_groups', 'cluster_health',
  'cluster_health_monitor', 'cluster_locations', 'cluster_metrics',
  'cluster_network', 'cluster_resource_tree', 'cni_status',
  'compliance_score', 'compute_overview', 'configmap_status',
  'cubefs_status', 'console_ai_health_check', 'console_ai_issues',
  'console_ai_kubeconfig_audit', 'console_ai_offline_detection', 'container_tetris',
  'crd_health', 'cronjob_status', 'daemonset_status',
  'deployment_issues', 'deployment_missions', 'deployment_progress',
  'deployment_status', 'dynamic_card', 'epp_health',
  'epp_routing', 'event_stream', 'event_summary',
  'events_timeline', 'external_secrets', 'falco_alerts',
  'flappy_pod', 'flatcar_status', 'game_2048',
  'gateway_status', 'github_activity', 'github_ci_monitor',
  'flux_status', 'backstage_status', 'contour_status',
  'cloud_custodian_status', 'containerd_status', 'cortex_status',
  'dapr_status', 'dragonfly_status', 'envoy_status',
  'grpc_status', 'keda_status', 'kserve_status',
  'linkerd_status', 'longhorn_status', 'openfga_status',
  'otel_status', 'rook_status', 'spire_status',
  'tikv_status', 'tuf_status', 'metal3_status',
  'notary_status', 'velero_backup', 'victoriametrics_status', 'vitess_status', 'nightly_release_pulse',
  'workflow_matrix', 'agentic_detection_runs', 'pipeline_flow',
  'recent_failures', 'gitops_drift', 'gpu_inventory',
  'gpu_inventory_history', 'gpu_node_health', 'gpu_overview',
  'gpu_status', 'gpu_usage_trend', 'gpu_utilization',
  'gpu_workloads', 'hardware_health', 'helm_history',
  'helm_release_status', 'helm_values_diff', 'hpa_status',
  'iframe_embed', 'ingress_status', 'job_status',
  'kube_bert', 'kube_chess', 'kube_doom',
  'kube_galaga', 'kube_kart', 'kube_kong',
  'kube_man', 'kube_pong', 'kube_snake',
  'kubecost_overview', 'kubectl', 'kubedle',
  'kubescape_scan', 'kubevela_status', 'kubevirt_status',
  'kustomization_status', 'keycloak_status', 'kvcache_monitor',
  'kyverno_policies', 'limit_range_status', 'llm_inference',
  'llm_models', 'llmd_stack_monitor', 'kubeedge_status', 'kubeflow_status',
  'match_game', 'ml_jobs', 'ml_notebooks',
  'mobile_browser', 'model_endpoint_health', 'namespace_events',
  'namespace_monitor', 'namespace_overview', 'namespace_quotas',
  'namespace_rbac', 'namespace_status', 'nightly_e2e_status',
  'network_overview', 'network_policy_status', 'network_utils',
  'node_invaders', 'missile_command', 'node_status',
  'opa_policies', 'openfeature_status', 'opencost_overview',
  'operator_status', 'operator_subscription_status', 'operator_framework_status',
  'overlay_comparison', 'pod_brothers', 'pod_crosser',
  'pod_health_trend', 'pod_issues', 'pod_logs',
  'pod_pitfall', 'pod_sweeper', 'policy_violations',
  'provider_health', 'prow_ci_monitor', 'prow_history',
  'prow_jobs', 'prow_status', 'pv_status',
  'pvc_status', 'recent_events', 'replicaset_status',
  'resource_capacity', 'resource_marshall', 'resource_quota_status',
  'resource_trend', 'resource_usage', 'harbor_status',
  'deployment_risk_score', 'role_binding_status', 'role_status',
  'rss_feed', 'secret_status', 'security_issues',
  'service_account_status', 'service_exports', 'service_imports',
  'service_status', 'service_topology', 'solitaire',
  'spiffe_status', 'statefulset_status', 'stock_market_ticker',
  'storage_overview', 'strimzi_status', 'sudoku_game',
  'top_pods', 'trestle_scan', 'trivy_scan',
  'upgrade_status', 'user_management', 'vault_secrets',
  'vcluster_status', 'volcano_status', 'warning_events',
  'wasmcloud_status', 'weather', 'workload_deployment',
  'workload_monitor', 'cross_cluster_event_correlation', 'cluster_delta_detector',
  'cascade_impact_map', 'config_drift_heatmap', 'resource_imbalance_detector',
  'right_size_advisor', 'chaos_mesh_status', 'restart_correlation_matrix',
  'deployment_rollout_tracker', 'fleet_compliance_heatmap', 'compliance_drift',
  'cross_cluster_policy_comparison', 'recommended_policies', 'drasi_reactive_graph',
]

const UNIFIED_CARD_TYPE_KEY_SET: ReadonlySet<string> = new Set(UNIFIED_CARD_TYPE_KEYS)

/** Check whether a card type has a registered unified config (keys only, no configs). */
export function hasUnifiedCardType(cardType: string): boolean {
  // Set membership avoids false positives from inherited Object.prototype keys
  // such as 'toString', 'constructor', '__proto__', etc.
  return UNIFIED_CARD_TYPE_KEY_SET.has(cardType)
}

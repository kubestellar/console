/**
 * Networking hooks module - backward-compatible barrel re-exporting the
 * split modules under `./networking/`.
 *
 * This module was split (Auto-QA large-files report, issue #25884) from a
 * 718-line file into:
 * - networking/shared.ts: shared cache-reset notification state + services cache
 * - networking/demoData.ts: demo services fallback data
 * - networking/useServices.ts: useServices hook
 * - networking/useIngresses.ts: useIngresses hook
 * - networking/useNetworkPolicies.ts: useNetworkPolicies hook
 * - networking/index.ts: barrel re-exporting everything + __networkingTestables
 *
 * No behavior change - all existing `hooks/mcp/networking` import paths keep
 * working via this re-export.
 */
export {
  subscribeNetworkingCache,
  useServices,
  useIngresses,
  useNetworkPolicies,
  __networkingTestables,
} from './networking/index'

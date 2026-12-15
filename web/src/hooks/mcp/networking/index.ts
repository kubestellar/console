/**
 * Networking hooks barrel - re-exports the split modules under this
 * directory and registers the services cache-reset with the mode
 * transition coordinator.
 *
 * Split from hooks/mcp/networking.ts (Auto-QA large-files report, issue
 * #25884), following the same layout as ./helm (#23155):
 * - networking/shared.ts: shared reset-notification state + services cache
 * - networking/demoData.ts: demo services fallback data
 * - networking/useServices.ts: useServices hook
 * - networking/useIngresses.ts: useIngresses hook
 * - networking/useNetworkPolicies.ts: useNetworkPolicies hook
 */
import { registerCacheReset } from '../../../lib/modeTransition'
import {
  setNetworkingResetting,
  removeServicesCacheFromStorage,
  resetServicesCache,
  loadServicesCacheFromStorage,
} from './shared'
import { getDemoServices } from './demoData'

export { subscribeNetworkingCache } from './shared'
export { useServices } from './useServices'
export { useIngresses } from './useIngresses'
export { useNetworkPolicies } from './useNetworkPolicies'

// Register with mode transition coordinator for unified cache clearing
if (typeof window !== 'undefined') {
  registerCacheReset('services', () => {
    // Set resetting flag to trigger skeleton display
    setNetworkingResetting(true)

    removeServicesCacheFromStorage()
    resetServicesCache()

    // Reset the resetting flag after a tick
    setTimeout(() => {
      setNetworkingResetting(false)
    }, 0)
  })
}

export const __networkingTestables = {
  loadServicesCacheFromStorage,
  getDemoServices,
  resetServicesCache,
}

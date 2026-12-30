/**
 * useCachedKarpenterStatus — Hook for the Karpenter node autoscaling
 * monitoring card.
 *
 * Uses the createCachedHook factory for zero-boilerplate caching.
 * Returns CachedHookResult<KarpenterStatus> — consumers alias
 * `isDemoFallback` as `isDemoData` in their destructure.
 */

import { createCachedHook } from '../lib/cache'
import { fetchKarpenterStatus } from './useCachedData/agentFetchers'
import { getDemoKarpenterStatus } from './useCachedData/demoData'
import type { KarpenterStatus } from '../types/karpenter'

const CACHE_KEY_KARPENTER = 'karpenter_status'

const INITIAL_DATA: KarpenterStatus = {
    status: 'NotInstalled',
    nodePools: [],
    nodeClaims: [],
    pendingCount: 0,
    launchedCount: 0,
}

export const useCachedKarpenterStatus = createCachedHook<KarpenterStatus>({
    key: CACHE_KEY_KARPENTER,
    initialData: INITIAL_DATA,
    getDemoData: getDemoKarpenterStatus,
    fetcher: async () => {
        const data = await fetchKarpenterStatus()
        if (!data) throw new Error('Karpenter status unavailable')
        return data as KarpenterStatus
    },
})

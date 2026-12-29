/**
 * useCachedKubeEdgeStatus — Hook for the KubeEdge monitoring card.
 *
 * Uses the createCachedHook factory for zero-boilerplate caching.
 * Returns CachedHookResult<KubeEdgeStatus> — consumers alias
 * `isDemoFallback` as `isDemoData` in their destructure.
 */

import { createCachedHook } from '../lib/cache'
import { fetchKubeEdgeStatus } from './useCachedData/agentFetchers'
import { getDemoKubeEdgeStatus } from './useCachedData/demoData'
import type { KubeEdgeStatus } from '../types/kubeedge'

const CACHE_KEY_KUBEEDGE = 'kubeedge_status'

const INITIAL_DATA: KubeEdgeStatus = {
    status: 'NotInstalled',
    cloudcorePods: [],
    nodes: [],
    devices: [],
    deviceModels: 0,
}

export const useCachedKubeEdgeStatus = createCachedHook<KubeEdgeStatus>({
    key: CACHE_KEY_KUBEEDGE,
    initialData: INITIAL_DATA,
    getDemoData: getDemoKubeEdgeStatus,
    fetcher: async () => {
        const data = await fetchKubeEdgeStatus()
        if (!data) throw new Error('KubeEdge status unavailable')
        return data as KubeEdgeStatus
    },
})

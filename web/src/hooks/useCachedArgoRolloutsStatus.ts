/**
 * useCachedArgoRolloutsStatus — Hook for the Argo Rollouts monitoring card.
 *
 * Uses the createCachedHook factory for zero-boilerplate caching.
 * Returns CachedHookResult<ArgoRolloutsStatus> — consumers alias
 * `isDemoFallback` as `isDemoData` in their destructure.
 */

import { createCachedHook } from '../lib/cache'
import { fetchArgoRolloutsStatus } from './useCachedData/agentFetchers'
import { getDemoArgoRolloutsStatus } from './useCachedData/demoData'
import type { ArgoRolloutsStatus } from '../types/argo_rollouts'

const CACHE_KEY_ARGO_ROLLOUTS = 'argo_rollouts_status'

const INITIAL_DATA: ArgoRolloutsStatus = {
    status: 'NotInstalled',
    rollouts: [],
    analysisRuns: [],
    experiments: 0,
}

export const useCachedArgoRolloutsStatus = createCachedHook<ArgoRolloutsStatus>({
    key: CACHE_KEY_ARGO_ROLLOUTS,
    initialData: INITIAL_DATA,
    getDemoData: getDemoArgoRolloutsStatus,
    fetcher: async () => {
        const data = await fetchArgoRolloutsStatus()
        if (!data) throw new Error('Argo Rollouts status unavailable')
        return data as ArgoRolloutsStatus
    },
})

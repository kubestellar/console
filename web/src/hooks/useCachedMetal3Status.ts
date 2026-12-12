/**
 * useCachedMetal3Status — Hook for the Metal3 bare-metal monitoring card.
 *
 * Uses the createCachedHook factory for zero-boilerplate caching.
 * Returns CachedHookResult<Metal3Status> — consumers alias
 * `isDemoFallback` as `isDemoData` in their destructure.
 */

import { createCachedHook } from '../lib/cache'
import { fetchMetal3Status } from './useCachedData/agentFetchers'
import { getDemoMetal3Status } from './useCachedData/demoData'
import type { Metal3Status } from '../types/metal3'

const CACHE_KEY_METAL3 = 'metal3_status'

const INITIAL_DATA: Metal3Status = {
    status: 'NotInstalled',
    hosts: [],
}

export const useCachedMetal3Status = createCachedHook<Metal3Status>({
    key: CACHE_KEY_METAL3,
    initialData: INITIAL_DATA,
    getDemoData: getDemoMetal3Status,
    fetcher: async () => {
        const data = await fetchMetal3Status()
        if (!data) throw new Error('Metal3 status unavailable')
        return data as Metal3Status
    },
})

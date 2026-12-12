/**
 * useCachedNotaryStatus — Hook for the Notary signing/trust monitoring card.
 *
 * Uses the createCachedHook factory for zero-boilerplate caching.
 * Returns CachedHookResult<NotaryStatus> — consumers alias
 * `isDemoFallback` as `isDemoData` in their destructure.
 */

import { createCachedHook } from '../lib/cache'
import { fetchNotaryStatus } from './useCachedData/agentFetchers'
import { getDemoNotaryStatus } from './useCachedData/demoData'
import type { NotaryStatus } from '../types/notary'

const CACHE_KEY_NOTARY = 'notary_status'

const INITIAL_DATA: NotaryStatus = {
    status: 'NotInstalled',
    pods: [],
    signerCount: 0,
}

export const useCachedNotaryStatus = createCachedHook<NotaryStatus>({
    key: CACHE_KEY_NOTARY,
    initialData: INITIAL_DATA,
    getDemoData: getDemoNotaryStatus,
    fetcher: async () => {
        const data = await fetchNotaryStatus()
        if (!data) throw new Error('Notary status unavailable')
        return data as NotaryStatus
    },
})

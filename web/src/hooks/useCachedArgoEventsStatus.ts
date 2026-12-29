/**
 * useCachedArgoEventsStatus — Hook for the Argo Events monitoring card.
 *
 * Uses the createCachedHook factory for zero-boilerplate caching.
 * Returns CachedHookResult<ArgoEventsStatus> — consumers alias
 * `isDemoFallback` as `isDemoData` in their destructure.
 */

import { createCachedHook } from '../lib/cache'
import { fetchArgoEventsStatus } from './useCachedData/agentFetchers'
import { getDemoArgoEventsStatus } from './useCachedData/demoData'
import type { ArgoEventsStatus } from '../types/argo_events'

const CACHE_KEY_ARGO_EVENTS = 'argo_events_status'

const INITIAL_DATA: ArgoEventsStatus = {
    status: 'NotInstalled',
    eventSources: [],
    sensors: [],
    eventBuses: [],
    triggersCount: 0,
}

export const useCachedArgoEventsStatus = createCachedHook<ArgoEventsStatus>({
    key: CACHE_KEY_ARGO_EVENTS,
    initialData: INITIAL_DATA,
    getDemoData: getDemoArgoEventsStatus,
    fetcher: async () => {
        const data = await fetchArgoEventsStatus()
        if (!data) throw new Error('Argo Events status unavailable')
        return data as ArgoEventsStatus
    },
})

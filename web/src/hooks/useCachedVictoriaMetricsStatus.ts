/**
 * useCachedVictoriaMetricsStatus — Hook for the VictoriaMetrics
 * monitoring card.
 *
 * Uses the createCachedHook factory for zero-boilerplate caching.
 * Returns CachedHookResult<VictoriaMetricsStatus> — consumers alias
 * `isDemoFallback` as `isDemoData` in their destructure.
 */

import { createCachedHook } from '../lib/cache'
import { fetchVictoriaMetricsStatus } from './useCachedData/agentFetchers'
import { getDemoVictoriaMetricsStatus } from './useCachedData/demoData'
import type { VictoriaMetricsStatus } from '../types/victoriametrics'

const CACHE_KEY_VICTORIAMETRICS = 'victoriametrics_status'

const INITIAL_DATA: VictoriaMetricsStatus = {
    status: 'NotInstalled',
    singles: [],
    clusters: [],
    alerts: [],
    replicas: 0,
}

export const useCachedVictoriaMetricsStatus = createCachedHook<VictoriaMetricsStatus>({
    key: CACHE_KEY_VICTORIAMETRICS,
    initialData: INITIAL_DATA,
    getDemoData: getDemoVictoriaMetricsStatus,
    fetcher: async () => {
        const data = await fetchVictoriaMetricsStatus()
        if (!data) throw new Error('VictoriaMetrics status unavailable')
        return data as VictoriaMetricsStatus
    },
})

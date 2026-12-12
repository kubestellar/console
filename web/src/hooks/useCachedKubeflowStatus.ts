/**
 * useCachedKubeflowStatus — Hook for the Kubeflow monitoring card.
 *
 * Uses the createCachedHook factory for zero-boilerplate caching.
 * Returns CachedHookResult<KubeflowStatus> — consumers alias
 * `isDemoFallback` as `isDemoData` in their destructure.
 */

import { createCachedHook } from '../lib/cache'
import { fetchKubeflowStatus } from './useCachedData/agentFetchers'
import { getDemoKubeflowStatus } from './useCachedData/demoData'
import type { KubeflowStatus } from '../types/kubeflow'

const CACHE_KEY_KUBEFLOW = 'kubeflow_status'

const INITIAL_DATA: KubeflowStatus = {
    status: 'NotInstalled',
    runs: [],
    notebooks: [],
    experiments: 0,
}

export const useCachedKubeflowStatus = createCachedHook<KubeflowStatus>({
    key: CACHE_KEY_KUBEFLOW,
    initialData: INITIAL_DATA,
    getDemoData: getDemoKubeflowStatus,
    fetcher: async () => {
        const data = await fetchKubeflowStatus()
        if (!data) throw new Error('Kubeflow status unavailable')
        return data as KubeflowStatus
    },
})

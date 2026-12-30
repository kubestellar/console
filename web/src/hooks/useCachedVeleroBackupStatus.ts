/**
 * useCachedVeleroBackupStatus — Hook for the Velero backup monitoring card.
 *
 * Uses the createCachedHook factory for zero-boilerplate caching.
 * Returns CachedHookResult<VeleroBackupStatus> — consumers alias
 * `isDemoFallback` as `isDemoData` in their destructure.
 */

import { createCachedHook } from '../lib/cache'
import { fetchVeleroBackupStatus } from './useCachedData/agentFetchers'
import { getDemoVeleroBackupStatus } from './useCachedData/demoData'
import type { VeleroBackupStatus } from '../types/velero'

const CACHE_KEY_VELERO_BACKUP = 'velero_backup_status'

const INITIAL_DATA: VeleroBackupStatus = {
    status: 'NotInstalled',
    backups: [],
    locations: [],
    completedCount: 0,
    failedCount: 0,
}

export const useCachedVeleroBackupStatus = createCachedHook<VeleroBackupStatus>({
    key: CACHE_KEY_VELERO_BACKUP,
    initialData: INITIAL_DATA,
    getDemoData: getDemoVeleroBackupStatus,
    fetcher: async () => {
        const data = await fetchVeleroBackupStatus()
        if (!data) throw new Error('Velero backup status unavailable')
        return data as VeleroBackupStatus
    },
})

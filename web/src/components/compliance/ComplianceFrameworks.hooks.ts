import { useMemo, useSyncExternalStore } from 'react'
import { clusterCache, subscribeClusterData } from '../../hooks/mcp/shared'

/** Lightweight cluster-names hook for the ComplianceFrameworks page
 *  (#9769), split out of ComplianceFrameworks.tsx the same way the
 *  compliance directory's shared useAutoRefresh.ts holds its page hooks
 *  (#26439).
 *
 *  Unlike useClusters(), this does NOT subscribe to UI-indicator updates
 *  (isLoading, isRefreshing, error) or heavy data slices, so it only
 *  triggers a re-render when the set of cluster names actually changes. */

/**
 * Subscribe callback adapter for useSyncExternalStore.
 * Wraps the data-subscriber API so we can pass it to useSyncExternalStore.
 */
function subscribeClusterNames(onStoreChange: () => void): () => void {
  return subscribeClusterData(() => onStoreChange())
}

/**
 * Snapshot function for useSyncExternalStore.
 * Returns a *stable* comma-joined string of cluster names so React can
 * cheaply compare snapshots with Object.is. The component splits this
 * back into an array via useMemo.
 */
function getClusterNamesSnapshot(): string {
  return clusterCache.clusters.map(c => c.name).join('\0')
}

export function useClusterNames(): string[] {
  const snapshot = useSyncExternalStore(subscribeClusterNames, getClusterNamesSnapshot)
  return useMemo(
    () => (snapshot ? snapshot.split('\0') : []),
    [snapshot],
  )
}

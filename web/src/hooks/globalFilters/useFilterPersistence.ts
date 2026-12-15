import { useEffect } from 'react'
import {
  CLUSTER_STORAGE_KEY,
  CUSTOM_FILTER_STORAGE_KEY,
  DISTRIBUTION_STORAGE_KEY,
  GROUPS_STORAGE_KEY,
  SAVED_FILTER_SETS_KEY,
  SEVERITY_STORAGE_KEY,
  STATUS_STORAGE_KEY,
} from './constants'
import { safeSet } from '../../lib/safeLocalStorage'
import type { FilterSelections } from './filterSelections'
import type { ClusterGroup, SavedFilterSet } from './types'

/** Persists global filter selections, cluster groups and saved filter sets to localStorage. */
export function useFilterPersistence(
  filters: FilterSelections,
  clusterGroups: ClusterGroup[],
  savedFilterSets: SavedFilterSet[],
) {
  const {
    clusters: selectedClusters,
    severities: selectedSeverities,
    statuses: selectedStatuses,
    distributions: selectedDistributions,
    customText: customFilter,
  } = filters

  useEffect(() => {
    safeSet(CLUSTER_STORAGE_KEY, JSON.stringify(selectedClusters.length === 0 ? null : selectedClusters))
  }, [selectedClusters])

  useEffect(() => {
    safeSet(SEVERITY_STORAGE_KEY, JSON.stringify(selectedSeverities.length === 0 ? null : selectedSeverities))
  }, [selectedSeverities])

  useEffect(() => {
    safeSet(GROUPS_STORAGE_KEY, JSON.stringify(clusterGroups))
  }, [clusterGroups])

  useEffect(() => {
    safeSet(STATUS_STORAGE_KEY, JSON.stringify(selectedStatuses.length === 0 ? null : selectedStatuses))
  }, [selectedStatuses])

  useEffect(() => {
    safeSet(DISTRIBUTION_STORAGE_KEY, JSON.stringify(selectedDistributions.length === 0 ? null : selectedDistributions))
  }, [selectedDistributions])

  useEffect(() => {
    safeSet(CUSTOM_FILTER_STORAGE_KEY, customFilter)
  }, [customFilter])

  useEffect(() => {
    safeSet(SAVED_FILTER_SETS_KEY, JSON.stringify(savedFilterSets))
  }, [savedFilterSets])
}

import { useEffect, useRef, useState } from 'react'
import type { ClusterContext } from '../../lib/missions/clusterContext'
import { matchMissionsToCluster } from '../../lib/missions/matcher'
import type { MissionExport, MissionMatch } from '../../lib/missions/types'
import {
  emitFixerSearchStarted,
  emitFixerSearchCompleted,
} from '../../lib/analytics'
import {
  missionCache,
  getCachedRecommendations,
  setCachedRecommendations,
  startMissionCacheFetch,
} from './browser'
import { useToast } from '../ui/Toast'

interface SearchProgress {
  step: string
  detail: string
  found: number
  scanned: number
}

export function useMissionRecommendations(isOpen: boolean, clusterContext: ClusterContext | null) {
  const { showToast } = useToast()
  const clusterContextRef = useRef(clusterContext)
  clusterContextRef.current = clusterContext
  const lastFetchErrorToastRef = useRef<string | null>(null)

  const [installerMissions, setInstallerMissions] = useState<MissionExport[]>(missionCache.installers)
  const [fixerMissions, setFixerMissions] = useState<MissionExport[]>(missionCache.fixes)
  const [missionFetchError, setMissionFetchError] = useState<string | null>(missionCache.fetchError)
  const [lastUpdated, setLastUpdated] = useState<number | null>(
    missionCache.fetchedAt > 0 ? missionCache.fetchedAt : null,
  )
  const [recommendations, setRecommendations] = useState<MissionMatch[]>([])
  const [loadingRecommendations, setLoadingRecommendations] = useState(false)
  const [searchProgress, setSearchProgress] = useState<SearchProgress>({
    step: '',
    detail: '',
    found: 0,
    scanned: 0,
  })
  const [tokenError] = useState<'rate_limited' | 'token_invalid' | null>(null)
  const [hasCluster, setHasCluster] = useState(false)
  // One ksc_fixer_search / ksc_fixer_search_done pair per browser session:
  // the scan event the adoption-metrics "Fixer searches run" row counts. The
  // listener below can fire many times as the cache fills, so a ref keeps
  // the pair singular (the pre-#1550 scan fired both exactly once too).
  const searchEventFiredRef = useRef(false)

  useEffect(() => {
    if (!isOpen) {
      // MissionBrowser stays mounted while closed (it renders null), so the
      // next open must be able to fire the search pair again.
      searchEventFiredRef.current = false
      return
    }

    const updateRecommendations = () => {
      const allMissions = [...missionCache.fixes]
      if (allMissions.length === 0) {
        if (!missionCache.fixesDone) {
          setLoadingRecommendations(true)
          setSearchProgress({ step: 'Scanning', detail: 'Loading fixes...', found: 0, scanned: 0 })
        }
        return
      }

      if (!searchEventFiredRef.current) {
        searchEventFiredRef.current = true
        emitFixerSearchStarted(Boolean(clusterContextRef.current))
        emitFixerSearchCompleted(allMissions.length, allMissions.length)
      }

      const cached = getCachedRecommendations(clusterContextRef.current)
      if (cached) {
        setRecommendations(cached)
        setHasCluster(Boolean(clusterContextRef.current))
        setLoadingRecommendations(false)
        const done = missionCache.fixesDone
        setSearchProgress({
          step: done ? 'Done' : 'Scanning',
          detail: `${allMissions.length} fixes`,
          found: allMissions.length,
          scanned: allMissions.length,
        })
        return
      }

      const cluster = clusterContextRef.current
      setHasCluster(Boolean(cluster))
      const matched = matchMissionsToCluster(allMissions, cluster)
      setCachedRecommendations(matched, cluster)
      setRecommendations(matched)
      setLoadingRecommendations(false)
      const done = missionCache.fixesDone
      setSearchProgress({
        step: done ? 'Done' : 'Scanning',
        detail: `${allMissions.length} fixes`,
        found: allMissions.length,
        scanned: allMissions.length,
      })
    }

    updateRecommendations()
    missionCache.listeners.add(updateRecommendations)
    return () => {
      missionCache.listeners.delete(updateRecommendations)
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return

    setInstallerMissions([...missionCache.installers])
    setFixerMissions([...missionCache.fixes])
    setLastUpdated(missionCache.fetchedAt > 0 ? missionCache.fetchedAt : null)

    const listener = () => {
      setInstallerMissions([...missionCache.installers])
      setFixerMissions([...missionCache.fixes])
      setMissionFetchError(missionCache.fetchError)
      setLastUpdated(missionCache.fetchedAt > 0 ? missionCache.fetchedAt : null)
    }

    missionCache.listeners.add(listener)
    startMissionCacheFetch()

    return () => {
      missionCache.listeners.delete(listener)
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) {
      lastFetchErrorToastRef.current = null
      return
    }
    if (missionFetchError && lastFetchErrorToastRef.current !== missionFetchError) {
      showToast(missionFetchError, 'warning')
      lastFetchErrorToastRef.current = missionFetchError
    } else if (!missionFetchError) {
      lastFetchErrorToastRef.current = null
    }
  }, [isOpen, missionFetchError, showToast])

  return {
    installerMissions,
    fixerMissions,
    missionFetchError,
    loadingInstallers: !missionCache.installersDone,
    loadingFixers: !missionCache.fixesDone,
    recommendations,
    loadingRecommendations,
    searchProgress,
    tokenError,
    hasCluster,
    lastUpdated,
  }
}

import { useCallback, useState } from 'react'
import type { Mission, MissionActionBundle } from '../../../../../hooks/useMissions.types'

interface UseMissionChatFeedbackParams {
  mission: Mission
  /** Id of the resolution the user applied to this mission (#26382). */
  appliedResolutionId?: string | null
  rateMission: MissionActionBundle['rateMission']
  recordUsage: (id: string, successful: boolean) => void
}

/**
 * Owns per-mission feedback state: which missions have had their feedback prompt
 * dismissed, and the positive/negative rating handlers. Also derives the two prompt
 * visibility flags that depend on the dismissed set.
 *
 * When the user applied a saved resolution to this mission and then rates it,
 * the rating also records the resolution's usage outcome (the RETAINEDKNOWLEDGE
 * learning loop: timesUsed/timesSuccessful/lastUsed). The applied id comes from
 * the sidebar's applyResolution action; a mission with no applied resolution
 * rates without touching resolution effectiveness.
 */
export function useMissionChatFeedback({ mission, appliedResolutionId = null, rateMission, recordUsage }: UseMissionChatFeedbackParams) {
  const [feedbackDismissed, setFeedbackDismissed] = useState<Set<string>>(new Set())

  const dismissMissionFeedback = useCallback(() => {
    setFeedbackDismissed((previous) => new Set(previous).add(mission.id))
  }, [mission.id])

  const handlePositiveFeedback = useCallback(() => {
    rateMission(mission.id, 'positive')
    if (appliedResolutionId) {
      recordUsage(appliedResolutionId, true)
    }
  }, [appliedResolutionId, mission.id, rateMission, recordUsage])

  const handleNegativeFeedback = useCallback(() => {
    rateMission(mission.id, 'negative')
    if (appliedResolutionId) {
      recordUsage(appliedResolutionId, false)
    }
  }, [appliedResolutionId, mission.id, rateMission, recordUsage])

  const showCompletedFeedback = !mission.feedback && !feedbackDismissed.has(mission.id)
  const showSaveResolutionPrompt = mission.feedback === 'positive' && !feedbackDismissed.has(mission.id)

  return {
    dismissMissionFeedback,
    handlePositiveFeedback,
    handleNegativeFeedback,
    showCompletedFeedback,
    showSaveResolutionPrompt,
  }
}

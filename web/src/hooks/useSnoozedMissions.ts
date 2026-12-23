import { useState, useEffect } from 'react'
import type { MissionSuggestion } from '../types/missions'
import { emitSnoozed, emitUnsnoozed } from '../lib/analytics'
import { MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE } from '../lib/constants/time'
import { safeSetJSON } from '../lib/safeLocalStorage'

const STORAGE_KEY = 'kubestellar-snoozed-missions'
const SNOOZE_DURATION_MS = MS_PER_DAY // 24 hours

function safeJsonParse<T>(raw: string, fallback: T, context: string): T {
  try {
    return JSON.parse(raw) as T
  } catch (err) {
    console.error(`[useSnoozedMissions] Failed to parse ${context}, using default`, err)
    return fallback
  }
}

export interface SnoozedMission {
  id: string
  suggestion: MissionSuggestion
  snoozedAt: number // timestamp
  expiresAt: number // timestamp
}

export interface DismissedMission {
  id: string
  dismissedAt: number
}

interface StoredState {
  snoozed: SnoozedMission[]
  dismissed: string[] // just IDs for dismissed
}

function isValidSnoozedMission(value: unknown): value is SnoozedMission {
  if (!value || typeof value !== 'object') return false
  const mission = value as Partial<SnoozedMission>
  const suggestion = mission.suggestion as Partial<MissionSuggestion> | undefined

  return typeof mission.id === 'string'
    && typeof mission.snoozedAt === 'number'
    && typeof mission.expiresAt === 'number'
    && !!suggestion
    && typeof suggestion.id === 'string'
    && typeof suggestion.title === 'string'
    && typeof suggestion.priority === 'string'
    && typeof suggestion.type === 'string'
}

// Module-level state for cross-component sharing
let state: StoredState = { snoozed: [], dismissed: [] }
const listeners: Set<() => void> = new Set()

function notifyListeners() {
  listeners.forEach((listener) => listener())
}

function loadState(): StoredState {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) {
      const parsed = safeJsonParse<StoredState>(stored, { snoozed: [], dismissed: [] }, 'snoozed missions')
      const now = Date.now()
      const snoozed = (parsed.snoozed || []).filter((mission): mission is SnoozedMission => (
        isValidSnoozedMission(mission) && mission.expiresAt > now
      ))
      const dismissed = (parsed.dismissed || []).filter((id): id is string => typeof id === 'string')
      return { snoozed, dismissed }
    }
  } catch {
    // Ignore parse errors
  }
  return { snoozed: [], dismissed: [] }
}

function saveState() {
  safeSetJSON(STORAGE_KEY, state)
}

// Initialize on module load
state = loadState()

export function useSnoozedMissions() {
  const [localState, setLocalState] = useState<StoredState>(state)

  useEffect(() => {
    const listener = () => setLocalState({ ...state })
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }, [])

  const snoozeMission = (suggestion: MissionSuggestion, durationMs = SNOOZE_DURATION_MS) => {
    // Check if already snoozed
    if (state.snoozed.some(s => s.suggestion.id === suggestion.id)) {
      return null
    }

    const now = Date.now()
    const newSnoozed: SnoozedMission = {
      id: `snoozed-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      suggestion,
      snoozedAt: now,
      expiresAt: now + durationMs }
    state.snoozed = [...state.snoozed, newSnoozed]
    saveState()
    notifyListeners()
    emitSnoozed('mission')
    return newSnoozed
  }

  const unsnoozeMission = (id: string) => {
    const mission = state.snoozed.find((s) => s.id === id)
    state.snoozed = state.snoozed.filter((s) => s.id !== id)
    saveState()
    notifyListeners()
    emitUnsnoozed('mission')
    return mission
  }

  const dismissMission = (suggestionId: string) => {
    if (!state.dismissed.includes(suggestionId)) {
      state.dismissed = [...state.dismissed, suggestionId]
      saveState()
      notifyListeners()
    }
  }

  const undismissMission = (suggestionId: string) => {
    state.dismissed = state.dismissed.filter((id) => id !== suggestionId)
    saveState()
    notifyListeners()
  }

  const isSnoozed = (suggestionId: string) => {
    const now = Date.now()
    return state.snoozed.some(s => s.suggestion.id === suggestionId && s.expiresAt > now)
  }

  const isDismissed = (suggestionId: string) => {
    return state.dismissed.includes(suggestionId)
  }

  const clearAllSnoozed = () => {
    state.snoozed = []
    saveState()
    notifyListeners()
  }

  const clearAllDismissed = () => {
    state.dismissed = []
    saveState()
    notifyListeners()
  }

  // Get time remaining on snooze
  const getSnoozeRemaining = (suggestionId: string): number | null => {
    const snoozed = state.snoozed.find(s => s.suggestion.id === suggestionId)
    if (!snoozed) return null
    return Math.max(0, snoozed.expiresAt - Date.now())
  }

  return {
    snoozedMissions: localState.snoozed,
    dismissedMissions: localState.dismissed,
    snoozeMission,
    unsnoozeMission,
    dismissMission,
    undismissMission,
    isSnoozed,
    isDismissed,
    clearAllSnoozed,
    clearAllDismissed,
    getSnoozeRemaining }
}

// Helper to format time remaining
export function formatTimeRemaining(ms: number): string {
  const hours = Math.floor(ms / MS_PER_HOUR)
  const minutes = Math.floor((ms % MS_PER_HOUR) / MS_PER_MINUTE)

  if (hours > 0) {
    return `${hours}h ${minutes}m`
  }
  return `${minutes}m`
}

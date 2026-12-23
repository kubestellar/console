import { useState, useEffect } from 'react'
import { DEFAULT_PREDICTION_SETTINGS, type PredictionSettings } from '../types/predictions'
import { safeGet, safeSetJSON } from '../lib/safeLocalStorage'

const STORAGE_KEY = 'kubestellar-prediction-settings'
const SETTINGS_CHANGED_EVENT = 'kubestellar-prediction-settings-changed'

function safeJsonParse<T>(raw: string, fallback: T, context: string): T {
  try {
    return JSON.parse(raw) as T
  } catch (err) {
    console.error(`[usePredictionSettings] Failed to parse ${context}, using default`, err)
    return fallback
  }
}

// Singleton state - shared across all hook instances
let sharedSettings: PredictionSettings = { ...DEFAULT_PREDICTION_SETTINGS }
const subscribers = new Set<(settings: PredictionSettings) => void>()

// Initialize from localStorage
if (typeof window !== 'undefined') {
  const stored = safeGet(STORAGE_KEY)
  if (stored) {
    try {
      const parsed = safeJsonParse<Partial<PredictionSettings>>(stored, {}, 'prediction settings')
      sharedSettings = { ...DEFAULT_PREDICTION_SETTINGS, ...parsed }
    } catch {
      // Invalid JSON, use defaults
    }
  }
}

// Notify all subscribers
function notifySubscribers() {
  subscribers.forEach(fn => fn(sharedSettings))
}

// Update shared settings
function updateSharedSettings(updates: Partial<PredictionSettings>) {
  sharedSettings = { ...sharedSettings, ...updates }
  notifySubscribers()
}

// Persist to localStorage
function persistSettings() {
  safeSetJSON(STORAGE_KEY, sharedSettings)
  window.dispatchEvent(new Event(SETTINGS_CHANGED_EVENT))
  window.dispatchEvent(new CustomEvent('kubestellar-settings-changed'))
}

/**
 * Hook to manage prediction settings
 * Settings are stored in localStorage and shared across all instances
 */
export function usePredictionSettings() {
  const [settings, setSettings] = useState<PredictionSettings>(sharedSettings)

  // Subscribe to shared state updates
  useEffect(() => {
    const handleUpdate = (newSettings: PredictionSettings) => {
      setSettings(newSettings)
    }
    subscribers.add(handleUpdate)
    setSettings(sharedSettings)

    return () => {
      subscribers.delete(handleUpdate)
    }
  }, [])

  // Listen for settings changes from other components/tabs
  useEffect(() => {
    const handleSettingsChange = () => {
      const stored = safeGet(STORAGE_KEY)
      if (stored) {
        try {
          const parsed = safeJsonParse<Partial<PredictionSettings>>(stored, {}, 'prediction settings')
          updateSharedSettings(parsed)
        } catch {
          // Invalid JSON, ignore
        }
      }
    }

    window.addEventListener(SETTINGS_CHANGED_EVENT, handleSettingsChange)
    // Re-read localStorage when settings are restored from backend file (cache clear recovery)
    window.addEventListener('kubestellar-settings-restored', handleSettingsChange)
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) handleSettingsChange()
    }
    window.addEventListener('storage', handleStorage)

    return () => {
      window.removeEventListener(SETTINGS_CHANGED_EVENT, handleSettingsChange)
      window.removeEventListener('kubestellar-settings-restored', handleSettingsChange)
      window.removeEventListener('storage', handleStorage)
    }
  }, [])

  // Update settings (partial update supported)
  const updateSettings = (updates: Partial<PredictionSettings>) => {
    updateSharedSettings(updates)
    persistSettings()
  }

  // Reset to defaults
  const resetSettings = () => {
    updateSharedSettings(DEFAULT_PREDICTION_SETTINGS)
    persistSettings()
  }

  // Toggle AI enabled
  const toggleAI = () => {
    updateSharedSettings({ aiEnabled: !sharedSettings.aiEnabled })
    persistSettings()
  }

  // Toggle consensus mode
  const toggleConsensus = () => {
    updateSharedSettings({ consensusMode: !sharedSettings.consensusMode })
    persistSettings()
  }

  // Update a single threshold
  const updateThreshold = (
    key: keyof PredictionSettings['thresholds'],
    value: number
  ) => {
    updateSharedSettings({
      thresholds: {
        ...sharedSettings.thresholds,
        [key]: value } })
    persistSettings()
  }

  return {
    settings,
    updateSettings,
    resetSettings,
    toggleAI,
    toggleConsensus,
    updateThreshold }
}

/**
 * Get current prediction settings without subscribing to updates
 * Useful for one-time reads
 */
export function getPredictionSettings(): PredictionSettings {
  return sharedSettings
}

/**
 * Send settings to backend via WebSocket
 * Call this when WebSocket connects or settings change
 */
export function getSettingsForBackend(): PredictionSettings {
  return { ...sharedSettings }
}

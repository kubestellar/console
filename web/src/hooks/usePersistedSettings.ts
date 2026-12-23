import { useState, useEffect, useRef, useCallback } from 'react'
import { useAuth } from '../lib/auth'
import type { AllSettings } from '../lib/settingsTypes'
import {
  collectFromLocalStorage,
  restoreToLocalStorage,
  isLocalStorageEmpty,
  hasNotificationConfig,
  SETTINGS_CHANGED_EVENT } from '../lib/settingsSync'
import { LOCAL_AGENT_HTTP_URL } from '../lib/constants'
import { agentFetch } from './mcp/shared'
import { FETCH_DEFAULT_TIMEOUT_MS, FETCH_EXTERNAL_TIMEOUT_MS, isLocalAgentSuppressed } from '../lib/constants/network'
import { isNetlifyDeployment } from '../lib/demoMode'
import { safeRevokeObjectURL } from '../lib/download'
import { STORAGE_KEY_PENDING_SETTINGS_SYNC } from '../lib/constants/storage'
import { safeGet, safeRemove, safeSet } from '../lib/safeLocalStorage'

const DEBOUNCE_MS = 1000
const RETRY_DELAY_MS = 3000

function hasPendingSettingsSync(): boolean {
  return safeGet(STORAGE_KEY_PENDING_SETTINGS_SYNC) === 'true'
}

function markPendingSettingsSync(): void {
  safeSet(STORAGE_KEY_PENDING_SETTINGS_SYNC, 'true')
}

function clearPendingSettingsSync(): void {
  safeRemove(STORAGE_KEY_PENDING_SETTINGS_SYNC)
}

export type SyncStatus = 'idle' | 'saving' | 'saved' | 'error' | 'offline'

/** Fetch helper that routes settings calls to the local kc-agent (saves to ~/.kc/settings.json).
 * Uses a generous timeout because the agent's HTTP/1.1 connection pool (6 per origin)
 * can be saturated by concurrent cluster health/data requests during page transitions. */
async function settingsFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await agentFetch(`${LOCAL_AGENT_HTTP_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest', // #10000 CSRF defence-in-depth
      ...options?.headers },
    signal: options?.signal ?? AbortSignal.timeout(FETCH_EXTERNAL_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  // Use .catch() on .json() to prevent Firefox from firing unhandledrejection
  // before the caller's try/catch processes the rejection (microtask timing issue).
  return response.json().catch(() => { throw new Error('Invalid JSON response') })
}

/**
 * Central hook for persisting settings to ~/.kc/settings.json via the local kc-agent.
 *
 * Settings are saved on the user's machine (not the cluster) by routing
 * all settings requests to the kc-agent at 127.0.0.1:8585.
 *
 * On mount:
 * - Fetches settings from the local agent
 * - If localStorage is empty (cache cleared), restores from the local settings file
 * - If localStorage has data but agent settings are empty, syncs localStorage → agent
 *
 * On settings change:
 * - Listens for SETTINGS_CHANGED_EVENT from individual hooks
 * - Debounced PUT to agent (1 second)
 */
export function usePersistedSettings() {
  const { isAuthenticated } = useAuth()
  const [loaded, setLoaded] = useState(false)
  const [restoredFromFile, setRestoredFromFile] = useState(false)
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle')
  const [lastSaved, setLastSaved] = useState<Date | null>(null)
  const filePath = '~/.kc/settings.json'
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)

  // Save current localStorage state to backend (debounced, with retry)
  const saveToBackend = useCallback(() => {
    // Suppressed agent => LOCAL_AGENT_HTTP_URL is empty and the PUT would hit the app origin (405)
    if (isLocalAgentSuppressed()) {
      setSyncStatus('offline')
      return
    }
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current)
    }
    markPendingSettingsSync()
    setSyncStatus('saving')
    debounceTimer.current = setTimeout(async () => {
      try {
        const current = collectFromLocalStorage()
        // Retry once after a delay — transient failures are common during page
        // transitions when the agent's connection pool is saturated.
        let lastError: unknown
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            await settingsFetch('/settings', {
              method: 'PUT',
              body: JSON.stringify(current) })
            clearPendingSettingsSync()
            if (mountedRef.current) {
              setSyncStatus('saved')
              setLastSaved(new Date())
            }
            return
          } catch (err) {
            lastError = err
            if (attempt === 0) {
              await new Promise(r => setTimeout(r, RETRY_DELAY_MS))
            }
          }
        }
        if (mountedRef.current) {
          // Network/connection errors mean the agent is offline — show 'offline'
          // rather than 'error' to stay consistent with the initial load behaviour.
          const isNetworkError = lastError instanceof TypeError
          setSyncStatus(isNetworkError ? 'offline' : 'error')
        }
        console.debug('[settings] failed to persist to local agent')
      } catch {
        // Unexpected error — set error state so UI shows sync failed
        if (mountedRef.current) {
          setSyncStatus('error')
        }
      }
    }, DEBOUNCE_MS)
  }, [])

  // Export settings as encrypted backup file
  const exportSettings = async () => {
    if (isLocalAgentSuppressed()) {
      throw new Error('Local agent unavailable')
    }
    try {
      const response = await agentFetch(`${LOCAL_AGENT_HTTP_URL}/settings/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(FETCH_DEFAULT_TIMEOUT_MS) })
      if (!response.ok) throw new Error('Export failed')
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'kc-settings-backup.json'
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      safeRevokeObjectURL(url)
    } catch (err: unknown) {
      console.error('[settings] export failed:', err)
      throw err
    }
  }

  // Import settings from a backup file
  const importSettings = async (file: File) => {
    if (isLocalAgentSuppressed()) {
      throw new Error('Local agent unavailable')
    }
    try {
      const text = await file.text()
      await settingsFetch('/settings/import', {
        method: 'PUT',
        body: text,
        signal: AbortSignal.timeout(FETCH_DEFAULT_TIMEOUT_MS) })
      // Reload settings from backend after import
      const data = await settingsFetch<AllSettings>('/settings')
      if (data) {
        restoreToLocalStorage(data)
      }
      if (mountedRef.current) {
        setSyncStatus('saved')
        setLastSaved(new Date())
      }
    } catch (err: unknown) {
      console.error('[settings] import failed:', err)
      throw err
    }
  }

  // Initial load from backend — re-runs when auth state changes
  useEffect(() => {
    mountedRef.current = true

    // Evaluated at run time: suppression can be enabled after module load
    const agentUnavailable = isNetlifyDeployment || isLocalAgentSuppressed()
    if (!isAuthenticated || agentUnavailable) {
      // Not logged in yet, on Netlify, or agent suppressed (no local agent) — skip agent sync
      setSyncStatus(agentUnavailable ? 'offline' : 'idle')
      setLoaded(true)
      return () => { mountedRef.current = false }
    }

    async function loadSettings() {
      try {
        const data = await settingsFetch<AllSettings>('/settings')
        if (!mountedRef.current) return

        // Determine whether the backend file has meaningful content
        const backendHasData = data && (
          data.theme || data.aiMode || data.hasFeedbackToken ||
          Object.keys(data.apiKeys || {}).length > 0 ||
          hasNotificationConfig(data.notifications))

        const hasPendingLocalChanges = hasPendingSettingsSync() && !isLocalStorageEmpty()
        let scheduledSave = false

        if (hasPendingLocalChanges) {
          // Preserve fresher local changes made just before a navigation/reload.
          saveToBackend()
          scheduledSave = true
        } else if (isLocalStorageEmpty() && backendHasData) {
          // Cache was cleared — restore from backend file
          restoreToLocalStorage(data)
          setRestoredFromFile(true)
        } else if (backendHasData) {
          // Both sides have data — backend is authoritative (#5426).
          // Merge: backend wins for any key it has, then push the merged
          // result back so the two stay in sync.
          restoreToLocalStorage(data)
          saveToBackend()
          scheduledSave = true
        } else {
          // Backend is empty but localStorage has data — seed the backend
          saveToBackend()
          scheduledSave = true
        }
        if (!scheduledSave) {
          setSyncStatus('saved')
        }
      } catch {
        // Agent unavailable — localStorage is sole source
        setSyncStatus('offline')
        console.debug('[settings] local agent unavailable, using localStorage only')
      } finally {
        if (mountedRef.current) {
          setLoaded(true)
        }
      }
    }

    loadSettings()

    return () => {
      mountedRef.current = false
      if (debounceTimer.current) {
        clearTimeout(debounceTimer.current)
      }
    }
  }, [isAuthenticated, saveToBackend])

  // Listen for settings changes from individual hooks
  useEffect(() => {
    if (!isAuthenticated || isNetlifyDeployment || isLocalAgentSuppressed()) return
    const handleChange = () => {
      saveToBackend()
    }
    window.addEventListener(SETTINGS_CHANGED_EVENT, handleChange)
    return () => {
      window.removeEventListener(SETTINGS_CHANGED_EVENT, handleChange)
    }
  }, [isAuthenticated, saveToBackend])

  return {
    loaded,
    restoredFromFile,
    syncStatus,
    lastSaved,
    filePath,
    exportSettings,
    importSettings }
}

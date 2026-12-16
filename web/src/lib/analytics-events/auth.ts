import { emitError, send, setAnalyticsUserProperties } from '../analytics-core'
import { getDeploymentType } from '../analytics-session'
import { isDemoMode } from '../demoMode'

// ── Auth ───────────────────────────────────────────────────────

export function emitLogin(method: string) {
  send('login', { method })
}

export function emitLogout() {
  send('ksc_logout')
}

export function emitSessionExpired() {
  send('ksc_session_expired')
}

export function emitGitHubConnected() {
  send('ksc_github_connected')
}

export function emitGitHubTokenConfigured() {
  send('ksc_github_token_configured')
}

export function emitGitHubTokenRemoved() {
  send('ksc_github_token_removed')
}

export function emitApiProviderConnected(provider: string) {
  send('ksc_api_provider_connected', { provider })
}

export function emitDemoModeToggled(enabled: boolean) {
  send('ksc_demo_mode_toggled', { enabled: String(enabled) })
  setAnalyticsUserProperties({ demo_mode: String(enabled) })
}

// ── Auth / Connection Failure Detection ─────────────────────────────

export function emitAgentTokenFailure(reason: string) {
  emitError('agent_token_failure', reason.slice(0, 100))
}

export function emitWsAuthMissing(url: string) {
  emitError('ws_auth_missing', url.replace(/^wss?:\/\/[^/]+/, '').slice(0, 100))
}

export function emitSseAuthFailure(url: string) {
  emitError('sse_auth_failure', url.replace(/^https?:\/\/[^/]+/, '').slice(0, 100))
}

export function emitSessionRefreshFailure(reason: string) {
  emitError('session_refresh_failure', reason.slice(0, 100))
}

// ── Session Context ─────────────────────────────────────────────────

const SESSION_START_KEY = '_ksc_session_start_sent'
const DEV_SESSION_KEY = 'ksc-dev-session-sent'

export function emitSessionContext(installMethod: string, updateChannel: string) {
  setAnalyticsUserProperties({
    install_method: installMethod,
    update_channel: updateChannel,
  })

  // #25968: guarded sentinel read (a denied store reads as "not sent
  // yet"); the write stays on the send path below.
  let alreadySent = false
  try {
    alreadySent = Boolean(sessionStorage.getItem(SESSION_START_KEY))
  } catch {
    alreadySent = false
  }
  if (alreadySent) return

  try {
    sessionStorage.setItem(SESSION_START_KEY, '1')
  } catch {
    // best-effort dedup marker only
  }
  send('ksc_session_start', {
    install_method: installMethod,
    update_channel: updateChannel,
  })
}

export function emitDeveloperSession() {
  // #25968: the sentinel reads are guarded reads (a denied store reads as
  // "not sent yet"); the sentinel write stays on the send path so the
  // existing ordering contract (no write unless the event fires) holds.
  let alreadySent = false
  try {
    alreadySent = Boolean(localStorage.getItem(DEV_SESSION_KEY))
  } catch {
    alreadySent = false
  }
  if (alreadySent) return
  const dep = getDeploymentType()
  if (dep !== 'localhost') return
  let demoToken: string | null = null
  try {
    demoToken = localStorage.getItem('ksc-token')
  } catch {
    demoToken = null
  }
  if (isDemoMode() && !demoToken) return
  try {
    localStorage.setItem(DEV_SESSION_KEY, '1')
  } catch {
    // best-effort dedup marker only
  }
  send('ksc_developer_session', { deployment_type: dep })
}

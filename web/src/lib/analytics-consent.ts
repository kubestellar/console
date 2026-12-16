import { STORAGE_KEY_ANALYTICS_OPT_OUT } from './constants'
import { CID_KEY, isOptedOut, LAST_KEY, SC_KEY, SID_KEY, stopEngagementTracking } from './analytics-session'
import { send } from './analytics-dispatch'
import { safeSet, safeRemove } from './safeLocalStorage'

export function setAnalyticsOptOut(optOut: boolean) {
  if (optOut) {
    send('ksc_analytics_opted_out', {})
  } else {
    send('ksc_analytics_opted_in', {})
  }
  safeSet(STORAGE_KEY_ANALYTICS_OPT_OUT, String(optOut))
  window.dispatchEvent(new CustomEvent('kubestellar-settings-changed'))
  if (optOut) {
    stopEngagementTracking()
    document.cookie.split(';').forEach(cookie => {
      const name = cookie.split('=')[0].trim()
      if (name.startsWith('_ga') || name.startsWith('_ksc')) {
        document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`
      }
    })
    // #25968: the setItem arm was guarded by #25913; the removeItem arm
    // stayed bare (the Auto-QA scan never matched removeItem - see #25967).
    safeRemove(CID_KEY)
    safeRemove(SID_KEY)
    safeRemove(SC_KEY)
    safeRemove(LAST_KEY)
  }
}

export function isAnalyticsOptedOut(): boolean {
  return isOptedOut()
}

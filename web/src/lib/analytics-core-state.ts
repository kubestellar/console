import type { PendingRecoveryEvent } from './analytics-types'

export const DEFAULT_PROXY_MEASUREMENT_ID = 'G-0000000000'
export const DEFAULT_GTAG_MEASUREMENT_ID = 'G-PXWNVQ8D1T'
export const DEFAULT_UMAMI_WEBSITE_ID = '07111027-162f-4e37-a0bb-067b9d08b88a'

export const INTERACTION_GATE_EVENTS = ['mousedown', 'keydown', 'scroll', 'touchstart', 'click'] as const

export let measurementId = ''
export let pageId = ''
export let userProperties: Record<string, string> = {}
export let userId = ''
export let initialized = false
export let userHasInteracted = false
export let analyticsScriptsLoaded = false
export let pendingRecoveryEvent: PendingRecoveryEvent | null = null
export let sessionEngaged = false
export let gtagMeasurementId = DEFAULT_GTAG_MEASUREMENT_ID
export let umamiWebsiteId = DEFAULT_UMAMI_WEBSITE_ID
export let realMeasurementId = ''

/**
 * Listeners waiting for userHasInteracted to flip true. Events that fire
 * before the first interaction (mount-time load events like
 * ksc_dashboard_loaded) are dropped by send()'s interaction gate with no
 * re-fire later; a component that needs such an event to survive a direct
 * landing subscribes here and emits from the callback. runInteractionListeners
 * is called by onFirstInteraction right after the gate opens.
 */
let interactionListeners: Array<() => void> = []

export function subscribeToInteraction(listener: () => void): () => void {
  if (userHasInteracted) {
    listener()
    return () => {}
  }
  interactionListeners.push(listener)
  return () => {
    interactionListeners = interactionListeners.filter(remaining => remaining !== listener)
  }
}

export function runInteractionListeners() {
  const listeners = interactionListeners
  interactionListeners = []
  for (const listener of listeners) {
    try {
      listener()
    } catch {
      // A listener failure must never break the interaction gate flow
    }
  }
}

export function setMeasurementId(nextMeasurementId: string) {
  measurementId = nextMeasurementId
}

export function setPageId(nextPageId: string) {
  pageId = nextPageId
}

export function replaceUserProperties(nextUserProperties: Record<string, string>) {
  userProperties = nextUserProperties
}

export function mergeUserProperties(props: Record<string, string>) {
  userProperties = { ...userProperties, ...props }
}

export function setUserId(nextUserId: string) {
  userId = nextUserId
}

export function setInitialized(nextInitialized: boolean) {
  initialized = nextInitialized
}

export function setUserHasInteracted(nextUserHasInteracted: boolean) {
  userHasInteracted = nextUserHasInteracted
}

export function setAnalyticsScriptsLoaded(nextAnalyticsScriptsLoaded: boolean) {
  analyticsScriptsLoaded = nextAnalyticsScriptsLoaded
}

export function setPendingRecoveryEvent(event: PendingRecoveryEvent | null) {
  pendingRecoveryEvent = event
}

export function consumePendingRecoveryEvent(): PendingRecoveryEvent | null {
  const event = pendingRecoveryEvent
  pendingRecoveryEvent = null
  return event
}

export function setSessionEngaged(nextSessionEngaged: boolean) {
  sessionEngaged = nextSessionEngaged
}

export function setGtagMeasurementId(nextGtagMeasurementId: string) {
  gtagMeasurementId = nextGtagMeasurementId
}

export function setUmamiWebsiteId(nextUmamiWebsiteId: string) {
  umamiWebsiteId = nextUmamiWebsiteId
}

export function setRealMeasurementId(nextRealMeasurementId: string) {
  realMeasurementId = nextRealMeasurementId
}

export function resetAnalyticsCoreState() {
  measurementId = ''
  pageId = ''
  userProperties = {}
  userId = ''
  initialized = false
  userHasInteracted = false
  interactionListeners = []
  analyticsScriptsLoaded = false
  pendingRecoveryEvent = null
  sessionEngaged = false
  gtagMeasurementId = DEFAULT_GTAG_MEASUREMENT_ID
  umamiWebsiteId = DEFAULT_UMAMI_WEBSITE_ID
  realMeasurementId = ''
}

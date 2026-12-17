// ============================================================================
// Centralized Status Color System
//
// All cards MUST use these functions instead of defining inline color mappings.
// See component-criteria.md for usage guidelines.
// ============================================================================

/**
 * Severity levels for status-based coloring
 */
export type StatusSeverity = 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'muted'

/**
 * Complete color set for a status severity level.
 * All values are Tailwind CSS class strings.
 */
export interface StatusColorSet {
  /** Text color — e.g., 'text-green-400' */
  text: string
  /** Background color — e.g., 'bg-green-500/20' */
  bg: string
  /** Border color — e.g., 'border-green-500/20' */
  border: string
  /** Icon background — e.g., 'bg-green-500/10' */
  iconBg: string
  /** Solid bar/progress color — e.g., 'bg-green-500' */
  barColor: string
}

/**
 * Canonical status colors for each severity level.
 * Uses /20 opacity for badges and backgrounds, /10 for subtle icon backgrounds.
 */
export const STATUS_COLORS: Record<StatusSeverity, StatusColorSet> = {
  success: {
    text: 'text-green-400',
    bg: 'bg-green-500/20',
    border: 'border-green-500/20',
    iconBg: 'bg-green-500/10',
    barColor: 'bg-green-500',
  },
  warning: {
    text: 'text-yellow-400',
    bg: 'bg-yellow-500/20',
    border: 'border-yellow-500/20',
    iconBg: 'bg-yellow-500/10',
    barColor: 'bg-yellow-500',
  },
  error: {
    text: 'text-red-400',
    bg: 'bg-red-500/20',
    border: 'border-red-500/20',
    iconBg: 'bg-red-500/10',
    barColor: 'bg-red-500',
  },
  info: {
    text: 'text-blue-400',
    bg: 'bg-blue-500/20',
    border: 'border-blue-500/20',
    iconBg: 'bg-blue-500/10',
    barColor: 'bg-blue-500',
  },
  neutral: {
    text: 'text-muted-foreground',
    bg: 'bg-secondary',
    border: 'border-border',
    iconBg: 'bg-secondary/50',
    barColor: 'bg-secondary',
  },
  muted: {
    text: 'text-gray-400',
    bg: 'bg-gray-500/20',
    border: 'border-gray-500/20',
    iconBg: 'bg-gray-500/10',
    barColor: 'bg-gray-500',
  },
}

// Keywords mapped to severity levels (lowercase, checked with includes).
// The first match wins. Negated words such as 'notready' contain a success
// keyword, so they must come before the success entry.
const SEVERITY_KEYWORDS: Array<[string[], StatusSeverity]> = [
  // Error — check first (most specific)
  [['crashloop', 'oomkill', 'oom', 'failed', 'error', 'crash', 'evict', 'unhealthy', 'unavailable', 'replicafailure', 'backoff', 'imagepull', 'errimagepull'], 'error'],
  [['notready', 'unready', 'nothealthy', 'notavailable', 'noncompliant', 'notcompliant'], 'error'],
  // Warning
  [['pending', 'waiting', 'creating', 'progressing', 'terminating', 'unknown', 'offline', 'unreachable', 'degraded', 'stale'], 'warning'],
  [['notrunning', 'unbound', 'notbound', 'notsynced', 'incomplete', 'notcomplete', 'unresolved', 'notresolved'], 'warning'],
  // Neutral — switched off or not there, which is not a fault
  [['inactive', 'notactive', 'notinstalled', 'uninstalled', 'notdeployed', 'undeployed'], 'neutral'],
  // Success
  [['running', 'healthy', 'ready', 'active', 'deployed', 'succeeded', 'bound', 'available', 'synced', 'compliant', 'passing', 'resolved', 'installed', 'complete'], 'success'],
  // Info
  [['info', 'normal', 'scheduled', 'pulled', 'created', 'started'], 'info'],
]

/** Joins a separated "not" or "non" to the next word: 'not-ready' => 'notready' */
const NEGATION_SEPARATOR = /(^|[^a-z])(not|non)[-_\s]+/g

/**
 * Map a Kubernetes status string to a severity level.
 * Uses fuzzy matching — checks if the lowercase status contains any known keywords.
 *
 * @example
 * getStatusSeverity('CrashLoopBackOff') // => 'error'
 * getStatusSeverity('Running')          // => 'success'
 * getStatusSeverity('NotReady')         // => 'error'
 * getStatusSeverity('Pending')          // => 'warning'
 * getStatusSeverity('custom-thing')     // => 'neutral'
 */
export function getStatusSeverity(status: string | undefined | null): StatusSeverity {
  if (!status) return 'neutral'
  const lower = status.toLowerCase().replace(NEGATION_SEPARATOR, '$1$2')
  for (const [keywords, severity] of SEVERITY_KEYWORDS) {
    if (keywords.some((kw) => lower.includes(kw))) {
      return severity
    }
  }
  return 'neutral'
}

/**
 * Get the full color set for a Kubernetes status string.
 * Convenience wrapper combining getStatusSeverity + STATUS_COLORS lookup.
 *
 * @example
 * const colors = getStatusColors('CrashLoopBackOff')
 * // colors.text => 'text-red-400'
 * // colors.bg   => 'bg-red-500/20'
 */
export function getStatusColors(status: string | undefined | null): StatusColorSet {
  return STATUS_COLORS[getStatusSeverity(status)]
}

/**
 * Get the full color set for a known severity level.
 *
 * @example
 * const colors = getSeverityColors('success')
 */
export function getSeverityColors(severity: StatusSeverity): StatusColorSet {
  return STATUS_COLORS[severity]
}

// ---------------------------------------------------------------------------
// Health Badge Constants
//
// Shared CSS class strings for the healthy/unhealthy badge used across
// status cards (OTel, Rook, TiKV, CloudEvents, Containerd, Vitess, Dragonfly).
// ---------------------------------------------------------------------------

/** CSS classes for a "Healthy" badge (green background + text) */
export const HEALTH_BADGE_HEALTHY = 'bg-green-500/15 text-green-400'

/** CSS classes for an "Unhealthy / Warning" badge (yellow background + text) */
export const HEALTH_BADGE_UNHEALTHY = 'bg-yellow-500/15 text-yellow-400'

/**
 * Return the appropriate health badge CSS classes based on a boolean health flag.
 *
 * @example
 * <div className={cn('flex items-center gap-2', getHealthBadgeClasses(isHealthy))}>
 */
export function getHealthBadgeClasses(isHealthy: boolean): string {
  return isHealthy ? HEALTH_BADGE_HEALTHY : HEALTH_BADGE_UNHEALTHY
}

// ---------------------------------------------------------------------------
// Usage Percentage Color Thresholds
//
// Shared text-color mapping for a usage/capacity percentage, used across
// storage and infrastructure status cards (Longhorn, Rook, TiKV, etc.).
// ---------------------------------------------------------------------------

/** Default "warning" threshold (percent) for usage-based coloring. */
export const DEFAULT_USAGE_PCT_WARN = 70

/** Default "alert" threshold (percent) for usage-based coloring. */
export const DEFAULT_USAGE_PCT_ALERT = 85

export interface UsageColorThresholds {
  /** Percent at or above which the "warning" (yellow) color applies. */
  warn?: number
  /** Percent at or above which the "alert" (red) color applies. */
  alert?: number
}

/**
 * Get the Tailwind text-color class for a usage percentage, based on
 * warn/alert thresholds (defaults: warn=70, alert=85).
 *
 * @example
 * getUsageColor(90) // => 'text-red-400'
 * getUsageColor(75) // => 'text-yellow-400'
 * getUsageColor(30) // => 'text-green-400'
 */
export function getUsageColor(pct: number, thresholds: UsageColorThresholds = {}): string {
  const { warn = DEFAULT_USAGE_PCT_WARN, alert = DEFAULT_USAGE_PCT_ALERT } = thresholds
  if (pct >= alert) return 'text-red-400'
  if (pct >= warn) return 'text-yellow-400'
  return 'text-green-400'
}

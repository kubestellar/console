import { describe, it, expect } from 'vitest'
import {
  STATUS_COLORS,
  getStatusSeverity,
  getStatusColors,
  getSeverityColors,
  HEALTH_BADGE_HEALTHY,
  HEALTH_BADGE_UNHEALTHY,
  getHealthBadgeClasses,
} from '../statusColors'
import type { StatusSeverity } from '../statusColors'

describe('STATUS_COLORS', () => {
  const ALL_SEVERITIES: StatusSeverity[] = ['success', 'warning', 'error', 'info', 'neutral', 'muted']

  it('has complete color sets for all severities', () => {
    for (const sev of ALL_SEVERITIES) {
      expect(STATUS_COLORS[sev].text).toBeTruthy()
      expect(STATUS_COLORS[sev].bg).toBeTruthy()
      expect(STATUS_COLORS[sev].border).toBeTruthy()
      expect(STATUS_COLORS[sev].iconBg).toBeTruthy()
      expect(STATUS_COLORS[sev].barColor).toBeTruthy()
    }
  })
})

describe('getStatusSeverity', () => {
  it('returns neutral for null/undefined/empty', () => {
    expect(getStatusSeverity(null)).toBe('neutral')
    expect(getStatusSeverity(undefined)).toBe('neutral')
    expect(getStatusSeverity('')).toBe('neutral')
  })

  it('detects error statuses', () => {
    expect(getStatusSeverity('CrashLoopBackOff')).toBe('error')
    expect(getStatusSeverity('Failed')).toBe('error')
    expect(getStatusSeverity('OOMKilled')).toBe('error')
    expect(getStatusSeverity('ImagePullBackOff')).toBe('error')
    expect(getStatusSeverity('ErrImagePull')).toBe('error')
    expect(getStatusSeverity('Unhealthy')).toBe('error')
  })

  it('detects warning statuses', () => {
    expect(getStatusSeverity('Pending')).toBe('warning')
    expect(getStatusSeverity('Terminating')).toBe('warning')
    expect(getStatusSeverity('Unknown')).toBe('warning')
    expect(getStatusSeverity('Degraded')).toBe('warning')
  })

  it('detects success statuses', () => {
    expect(getStatusSeverity('Running')).toBe('success')
    expect(getStatusSeverity('Healthy')).toBe('success')
    expect(getStatusSeverity('Ready')).toBe('success')
    expect(getStatusSeverity('Active')).toBe('success')
    expect(getStatusSeverity('Deployed')).toBe('success')
    expect(getStatusSeverity('Succeeded')).toBe('success')
    expect(getStatusSeverity('Bound')).toBe('success')
    expect(getStatusSeverity('Synced')).toBe('success')
  })

  it('detects info statuses', () => {
    expect(getStatusSeverity('Normal')).toBe('info')
    expect(getStatusSeverity('Scheduled')).toBe('info')
    expect(getStatusSeverity('Created')).toBe('info')
  })

  it('returns neutral for unknown statuses', () => {
    expect(getStatusSeverity('SomethingWeird')).toBe('neutral')
  })

  it.each([
    ['NotReady', 'error'],
    ['Not Ready', 'error'],
    ['not-ready', 'error'],
    ['not_ready', 'error'],
    ['unready', 'error'],
    ['Not Available', 'error'],
    ['Non-Compliant', 'error'],
    ['not running', 'warning'],
    ['Unbound', 'warning'],
    ['not-bound', 'warning'],
    ['Incomplete', 'warning'],
    ['Unresolved', 'warning'],
    ['Inactive', 'neutral'],
    ['NotInstalled', 'neutral'],
    ['not-installed', 'neutral'],
    ['Uninstalled', 'neutral'],
  ])('does not treat the negated status %s as success', (status, severity) => {
    expect(getStatusSeverity(status)).toBe(severity)
  })

  it('still detects success when the status only has other words around it', () => {
    expect(getStatusSeverity('Ready,SchedulingDisabled')).toBe('success')
    expect(getStatusSeverity('interactive')).toBe('success')
  })

  it('is case insensitive', () => {
    expect(getStatusSeverity('RUNNING')).toBe('success')
    expect(getStatusSeverity('failed')).toBe('error')
  })
})

describe('getStatusColors', () => {
  it('returns color set for a status string', () => {
    const colors = getStatusColors('Running')
    expect(colors).toBe(STATUS_COLORS.success)
  })

  it('returns neutral for null', () => {
    const colors = getStatusColors(null)
    expect(colors).toBe(STATUS_COLORS.neutral)
  })
})

describe('getSeverityColors', () => {
  it('returns correct color set for each severity', () => {
    expect(getSeverityColors('success')).toBe(STATUS_COLORS.success)
    expect(getSeverityColors('error')).toBe(STATUS_COLORS.error)
    expect(getSeverityColors('warning')).toBe(STATUS_COLORS.warning)
    expect(getSeverityColors('info')).toBe(STATUS_COLORS.info)
    expect(getSeverityColors('neutral')).toBe(STATUS_COLORS.neutral)
    expect(getSeverityColors('muted')).toBe(STATUS_COLORS.muted)
  })
})

describe('HEALTH_BADGE_HEALTHY', () => {
  it('contains green background and text classes', () => {
    expect(HEALTH_BADGE_HEALTHY).toBe('bg-green-500/15 text-green-400')
  })
})

describe('HEALTH_BADGE_UNHEALTHY', () => {
  it('contains yellow background and text classes', () => {
    expect(HEALTH_BADGE_UNHEALTHY).toBe('bg-yellow-500/15 text-yellow-400')
  })
})

describe('getHealthBadgeClasses', () => {
  it('returns healthy classes when isHealthy is true', () => {
    expect(getHealthBadgeClasses(true)).toBe(HEALTH_BADGE_HEALTHY)
  })

  it('returns unhealthy classes when isHealthy is false', () => {
    expect(getHealthBadgeClasses(false)).toBe(HEALTH_BADGE_UNHEALTHY)
  })
})

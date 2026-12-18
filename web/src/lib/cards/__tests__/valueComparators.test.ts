import { describe, expect, it } from 'vitest'
import { compareDurations, compareVersions, parseDurationSeconds } from '../valueComparators'

describe('valueComparators', () => {
  it('converts ages and durations to seconds', () => {
    expect(parseDurationSeconds('30s')).toBe(30)
    expect(parseDurationSeconds('1h 5m')).toBe(3900)
    expect(parseDurationSeconds('2d')).toBe(172800)
    expect(parseDurationSeconds('-')).toBe(0)
    expect(parseDurationSeconds(undefined)).toBe(0)
  })

  it('sorts durations by length', () => {
    expect(['10d', '2d', '45m', '1h 5m', '3h'].sort(compareDurations)).toEqual(['45m', '1h 5m', '3h', '2d', '10d'])
  })

  it('sorts versions by number', () => {
    expect(['v1.30.2', 'v1.9.0', 'v1.30.10', 'v1.10.0'].sort(compareVersions)).toEqual(['v1.9.0', 'v1.10.0', 'v1.30.2', 'v1.30.10'])
  })
})

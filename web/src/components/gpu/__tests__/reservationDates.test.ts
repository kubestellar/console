import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { GPUReservation } from '../../../hooks/useGPUReservations'
import { todayDateInputValue, toRFC3339StartDate } from '../ReservationFormModal.utils'
import { useGPUCalendarState } from '../useGPUCalendarState'

describe('GPU reservation dates', () => {
  beforeEach(() => {
    vi.stubEnv('TZ', 'America/New_York')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime('2026-07-15T02:00:00Z') // 14 July, 22:00 in New York
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  it('uses the local day as today', () => {
    expect(todayDateInputValue()).toBe('2026-07-14')
  })

  it('uses the offset of the chosen date, not the one of today', () => {
    expect(toRFC3339StartDate('2026-07-20')).toBe('2026-07-20T00:00:00-04:00')
    expect(toRFC3339StartDate('2026-12-01')).toBe('2026-12-01T00:00:00-05:00')
  })

  const reserve = (start_date: string, duration_hours: number) => {
    const reservations = [{ id: 'r1', start_date, duration_hours, gpu_count: 4 } as GPUReservation]
    const { result } = renderHook(() => useGPUCalendarState(reservations))
    const bars = result.current.calendarWeeks.flatMap(week => week.bars)
    const days = Array.from({ length: 31 }, (_, i) => i + 1).filter(day => result.current.getGPUCountForDay(day) > 0)
    return { days, barDays: bars.reduce((sum, bar) => sum + bar.spanCols, 0) }
  }

  it.each([
    ['a whole day', '2026-07-20T00:00:00-04:00', 24, [20]],
    ['two whole days', '2026-07-20T00:00:00-04:00', 48, [20, 21]],
    ['a few hours across midnight', '2026-07-20T22:00:00-04:00', 4, [20, 21]],
    ['a few hours until midnight', '2026-07-20T22:00:00-04:00', 2, [20]],
  ])('shows %s on the days it covers', (_name, start, hours, expected) => {
    const { days, barDays } = reserve(start, hours)
    expect(days).toEqual(expected)
    expect(barDays).toBe(expected.length)
  })

  it('does not carry a reservation for the last day of a month into the next month', () => {
    const reservations = [{ id: 'r1', start_date: '2026-07-31T00:00:00-04:00', duration_hours: 24, gpu_count: 4 } as GPUReservation]
    const { result } = renderHook(() => useGPUCalendarState(reservations))
    act(() => result.current.nextMonth())
    expect(result.current.calendarWeeks.flatMap(week => week.bars)).toEqual([])
  })
})

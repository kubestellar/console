import { useMemo } from 'react'
import { MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE } from '../../lib/constants/time'

export type TrendTimeRange = '15m' | '1h' | '6h' | '24h'

const TIME_RANGE_MS: Record<TrendTimeRange, number> = {
  '15m': 15 * MS_PER_MINUTE,
  '1h': MS_PER_HOUR,
  '6h': 6 * MS_PER_HOUR,
  '24h': MS_PER_DAY,
}

/** Upper bound on stored points, so that a busy fleet cannot grow the history forever. */
const MAX_HISTORY_POINTS = 500

export interface TrendPoint {
  /** Axis label */
  time: string
  /** Epoch milliseconds */
  timestamp: number
}

export function trendPointTime(timestamp: number): TrendPoint {
  return { timestamp, time: new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }
}

/** Adds a point and drops those older than the longest time range. */
export function appendTrendPoint<T extends TrendPoint>(history: T[], point: T): T[] {
  const oldest = point.timestamp - TIME_RANGE_MS['24h']
  return [...history.filter(p => p.timestamp >= oldest), point].slice(-MAX_HISTORY_POINTS)
}

/**
 * The points inside the selected time range. A point is stored only when a value
 * changes, so the values at the start of the range and now are filled in from the
 * last change before them.
 */
export function trendPointsInRange<T extends TrendPoint>(history: T[], range: TrendTimeRange, now: number): T[] {
  if (history.length === 0) return []
  const start = now - TIME_RANGE_MS[range]
  const visible = history.filter(p => p.timestamp >= start)

  const lastBefore = history.filter(p => p.timestamp < start).pop()
  if (lastBefore) visible.unshift({ ...lastBefore, ...trendPointTime(start) })

  const last = visible[visible.length - 1]
  if (now - last.timestamp >= MS_PER_MINUTE) visible.push({ ...last, ...trendPointTime(now) })
  return visible
}

/** `trendPointsInRange` up to the current minute, so the chart is not redrawn on every render. */
export function useTrendPointsInRange<T extends TrendPoint>(history: T[], range: TrendTimeRange): T[] {
  const currentMinute = Math.floor(Date.now() / MS_PER_MINUTE) * MS_PER_MINUTE
  return useMemo(() => trendPointsInRange(history, range, currentMinute), [history, range, currentMinute])
}

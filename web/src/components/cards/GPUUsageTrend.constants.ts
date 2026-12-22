import { MS_PER_MINUTE } from '../../lib/constants/time'
import type { TrendPoint, TrendTimeRange } from './trendHistory'

/**
 * Maximum age of a metrics-history snapshot we're willing to use as a
 * fallback when the live GPU-nodes fetch returns empty. Snapshots older than
 * this are treated as stale and skipped (the card will render its empty
 * state instead of showing days-old inventory). 30 minutes matches the
 * `MAX_AGE_MS` used by this card's own on-screen chart history so the two
 * windows stay consistent.
 */
export const GPU_SNAPSHOT_STALENESS_MS = 30 * MS_PER_MINUTE // 30 min

/**
 * Bucket size for the staleness-tick that forces the fallback memo to
 * re-evaluate as time passes. Without this, a snapshot accepted as fresh
 * can remain displayed indefinitely because the memo's deps never change.
 * Rounding `Date.now()` to this bucket means the memo only recomputes when
 * the bucket boundary crosses — roughly once per minute — which is plenty
 * of precision for a 30-minute staleness window.
 */
export const STALENESS_TICK_MS = 60_000

export interface GPUDataPoint extends TrendPoint {
  available: number
  allocated: number
  free: number
}

// Shape we pass through the card's filter/aggregation pipeline. This matches
// the live GPUNode shape for the fields we actually use (cluster, gpuType,
// gpuCount, gpuAllocated). We normalize here so we can transparently fall
// back to a recent metrics-history snapshot whose field name is `gpuTotal`
// instead of `gpuCount` — see snapshot fallback in useEffectiveGPUNodes.
export interface EffectiveGPUNode {
  name: string
  cluster: string
  gpuType?: string
  gpuCount: number
  gpuAllocated: number
}

export type TimeRange = TrendTimeRange

export const TIME_RANGE_OPTIONS: { value: TimeRange; label: string }[] = [
  { value: '15m', label: '15 min' },
  { value: '1h', label: '1 hour' },
  { value: '6h', label: '6 hours' },
  { value: '24h', label: '24 hours' },
]

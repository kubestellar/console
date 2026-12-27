/**
 * Shared Kubernetes utility functions used across multiple card helpers.
 */

/** Minimal pod shape accepted by {@link isPodHealthy}. */
export interface PodHealthInfo {
  status?: string
  ready?: string
}

/**
 * Parse a Kubernetes "ready/total" string (e.g. "2/3") into numeric parts.
 * Returns `{ ready: 0, total: 0 }` for missing or malformed input.
 */
export function parseReadyCount(ready?: string): { ready: number; total: number } {
  const [readyPart, totalPart] = String(ready ?? '').split('/')
  const readyCount = Number.parseInt(readyPart, 10)
  const totalCount = Number.parseInt(totalPart, 10)
  return {
    ready: Number.isFinite(readyCount) ? readyCount : 0,
    total: Number.isFinite(totalCount) ? totalCount : 0,
  }
}

/**
 * Determine whether a pod is healthy based on its status and ready ratio.
 * Accepts any object with optional `status` and `ready` fields.
 */
export function isPodHealthy(pod: { status?: string; ready?: string }): boolean {
  const status = (pod.status ?? '').toLowerCase()
  if (status !== 'running') return false

  const { ready, total } = parseReadyCount(pod.ready)
  return total > 0 && ready === total
}

const DECIMAL_STEP = 1000
const BINARY_STEP = 1024

/** Every suffix a Kubernetes quantity can have. `K` isn't valid in Kubernetes, but is accepted here. */
const QUANTITY_MULTIPLIERS: Record<string, number> = {
  n: DECIMAL_STEP ** -3,
  u: DECIMAL_STEP ** -2,
  m: DECIMAL_STEP ** -1,
  k: DECIMAL_STEP,
  K: DECIMAL_STEP,
  M: DECIMAL_STEP ** 2,
  G: DECIMAL_STEP ** 3,
  T: DECIMAL_STEP ** 4,
  P: DECIMAL_STEP ** 5,
  E: DECIMAL_STEP ** 6,
  Ki: BINARY_STEP,
  Mi: BINARY_STEP ** 2,
  Gi: BINARY_STEP ** 3,
  Ti: BINARY_STEP ** 4,
  Pi: BINARY_STEP ** 5,
  Ei: BINARY_STEP ** 6,
}

/**
 * Parse a Kubernetes quantity such as `500m`, `16077540Ki`, `1Ti`, `10k` or `129e6`
 * into a plain number (cores, bytes or a count). Suffixes are case-sensitive:
 * `m` means a thousandth and `M` a million. Returns 0 when there is no number.
 */
export function parseK8sQuantity(value?: string): number {
  const match = (value ?? '').trim().match(/^([+-]?[\d.]+(?:[eE][+-]?\d+)?)([a-zA-Z]*)$/)
  const num = Number.parseFloat(match ? match[1] : value ?? '')
  if (!Number.isFinite(num)) return 0
  return num * (QUANTITY_MULTIPLIERS[match?.[2] ?? ''] ?? 1)
}

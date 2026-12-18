const SECONDS_PER_UNIT: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 }

/** Convert an age or duration such as "45m", "1h 5m", or "14d" to seconds. Returns 0 when there is none. */
export function parseDurationSeconds(value?: string): number {
  return [...(value || '').matchAll(/(\d+)([smhd])/g)]
    .reduce((total, [, amount, unit]) => total + Number(amount) * SECONDS_PER_UNIT[unit], 0)
}

/** Compare ages or durations by length, so "2d" comes before "10d". */
export function compareDurations(a?: string, b?: string): number {
  return parseDurationSeconds(a) - parseDurationSeconds(b)
}

/** Compare versions number by number, so "v1.9.0" comes before "v1.10.0". */
export function compareVersions(a?: string, b?: string): number {
  return (a || '').localeCompare(b || '', undefined, { numeric: true })
}

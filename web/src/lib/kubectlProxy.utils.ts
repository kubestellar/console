const POD_PRIMARY_REASON_PRIORITY = [
  'OOMKilled',
  'CrashLoopBackOff',
  'ImagePullBackOff',
  'ErrImagePull',
  'CreateContainerConfigError',
  'CreateContainerError',
  'RunContainerError',
  'PostStartHookError',
  'Unschedulable',
  'Failed',
] as const

export function appendUniqueProblem(problems: string[], problem: string | undefined): void {
  if (!problem || problems.includes(problem)) {
    return
  }
  problems.push(problem)
}

/** 'Init:OOMKilled' and 'OOMKilled' are the same reason, in an init container or not. */
function hasReason(problem: string, reason: string): boolean {
  return problem === reason || problem === `Init:${reason}`
}

export function normalizePodProblems(problems: string[]): string[] {
  if (!problems.some(problem => hasReason(problem, 'OOMKilled'))) {
    return problems
  }

  return problems.filter(problem => (
    hasReason(problem, 'OOMKilled') ||
    hasReason(problem, 'CrashLoopBackOff') ||
    problem.startsWith('High restarts')
  ))
}

export function getPrimaryPodProblem(problems: string[], fallback: string): string {
  for (const reason of POD_PRIMARY_REASON_PRIORITY) {
    if (problems.some(problem => hasReason(problem, reason))) {
      return reason
    }
  }
  return fallback
}

export function parseResourceQuantity(value: string | undefined): number {
  if (!value) return 0
  const match = value.match(/^(\d+(?:\.\d+)?)(Ki|Mi|Gi|Ti|k|K|M|G|T|m)?$/)
  if (!match) {
    const num = parseFloat(value)
    return isNaN(num) ? 0 : num
  }
  const num = parseFloat(match[1])
  const suffix = match[2]
  switch (suffix) {
    case 'Ki':
      return num * 1024
    case 'Mi':
      return num * 1024 * 1024
    case 'Gi':
      return num * 1024 * 1024 * 1024
    case 'Ti':
      return num * 1024 * 1024 * 1024 * 1024
    case 'k':
    case 'K':
      return num * 1000
    case 'M':
      return num * 1000 * 1000
    case 'G':
      return num * 1000 * 1000 * 1000
    case 'T':
      return num * 1000 * 1000 * 1000 * 1000
    case 'm':
      return num / 1000
    default:
      return num
  }
}

export function parseResourceQuantityMillicores(value: string | undefined): number {
  if (!value) return 0
  const trimmed = value.trim()

  if (trimmed.endsWith('m')) {
    const num = parseFloat(trimmed.slice(0, -1))
    return isNaN(num) ? 0 : num
  }

  const num = parseFloat(trimmed)
  return isNaN(num) ? 0 : num * 1000
}

interface EventTimestamps {
  eventTime?: string | null
  lastTimestamp?: string | null
  firstTimestamp?: string | null
}

/** When an event was seen. Newer components, such as the scheduler, set only
 *  eventTime and leave lastTimestamp empty. Same order as EffectiveEventTime in
 *  the Go backend (#6042). */
export function getEffectiveEventTime(event: EventTimestamps): string | undefined {
  return event.eventTime || event.lastTimestamp || event.firstTimestamp || undefined
}

/** Newest first; events without a usable time go last. */
export function sortEventsNewestFirst<T extends EventTimestamps>(events: T[]): T[] {
  const timeMs = (event: T) => Date.parse(getEffectiveEventTime(event) ?? '') || 0
  return [...events].sort((a, b) => timeMs(b) - timeMs(a))
}

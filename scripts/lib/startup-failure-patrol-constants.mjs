/**
 * startup-failure-patrol-constants.mjs (lib half, split from
 * startup-failure-patrol.mjs in #25769)
 *
 * The patrol's leaf constants: the values more than one split module
 * reads at module-evaluation time (a template literal or a default
 * parameter). They live in their own import-free module so the split
 * files' dependency graph stays acyclic: any module may import them,
 * and the entry re-exports them unchanged.
 */

export const PER_PAGE = 100

/**
 * The burst class the patrol scopes to: only `pull_request_target`
 * runs. Ordinary scheduled or push startup failures are the alert
 * workflow's own (live) coverage question, not this patrol's.
 */
export const PATROL_EVENT = 'pull_request_target'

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

/**
 * Runs the Actions API will return per page (the API's maximum).
 */
export const PER_PAGE = 100

/**
 * The burst class the patrol scopes to: only `pull_request_target`
 * runs. Ordinary scheduled or push startup failures are the alert
 * workflow's own (live) coverage question, not this patrol's.
 */
export const PATROL_EVENT = 'pull_request_target'

/**
 * The label every patrol-filed tracker carries, the default the
 * select-tracker search and the issue-creation paths agree on. Lives
 * in this leaf (not the entry) because the bodies module reads it at
 * module-evaluation time as a default parameter — the one back-edge
 * of the #25769 split's first cut, closed by moving the constant
 * here so the split's dependency graph is acyclic as its changelog
 * fragment claims.
 */
export const DEFAULT_TRACKER_LABEL = 'workflow-failure'

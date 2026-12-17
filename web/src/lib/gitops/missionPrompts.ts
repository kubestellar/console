/**
 * Guided-mission prompt builders for GitOps controller failures
 * (GitOps RFC Track 3, issue #25987).
 *
 * The RFC names three failure families that guided missions must be
 * able to explain:
 *   1. controller health      - a controller object is degraded and the
 *                               operator needs the controller's own view
 *                               of why (Ready condition reason, events)
 *   2. blocked reconciliation - a reconciler (Kustomization,
 *                               HelmRelease, Argo CD Application) cannot
 *                               make progress on its object
 *   3. dependency failure     - the object's upstream source (a Flux
 *                               Source, a chart, a git revision) failed,
 *                               which blocks every reconciler that
 *                               consumes it
 *
 * All three are read-only diagnosis missions: the prompts ask the agent
 * to explain and evidence, never to mutate cluster state, matching the
 * RFC's observe-first constraint.
 *
 * Prompt text interpolates cluster-supplied fields (names, namespaces,
 * condition reasons), so every builder routes those through
 * sanitizeForPrompt — the same defense ACMM's mission prompts and
 * buildEnhancedPrompt (#15921) apply to attacker-influenceable text.
 */

import { sanitizeForPrompt } from '../sanitizeForPrompt'

/** Context shared by every GitOps guided mission. */
export interface GitOpsMissionContext {
  /** Controller kind, e.g. 'Kustomization', 'HelmRelease', 'Application'. */
  kind: string
  name: string
  namespace: string
  cluster: string
  /** The controller's own failure signal (health/sync status or Ready
   *  condition reason), when the launcher knows it. */
  statusDetail?: string
}

/** Extra context for blocked-reconciliation and dependency missions. */
export interface GitOpsReconcilerContext extends GitOpsMissionContext {
  /** The revision/chart the reconciler last applied, when known. */
  revision?: string
  /** The upstream source the reconciler consumes (sourceRef name for
   *  Flux Kustomizations, repoURL for Argo CD Applications). */
  sourceRef?: string
}

const DIAGNOSIS_REQUEST = `Please:
1. Read the controller object and its events to find the actual failure reason (kubectl get/describe, then the relevant events).
2. Explain the failure in operator language: what the controller wanted, what it got, and what broke.
3. Identify whether the root cause is the controller itself, the object it reconciles, or an upstream dependency.
4. List the evidence (condition messages, event reasons, log lines) that supports the diagnosis.
Do not change any cluster state - this is a diagnosis mission.`

function contextLine(ctx: GitOpsMissionContext): string {
  return [
    `Controller kind: ${sanitizeForPrompt(ctx.kind, 40)}`,
    `Name: ${sanitizeForPrompt(ctx.name, 200)}`,
    `Namespace: ${sanitizeForPrompt(ctx.namespace, 200)}`,
    `Cluster: ${sanitizeForPrompt(ctx.cluster, 200)}`,
  ].join('\n')
}

/**
 * Family 1: controller health. The controller object itself is
 * degraded (not Ready / unhealthy). The mission explains what the
 * controller reports about its own state.
 */
export function controllerHealthPrompt(ctx: GitOpsMissionContext): string {
  const status = ctx.statusDetail
    ? `The controller last reported: ${sanitizeForPrompt(ctx.statusDetail, 300)}`
    : ''
  return `Explain why the ${sanitizeForPrompt(ctx.kind, 40)} controller object below is degraded.

${contextLine(ctx)}
${status ? `\n${status}\n` : ''}
The object's Ready/health condition is not reporting success. Inspect the object's status conditions and the controller's recent events, then explain in plain language what is unhealthy, since when, and what an operator should look at first.

${DIAGNOSIS_REQUEST}`
}

/**
 * Family 2: blocked reconciliation. The reconciler cannot make
 * progress on its object (reconciliation stalls, retries, or errors).
 * The mission explains what is blocking the loop.
 */
export function blockedReconciliationPrompt(ctx: GitOpsReconcilerContext): string {
  const detail = ctx.statusDetail
    ? `The controller last reported: ${sanitizeForPrompt(ctx.statusDetail, 300)}`
    : 'The controller has not reported a success condition for this object.'
  const revision = ctx.revision ? `\nLast applied revision: ${sanitizeForPrompt(ctx.revision, 200)}` : ''
  const source = ctx.sourceRef ? `\nIt applies the upstream source: ${sanitizeForPrompt(ctx.sourceRef, 300)}` : ''
  return `Diagnose the blocked reconciliation of the GitOps object below.

${contextLine(ctx)}
${revision}${source}
${detail}

The reconciliation loop is not completing for this object. Determine whether the block is in the object spec, the controller's permissions, or the environment it targets, and explain what would let the loop complete.

${DIAGNOSIS_REQUEST}`
}

/**
 * Family 3: dependency failure. The object's upstream source failed,
 * which blocks every reconciler that consumes it (a Flux Source that
 * cannot fetch, a chart that cannot be pulled, a revision that does
 * not exist).
 */
export function dependencyFailurePrompt(ctx: GitOpsReconcilerContext): string {
  const source = ctx.sourceRef
    ? `It consumes the upstream source: ${sanitizeForPrompt(ctx.sourceRef, 300)}`
    : 'Its upstream source is not reported.'
  return `Diagnose the failed upstream dependency of the GitOps object below.

${contextLine(ctx)}
${source}
${ctx.statusDetail ? `The consuming controller last reported: ${sanitizeForPrompt(ctx.statusDetail, 300)}` : ''}

The object reconcilers that consume this source are blocked until it recovers. Find whether the failure is in the source itself (fetch, auth, missing revision) or in what it produces, and which downstream objects are affected.

${DIAGNOSIS_REQUEST}`
}

/** Mission titles for the three families (used with startMission). */
export const GITOPS_MISSION_TITLES = {
  controllerHealth: 'GitOps controller health',
  blockedReconciliation: 'GitOps blocked reconciliation',
  dependencyFailure: 'GitOps dependency failure',
} as const

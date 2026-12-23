# implement-fix Copilot Quota 429 — Buried-Signal Runbook

**Repository:** `kubestellar/console`
**Applies to:** `.github/workflows/implement-fix.lock.yml` (source
`.github/workflows/implement-fix.md`, workflow name "⚠️ MANDATORY: BUILD AND
LINT BEFORE EVERY COMMIT ⚠️") and its label-triggered activation path

---

## Symptom

An issue carrying both `ai-fix-requested` and `triage/accepted` receives a
label (any label event on the issue fires the workflow; a maintainer triaging
in one pass applies several), and the resulting "⚠️ MANDATORY: BUILD AND LINT
BEFORE EVERY COMMIT ⚠️" run is red with:

- the `agent` job failing after four fast attempts (~2s each,
  `attemptDurationMs` in the 2000-3000 range, `tokenCount=0`), each attempt's
  output tail reading `429 quota exceeded` / `Changes +0 -0` / `Duration 0s`;
- the `copilot-harness` lines classifying every attempt
  `failureClass=partial_execution` with **every** boolean false - in
  particular `isCAPIQuotaExceededError=false` and
  `isCAPIError400=false` - because the 429 surfaces on the driver's stderr
  (`source=stderr`, `category=unclassified`), not through the API-error
  shape the classifier keys on;
- the `conclusion` job failing with `The workflow recorded a
  report_incomplete signal; task completion was not confirmed ... Collector
  classification: engine_driver_failure`;
- the activation-side AI-credits guardrail reporting the account healthy:
  `GH_AW_DAILY_AI_CREDITS_GUARDRAIL_STATUS: under_budget`,
  `GH_AW_DAILY_AI_CREDITS_TOTAL` well below
  `GH_AW_DAILY_AI_CREDITS_THRESHOLD` (measured 964.8 of 5000 on the Dec 19
  burst), and `aiCredits source=none ... rateLimitSignal source=none` -
  the run burned zero inference, so the metered-quota guardrail has nothing
  to see.

The only automated record is one `detector_execution_failure` comment per
run on the **[aw] Detection Runs** tracker (#24835), whose body reads "The
detector failed to complete. Security assessment is incomplete" - a message
about the threat-detection job, not about the engine quota. Nothing on the
triggering issue records that its fix assignment never ran.

## The 2026-12-19 incident (issue #26120)

A maintainer triaged Auto-QA issue #26120 in one pass at 07:22:45-46 UTC,
applying `enhancement`, `help wanted`, `triage/accepted`, `auto-qa`, and
`auto-qa:centralization` - five label events. The workflow triggers on
`issues: [labeled]`, so GitHub queued five runs (the workflow's concurrency
group is keyed per issue with `queue: max`, which serializes but does not
deduplicate them). The Auto-QA labeling chain then added `ai-fix-requested`
at 07:23:01. All five runs (50459435308, 50459435392, 50459435719,
50459436023, 50459436547) activated - the triggering actor is the admin -
and every one died in its `agent` job on `429 quota exceeded`, each after
four attempts, between 07:25 and 07:48. Five `detector_execution_failure`
comments landed on #24835 (07:29-07:50), one per run. No issue was ever
filed for the quota exhaustion itself, and #26120's timeline shows no
trace that its five fix-assignment attempts had failed. The issue was
later picked up and closed by an unrelated PR (#26120 closed by prow at
09:16:20Z referencing a merged fix), so the burst left no lasting marker
anywhere except the detection tracker.

The engine quota recovered on its own later that morning: runs from
07:39:14 onward (e.g. 50460904364, 08:02+) executed their agent jobs
normally. This is the expected shape - the Copilot plan's request window
refills, so the outage is bounded but invisible while it lasts.

## Why no detector can see it

Three layers, each blind for its own structural reason:

1. **`workflow-failure-issue.yml` cannot list this workflow.** The catch-all
   triggers on `workflow_run` and its `if:` gate admits only
   `event == 'schedule' | 'workflow_dispatch'` (plus the Build-and-Deploy
   main-push special case). This workflow runs on the `issues` event, so
   even if its name were added to the watch list, the gate would filter
   the run out. Extending the gate to `issues` would file an issue on every
   label-event failure of every gh-aw workflow, including the
   correctly-skipping runs that make up the overwhelming majority.
2. **The harness's own quota classifiers miss this 429 shape.** The
   `detect-agent-errors` step sets `isCAPIQuotaExceededError` from API-error
   payloads; this failure class surfaces as driver stderr
   (`source=stderr`, `category=unclassified`) with the literal string
   `429 quota exceeded` in the output tail, so `ai_credits_rate_limit_error`
   stays `false` and the conclusion job's quota-specific handling never
   engages.
3. **The AIC guardrail measures a different quota.** The daily AI-credits
   guardrail (threshold 5000, total ~965 during the burst) counts
   successful inference; a run rejected with 429 before a single token
   bills nothing, so the guardrail reads `under_budget` throughout an
   engine-quota outage.

## Detecting it (manual check, between-runs audit)

```bash
# Failed issues-triggered runs of the workflow, newest first:
gh api "repos/kubestellar/console/actions/workflows/implement-fix.lock.yml/runs?per_page=50&event=issues" \
  --jq '.workflow_runs[] | select(.conclusion=="failure") | [.created_at, .id] | @tsv'

# For a suspicious run, confirm the signature in the agent job log:
gh api "repos/kubestellar/console/actions/jobs/<agent-job-id>/logs" \
  --allow-escape-sequences | grep -m3 "429 quota exceeded"

# The detection tracker carries one generic comment per failed run:
gh issue view 24835 --repo kubestellar/console --comments | tail -40
```

The discriminator from other agent-job failures (model-routing, missing
secret, MCP gateway): the output tail is exactly `429 quota exceeded` with
`tokenCount=0`, `hasOutput=true`, and all `is*Error` booleans false; the
run's `GH_AW_DAILY_AI_CREDITS_*` env shows `under_budget`. A failure with
`isCAPIQuotaExceededError=true` or a nonzero `GH_AW_AIC` is a different
class and not this runbook's subject.

## Triage

1. **Confirm the window is still live** by dispatching a no-op run of the
   same workflow on a scratch issue, or by reading the newest
   issues-triggered run's agent job: a green agent job means the window
   refilled and no action is needed beyond noting the burst.
2. **Re-run the assignment** for any issue whose fix was silently dropped:
   the issue still carries `ai-fix-requested` + `triage/accepted` (the
   workflow's own skip-labels - `ai-processing`, `ai-pr-draft`,
   `ai-pr-ready`, `ai-awaiting-fix` - were never applied, because the run
   died before its `assign-to-agent` safe output). Remove and re-apply
   `ai-fix-requested`, or use the workflow's `workflow_dispatch` input
   with the issue number.
3. **If the quota is exhausted org-wide** (several concurrent gh-aw
   workflows red the same way), the fix is plan-side - raise the Copilot
   plan's request ceiling or wait for the window to refill; no repository
   change helps.
4. **Do not** "fix" the workflow by widening the internal AIC threshold:
   that guardrail measures a different quota and cannot see this class at
   all (see "Why no detector can see it" #3).

## Prevention (landed 2026-12-23, issues #26168/#26374)

The scheduled Actions-API patrol this class needed has landed as
`.github/workflows/implement-fix-quota-patrol.yml` (issue #26374's
workflows half, prepared by the ci-maintainer lane's spec): every 30
minutes it runs the regression-tested `quota-429-count` mode of
`scripts/startup-failure-patrol.mjs`, which queries the workflow's own
failed `issues`-event runs over a 2-hour window (both bounds
server-side), projects each run's `agent` job id from its jobs page,
greps that job's log for the literal `429 quota exceeded` signature, and
prints the matched run list. A detected window files one deduplicated
tracker titled `implement-fix Copilot quota-429 burst` (label
`workflow-failure`) or comments on the open one, then reds the patrol
run; a dead query reds the job with no count line, so a broken patrol
never reads as a clean window. The mode's contract is pinned by section
19 of `scripts/__tests__/startup-failure-patrol.cutoff.test.mjs` and
the workflow is watched by the liveness table and the
`workflow-failure-issue.yml` catch-all like every other scheduled
patrol. The `workflow_run` shapes this repository already runs still
cannot see the class for the reasons above; the patrol is the only
detector.

## Drift guard

Section 7 of `scripts/__tests__/aw-noop-tool-wiring.test.sh` (the suite
that already pins this workflow's md and lock surfaces) holds this runbook
to the workflow shape it rests on: the incident evidence (issue #26120 and
the burst runs), the `429 quota exceeded` signature and false-classifier
markers, the guardrail-blindness premise, both index rows, and an
inversion arm keyed on the md's `issues: [labeled]` trigger and the lock's
AIC-guardrail plumbing - if a future gh-aw recompile changes either, the
suite fails so this runbook's detection analysis gets re-verified rather
than rotting. The landed Prevention state has its own pin: section 7h
below holds the runbook to the patrol's presence and shape.

# pull_request_target Startup Failure Runbook

**Repository:** `kubestellar/console`
**Applies to:** every workflow that triggers on `pull_request_target`:
`.github/workflows/hold-issue-guard.yml`, `.github/workflows/forensics-on-fix.yml`,
`.github/workflows/tier-classifier.yml`, `.github/workflows/greetings.yml`,
`.github/workflows/hive-interactive.yml`, `.github/workflows/new-contributor-pr-gate.yml`,
`.github/workflows/pr-claude-notice.yml`, `.github/workflows/ai-fix.yml`,
`.github/workflows/copilot-automation.yml`

---

## Scope Note

This runbook covers the incident class where a `pull_request_target`-triggered
workflow run concludes `startup_failure`: the run is created, never starts a
single job (the run's `/jobs` returns `total_count: 0`), its logs endpoint
returns 404, and nothing about the repository's own files explains it. It is
NOT about a `pull_request_target` workflow failing a step — that is ordinary
CI triage, not this class.

## Current Status

**Ongoing incident (as of 2026-12-06, ~84 hours in).** Since 2026-12-02
23:27:52 UTC, every `pull_request_target` run in this repository has
concluded `startup_failure` and none has succeeded. Verified counts at the
2026-12-06 ~12:10 UTC refresh (per-workflow Actions API pagination back to
the onset; each count is every `pull_request_target` run of that workflow
since onset, all concluding `startup_failure`):

| Workflow | `pull_request_target` runs since onset | Result |
|---|---|---|
| Hold Issue Guard | 1077 | 100% `startup_failure` |
| Tier Classifier | 148 | 100% `startup_failure` |
| Bug Fix Forensics | 115 | 100% `startup_failure` |
| Greetings | 89 | 100% `startup_failure` |
| New Contributor PR Gate | 89 | 100% `startup_failure` |
| PR AI Coding Notice | 89 | 100% `startup_failure` |
| Hive Interactive | 35 | 100% `startup_failure` |
| AI Fix with Copilot, Copilot PR Automation | 0 since onset (last ran 2026-05) | not affected: no runs in the window |

Per-day `Hold Issue Guard` failures: 9 on Dec 2 (post-onset), 1 on Dec 3,
583 on Dec 4, 326 on Dec 5, 158 on Dec 6 through the 11:26 UTC verification
(newest: runs
[47643814860](https://github.com/kubestellar/console/actions/runs/47643814860)/[47643815708](https://github.com/kubestellar/console/actions/runs/47643815708)
at 11:26:21-22Z on `telemetry/dashboard-engagement-emitters`, both verified
zero-jobs). The counts above are a snapshot: this section records the
per-workflow totals at each refresh so the growth rate stays visible - the
original Dec-4 snapshot (188 runs across 7 workflows) had grown ~9x by
Dec 6. Refresh the table from the same queries when touching this section.

The last `pull_request_target` success anywhere in the repository was
2026-12-02 05:03:34 UTC (Hold Issue Guard, before the onset). Human PRs are
affected identically to bot PRs. The same condition is live org-wide in
every kubestellar repository checked (kubestellar/docs, kubestellar/console-kb,
kubestellar/kubestellar-mcp, kubestellar/console-marketplace,
kubestellar/homebrew-tap) at a 100% failure rate through 2026-12-06, each
repo's last success predating the onset (docs 2026-12-01T18:30Z,
kubestellar-mcp 2026-12-01T00:50Z, console-marketplace 2026-12-01T06:28Z,
console-kb 2026-12-02T06:02Z, homebrew-tap 2026-11-30T07:49Z). Root-cause
investigation is parked with the owner on #25210 (org-level Actions settings
are not readable by this hive's tokens; nothing in any repository's files
changed in the onset window).

## Why This Class Is Dangerous

1. **The hold-label safety control is one of the dark workflows.** Hold Issue
   Guard is the mechanism that fails a PR which would auto-close a
   hold-labeled issue, and this repository's governance (see the hold-label
   rules in the repo-level agent policy) relies on it. While it
   `startup_failure`s on every PR event, the protection is simply not
   enforced: a PR closing a hold-labeled issue merges without the guard ever
   having run.
2. **The failures are invisible to every alert.** The
   `Open Issue on Workflow Failure` catch-all
   (`.github/workflows/workflow-failure-issue.yml`) gates on
   `conclusion == 'failure'` and its `workflow_run` watch list contains none
   of the `pull_request_target` workflow names — neither arm can see a
   `startup_failure`. The `Main Branch Broken` workflow watches
   `pull_request`-triggered gates, which stay green. Nothing files an issue;
   the only detection is an operator opening the Actions tab or querying the
   Actions API.
3. **Merges are not blocked.** `build-gate` and every `pull_request`-triggered
   check run on the same head SHAs in the same seconds and pass, so the
   outage persists while CI looks healthy from the PR view.

## Signature (how to recognize this class)

A run in this class has ALL of:

- `event: pull_request_target`
- `conclusion: startup_failure`, `status: completed`
- `total_count: 0` from `GET /repos/kubestellar/console/actions/runs/<id>/jobs`
- logs endpoint `GET .../runs/<id>/logs` returns 404 (no job ever started, so
  no logs exist)
- the SAME head SHA has `pull_request`-triggered workflows concluding
  `success` within the same seconds

The last point is the discriminator against a workflow-file defect: a parse
error in the file itself fails every event type, not just
`pull_request_target`. When `issues`- or `issue_comment`-triggered runs of the
same workflow files still start and conclude (even `skipped`, which is the
job-level `if` correctly not firing), the files are fine and the trigger-side
infrastructure is not.

## Detection

The scheduled Actions-API patrol is the automated detector (issue #25210,
landed 2026-12-08): `.github/workflows/startup-failure-patrol.yml` runs
daily at 08:13 UTC, queries the Actions API over a 26-hour lookback via
the regression-tested `scripts/startup-failure-patrol.mjs` (suite:
`scripts/__tests__/startup-failure-patrol.test.mjs`, wired into
build-gate), and files or comments on one deduplicated burst-tracking
issue titled "Workflow failure: pull_request_target startup_failure
burst" (label `workflow-failure`). On a clean window it posts the
all-clear comment the tracker's close condition waits for — the patrol
deliberately does not close the issue itself, so ending an incident
stays a human act. The search-then-reduce dedup block the five
alerting workflow sites pasted inline (this workflow's own two sites
included) is also extracted once into a tested `select-tracker` mode
of the patrol script (issue #25598, the accepted
console-marketplace#1245 class) — a multi-match reduces to the oldest
open tracker and warns in the run log naming every match, and a dead
or unparseable dedup query exits 1 rather than reading as
no-open-issue — but the mode is landed, not yet wired: no workflow
invokes it at this head (the rewiring is specced on #25598 for a
workflows-capable lane), so every site, including both of this
patrol's, still runs the inline block until that follow-up lands. A
failed query reds the patrol's own job rather than reporting a false
all-clear. A cap-exhausted walk (the 30-page x
100-run per-slice pagination cap cannot cover a slice) is also fatal,
never silent: the script compares the fetched total against the API's
own `total_count` for the same window query and exits 1 naming both
numbers (homebrew-tap #905's contract, the #25472 class's page-cap
variant), so re-run with a narrower `LOOKBACK_HOURS` or raise
`MAX_PAGES` after triage — while the cap is left as-is, treat the
burst as real and likely larger than the last filed issue says.
A window larger than the API's own enumeration ceiling needs the
slice walk: a status+created-filtered runs query stops serving items
after the first 1000 matched (page 11 of per_page=100 returns an
empty page while `total_count` still reports the whole window - the
first capped run, 2026-12-09, held 1082 in-window runs), so paging
deeper alone would silently under-report. The patrol reads the
whole-window `total_count` first and, above the ceiling, re-walks the
window as disjoint one-second-offset time slices (each slice gets its
own enumeration budget, the same shape `scripts/build-accm-history.mjs`
uses against the GitHub Search cap), verifying the slices' fetched
sum against the whole-window total before reporting; a shortfall or
an exhausted slice count (MAX_SLICES) stays fatal. The rendered
tracker body caps its run table at a byte budget under GitHub's
65,536-character limit, dropping the OLDEST rows first (the renderer
normalizes the walk output to globally newest-first, so the freshest
evidence is what survives) and stating the truncation in the body
itself.
The
same patrol shape runs in every sibling
repository (console-kb, homebrew-tap, console-marketplace,
kubestellar-mcp). Its own liveness is watched: the
`scheduled-workflow-liveness.yml` watch table carries
`startup-failure-patrol.yml`, so a patrol that stops triggering entirely
pages the liveness tracker. The gap recorded in
[`docs/SLO.md`](../SLO.md) is closed for this class.

For a manual check between patrol runs (or to triage a single run):

```bash
# Every pull_request_target run of the last day, newest first
gh api 'repos/kubestellar/console/actions/runs?per_page=100&created=><ISO timestamp>' \
  --paginate --jq '[.workflow_runs[] | select(.event == "pull_request_target")] |
  sort_by(.run_started_at) | reverse | .[] | "\(.run_started_at) \(.name) \(.conclusion)"'

# Confirm the zero-jobs signature on one run
gh api repos/kubestellar/console/actions/runs/<id>/jobs --jq '.total_count'
```

A single `startup_failure` is a transient; a streak across multiple PRs (or
worse, across sibling repositories) is this incident class. Cross-check at
least one sibling before escalating, since the org-wide correlation is the
strongest signal that the cause is not repo-local.

## Triage

1. **Do not edit any workflow file in response to the burst.** The affected
   files run fine on other triggers and were unchanged at onset; churning them
   adds a second, real breakage on top of a platform-side one.
2. Confirm the signature above (zero jobs, 404 logs, green `pull_request`
   runs on the same head).
3. Check siblings: the same `gh api` query against
   `kubestellar/console-kb`, `kubestellar/docs`,
   `kubestellar/kubestellar-mcp`, `kubestellar/console-marketplace`,
   `kubestellar/homebrew-tap`. If they fail identically in the same window,
   the cause is org-level or platform-level, not this repository's.
4. The root-cause investigation (org Actions settings, rulesets, GitHub
   support) is owner-only; it is parked on #25210 with the maintainer options
   already laid out.

## Recovery

This class has historically self-recovered (the 2026-11-09 and early
2026-12-04 bursts in kubestellar/console-kb did; this incident passed the
3.5-day mark on 2026-12-06 without recovering, so "wait it out" stopped
being a strategy - the Dec-4 30-hour precedent is not an upper bound). When
runs start creating jobs again:

1. Verify the next `pull_request_target` run on a real PR concludes with jobs
   (any conclusion with `total_count > 0` means the class is over).
2. Re-check Hold Issue Guard specifically: if any PR merged while the guard
   was dark that closed a hold-labeled issue, audit
   `gh pr list --state merged --limit <n>` for the outage window against
   open hold-labeled issues and reopen anything wrongly closed.
3. Record the clear time (first green `pull_request_target` run) in this
   runbook's Current Status and in the SLO gap entry, so the outage window is
   bounded in the record.

## Why No Alert Exists (and what would not work)

Two proposed remedies are provably dead and must not be re-attempted without
new evidence:

1. **A `workflow_run`-triggered `startup_failure` arm** (watch-list addition
   plus a `conclusion == 'startup_failure'` gate, as specified on #25210
   Part 1): kubestellar/console-kb#3980 demonstrated with live post-merge
   data (22 exposures of the landed arm, 81 downstream alert runs, zero
   issues filed) that GitHub never dispatches a `workflow_run`-triggered run
   for a source run that concluded `startup_failure`. The arm landed in
   console-kb on 2026-12-04 and 98 of 98 `startup_failure` source
   completions that day still produced zero alert runs — re-verified live.
   The #25210 Part 1 spec therefore cannot work as written and should not be
   applied to this repository's `workflow-failure-issue.yml` without that
   constraint being addressed first.
2. **Watching the `pull_request`-triggered checks**: they stay green by
   definition of the class.

The only viable detector demonstrated is a
scheduled Actions-API patrol (a cron workflow that lists recent
`pull_request_target` runs and files an issue when it sees a streak of
`startup_failure` with zero jobs), specified in
kubestellar/console-kb#3980 and kubestellar/homebrew-tap#817 —
and landed in this repository as `.github/workflows/startup-failure-patrol.yml`
(issue #25210, 2026-12-08).

## Escalation

- Streak under 1 hour, this repo only: monitor; historical bursts
  self-recovered.
- Streak over 2 hours, or present in siblings: comment on #25210 so the
  owner's option A (org-level investigation) has the current data.
- Hold Issue Guard dark for more than a few hours while hold-labeled issues
  have open PRs referencing them: flag it in the #25210 thread — the safety
  control being down is a governance risk, not just a convenience loss.

## Recording the Incident

Use the [postmortem issue template](../../.github/ISSUE_TEMPLATE/postmortem.yaml)
once the burst clears: onset and clear times, per-workflow run counts, the
sibling correlation table, and which PRs merged with the hold guard dark.

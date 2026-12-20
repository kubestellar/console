# Adoption Metrics Refresh - Failure Triage Runbook

**Repository:** `kubestellar/console`
**Applies to:** `.github/workflows/adoption-metrics-ga4.yml` (the weekly
Monday 08:17 UTC refresh of `docs/ADOPTION-METRICS.md`, the CNCF
incubation adoption evidence: the public-API collector arm
`scripts/collect-adoption-metrics.mjs` plus the GA4 arm
`scripts/collect-adoption-metrics-ga4.mjs`, publishing through a refresh
PR since #25880 - a dated `adoption-metrics/refresh-*` branch plus
`gh pr create`, because `main` is protected behind the required
`build-gate` check)
**Tracker:** [#26170](https://github.com/kubestellar/console/issues/26170)

---

## Current Status

**The PR-publish path has never executed (issue #26170).** The
2026-12-15 04:44 UTC `workflow_dispatch` run was the workflow's last run
of any kind; it ran 35 minutes before the PR-publish fix merged
(b9135dc1e, 05:19 UTC) and lost a fully-measured snapshot - 33 GA4
fields plus the public arm's 4, local commit 1c795f7 - to the GH006
protected-main rejection the fix retired. The first live exercise of the
publish path is the next Monday 08:17 UTC slot (or a `workflow_dispatch`
before it). `docs/plans/CNCF-INCUBATION-READINESS.md`'s adoption row
names that first green-through-publish run as its watch.

The three enrolled alert layers:

- a scheduled run that **fails** files a deduplicated `workflow-failure`
  issue through `workflow-failure-issue.yml` (`"Adoption Metrics GA4
  Refresh"` is in its `workflows:` list since #25607);
- a refresh that **stops triggering entirely** (60-day inactivity
  auto-disable, a dropped `schedule:` block, a manual Actions-UI disable)
  goes late through `scheduled-workflow-liveness.sh`'s watch table
  (`adoption-metrics-ga4.yml:Adoption Metrics GA4 Refresh:168:36`);
- a refresh PR that **never merges** (the publish-outcome class, the
  third class below) files a deduplicated `Adoption metrics refresh PR
  stalled` issue through the staleness arm
  `scheduled-workflow-liveness.yml` gained with issue #26170's workflow
  half (issue #26227 landed it): the `Check adoption-metrics refresh PR
  staleness` step runs this runbook's check on every daily patrol and
  its issue arm dedups against that stable title.

## Why This Matters

The document this workflow fills is the repository's CNCF incubation
adoption evidence. A refresh that measures every field and never
publishes leaves the incubation-readiness row open and every
GA4-defined `_TBD_` cell unfilled while the workflow's own history reads
green - the same runs-green-but-drops-results shape
[`nightly-results-tracking.md`](nightly-results-tracking.md) recorded as
a 190-day incident for the nightly suite, one publish layer later. The
[`changelog-fragment-fold.md`](changelog-fragment-fold.md) runbook
documents its own instance of the same class (its class 3).

## The Three Failure Classes and Their Discriminating Reads

Read the run's step names first; the class is which step red (or, for
the third class, that none did).

### 1. Collector step fails

`Run public-API adoption-metrics collector` or `Run GA4
adoption-metrics collector` red. The GA4 collector's own contract
(`scripts/collect-adoption-metrics-ga4.mjs`'s header): a single failed
query skips its field group with a warning and the run continues, but
missing secrets exit 2 visibly, and `--check` fails on any unwritten
GA4 field. Read the step log for which shape:

- `GA4_SERVICE_ACCOUNT_KEY and GA4_PROPERTY_ID must both be set` -
  credentials outage; the same secrets `ga4-error-monitor.yml` reads
  hourly, so its green runs are the cross-check.
- A single `GA4 query failed for "<field>": ... field keeps its
  placeholder` warning is the by-design skip (measured-or-nothing);
  only a red exit is this class.
- `customEvent:card_count is not a valid dimension` /
  `customEvent:title is not a valid dimension` are NOT failures: they
  are the #25980 owner-only registration gap (two rows stay `_TBD_`
  until the GA4 property registers those parameters).

### 2. Publish step fails

`Open refresh PR` red. Two shapes, both with the measurement intact
(it is local until the branch push):

- **`GH006: Protected branch update failed for refs/heads/main`** - the
  pre-#25880 shape, when the workflow pushed `main` directly. This
  message means the workflow regressed to a direct push; read the
  step's echoed commands.
- **the branch push or `gh pr create` fails** (an API hiccup, a race
  deleting the branch, `a pull request for this branch already exists`
  if the reuse probe missed). Nothing is lost: the next weekly run
  re-measures. The reuse probe must filter fork PRs out
  (`isCrossRepository == false` before the
  `startswith("adoption-metrics/refresh-")` match, the #25996 fork
  guard) - a fork PR's head ref name is attacker-chosen, and an
  unfiltered prefix match would steer the workflow's force-push onto a
  spoofed branch name.

### 3. Green run, unmerged PR (the silent class)

A green run whose snapshot never landed on `main`: the PR opened (or
the reuse arm force-pushed onto it) and stayed open. Before the
staleness arm landed, no issue was filed, because the run's conclusion
is `success` and the other enrolled alert layers gate on failure or
trigger-liveness. The workflow's own reuse arm
makes this the steady state: each new weekly run force-pushes the
fresh snapshot onto the still-open PR (by design, so data keeps
flowing), so the PR keeps getting newer while the doc on `main` keeps
reading its old snapshot date.

**Detect (the standing check, issue #26170's script half; wired into
the daily liveness patrol by its workflow half, issue #26227):**

```bash
bash scripts/adoption_refresh_staleness.sh check   # REPOSITORY=kubestellar/console
```

Prints one markdown bullet per open refresh PR older than 204h (one
weekly period + the liveness table's 36h grace) under the
`Adoption-metrics refresh PR stalled` header, with the PR number,
age, the workflow's newest run, and the doc's current snapshot date;
empty on a clean window; exits 1 only on a failed query (never a false
all-clear). The same command with `gh pr list`/`gh run list` by hand:

```bash
gh pr list --repo kubestellar/console --state open \
  --json number,headRefName,createdAt --jq '.[] | select(.headRefName | startswith("adoption-metrics/refresh-"))'
grep -m1 '^\*\*Last updated:\*\*' docs/ADOPTION-METRICS.md
```

**Fix:** merge the stalled refresh PR (its checks are green - the
snapshot it carries is fresher than `main`'s), or close it so the next
weekly run opens a fresh one. Then confirm the doc's `Last updated`
line moved and `_TBD_` cells filled.

The workflow wiring for this class landed in
`scheduled-workflow-liveness.yml` (issue #26170's workflow half,
delivered as issue #26227): the `Check adoption-metrics refresh PR
staleness` step runs the check above on the patrol's daily 09:26 UTC
cron, and its issue arm files or comments on the `Adoption metrics
refresh PR stalled` tracker through the tested `select-tracker` dedup.
The by-hand check above remains the between-runs backstop, the same
shape the liveness check itself kept (#25435).

## Escalation

- Two consecutive stalled weekly windows (a PR older than ~2 periods):
  treat the incubation-readiness adoption row as blocked and say so on
  the tracker; the doc is the gate's evidence.
- The #25980 dimension-registration gap (two rows) is owner-only and
  separately tracked; do not conflate it with this pipeline's health.

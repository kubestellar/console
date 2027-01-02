# Changelog Fragment Fold - Failure Triage Runbook

**Repository:** `kubestellar/console`
**Applies to:** `.github/workflows/changelog-fragment-fold.yml` (the daily
06:43 UTC scheduled fold of `changelog.d/` fragments into `CHANGELOG.md`'s
`[Unreleased]` section, landed in
[#25821](https://github.com/kubestellar/console/pull/25821) as the
structural fix for the v0.4.2 tag race
[#25805](https://github.com/kubestellar/console/issues/25805))
**Tracker:** [#25822](https://github.com/kubestellar/console/issues/25822)

---

## Current Status

**Landed 2026-12-14; first scheduled run 2026-12-15 06:59 UTC (fired on
the pre-#25882 direct-push shape and died on the GH006 branch-protection
rejection, run
[49483949812](https://github.com/kubestellar/console/actions/runs/49483949812));
publishing path reworked to a PR on 2026-12-15 (#25882), so the first
scheduled run through the PR path is the next 06:43 UTC slot after that
merge.** The workflow runs `node scripts/assemble-changelog.mjs` daily,
then pushes the folded `CHANGELOG.md` and the consumed `changelog.d/`
deletions onto a dated `changelog/fold-*` branch and opens (or reuses)
a fold PR against `main` - it does NOT push `main` directly: that first
scheduled run folded 32 bullets from 30 fragments fine and then had its
push rejected by branch protection (`GH006: Required status check
"build-gate" is expected`), the identical rejection
[#25879](https://github.com/kubestellar/console/issues/25879) recorded
for the adoption-metrics refresh and
[#25880](https://github.com/kubestellar/console/pull/25880) fixed the
same way. The reuse arm (pushing today's fold onto the still-open fold
PR's branch instead of opening a second PR) is LIVE since #25903 landed
(2026-12-15, merged as #25908): the probe lists open PRs client-side
(`gh pr list --state open --limit 100 --json
number,headRefName,isCrossRepository` plus a jq filter selecting
same-repository PRs (`isCrossRepository == false`, the #25996 fork
guard) before the `startswith("changelog/fold-")` match), so it finds
dated fold branches - `gh pr list --head` was an exact-match filter and
the old probe passed it a prefix no dated branch equals, and an
unfiltered prefix match would select a fork PR's attacker-chosen
branch name (a fork PR's head ref is named by whoever opened it, so
without the same-repository filter anyone could steer the workflow's
force-push onto a spoofed `changelog/fold-*` name here). The workflow is
designed to leave `changelog.d/` empty as its
steady state once the fold PR merges. Both alert layers are enrolled:

- a scheduled run that **fails** files a deduplicated
  `workflow-failure` issue through the
  `workflow-failure-issue.yml` catch-all (`"Changelog Fragment Fold"` is
  in its `workflows:` list);
- a fold that **stops triggering entirely** (60-day repository-inactivity
  auto-disable, a dropped `schedule:` block, a manual Actions-UI disable)
  goes late through the `scheduled-workflow-liveness.sh` watch table
  (`changelog-fragment-fold.yml:Changelog Fragment Fold:24:36` - a run
  older than 24h, filed at 36h).

What stays deliberately manual is the **promotion**: moving the whole
`[Unreleased]` section into a `## [vX.Y.Z] - YYYY-MM-DD` heading is the
pre-tag act that needs the version number and the tag-day decision
("fold daily, promote never", the #25821 design constraint). The weekly
tag's changelog pre-flight (`scripts/check-release-changelog.sh`) gates
every curated release - the manual patch/minor/major dispatches and the
scheduled Sunday 12:00 UTC weekly alike (#25933) - and since #26869 it
also refuses a stale section, so the promotion fold must land on `main`
inside the Sunday 06:43-12:00 UTC window, after that morning's fragment
fold has merged and before the tag cuts: a promotion folded earlier is
re-staled by any fragment merged after it. The scheduled fold is what
keeps the tree the pre-flight reads clean.

## Why This Matters

Before this workflow, every fold was a manually-opened PR (11 fold
motions in the 7 days to 2026-12-13), each racing the weekly tag (08:00
UTC until issue #26596 moved it to 12:00 UTC after the Dec-27 window
was lost); the v0.4.2 tag lost that race by 4m38s and tagged a tree
carrying one unconsumed fragment. A fold that quietly stops folding
rebuilds exactly that accumulating state - and #25805's option 2
(gating the weekly tag on the changelog pre-flight) is sequenced on
this workflow's reliability, so a fold outage converts into a blocked
release once that gate is adopted.

## The Three Failure Classes and Their Discriminating Reads

The run's exit code cannot see everything. Read the failed run's step
names first; the class is which step red:

### 1. Fold step: `Fold fragments into [Unreleased]` fails, naming a file

The assembler's guard (issue #25771, landed in #25801): a fragment that
is empty, has no recognized filename prefix
(`added-`/`changed-`/`fixed-`/`improved-`/`removed-`/`security-`), or
carries its own Markdown section headers (`#`..`######`) fails the run
*with the filename in the output*. The failure is in the one named
fragment, not the workflow.

**Fix:** fix or revert that one fragment on `main` (strip the headers -
the filename prefix already encodes the category - or restore the
recognized prefix), and the next day's run folds. If the tag window is
close, fold by hand after the fix:
`node scripts/assemble-changelog.mjs && git add CHANGELOG.md changelog.d/ && git commit`.

### 2. Publish step: `Open fold PR` fails after a successful fold

Two shapes, both with the fold itself intact (it is local until the
branch push):

- **`GH006: Protected branch update failed for refs/heads/main`** - the
  pre-#25882 shape, when the workflow pushed `main` directly. The
  publishing path is now the PR (a dated `changelog/fold-*` branch plus
  `gh pr create`, the #25880 pattern); this message means the workflow
  regressed to a direct push, or the fold PR branch was deleted from
  under the run. Read the step's echoed commands to see which.
- **the branch push or `gh pr create` fails** (a race deleting the
  branch, an API hiccup, `a pull request for this branch already
  exists` if the reuse probe missed). Nothing is lost: the next day's
  run re-checks out and re-folds - the assembler skips exact duplicate
  bullets already under `[Unreleased]`. The workflow's own reuse arm
  (pushing today's fold onto the open PR's branch) is live since #25903
  (merged as #25908): the probe lists open PRs client-side and filters
  by the `changelog/fold-` prefix, which finds dated fold branches. The
  pre-#25903 probe passed that prefix to `gh pr list --head` - an
  exact-match filter no dated branch equals - so it always found
  nothing and day 2 opened a second PR; if two fold PRs are open at
  once again, read the probe line in the workflow first: it should read
  `gh pr list --state open --limit 100 --json
  number,headRefName,isCrossRepository` with a jq filter selecting
  same-repository PRs (`isCrossRepository == false`, the #25996 fork
  guard) before the `startswith("changelog/fold-")` match, not the
  `--head` form and not a bare prefix match (a fork PR's head ref name
  is attacker-chosen; an unfiltered prefix match would steer the
  workflow's force-push onto a spoofed `changelog/fold-*` branch here).

**Fix:** usually none - retry next day. If two consecutive days fail the
same way, re-dispatch manually (Actions → Changelog Fragment Fold → Run
workflow; `dry_run` unchecked) after checking no fold PR is already open
(`gh pr list --state open --limit 100 --json number,headRefName,isCrossRepository --jq '[.[] | select(.isCrossRepository == false) | select(.headRefName | startswith("changelog/fold-"))] | .[].headRefName'` -
`--limit 100` pages past gh's 30-per-page default; the
`isCrossRepository == false` select keeps fork PRs out of the result
(a fork PR's head ref name is attacker-chosen, #25996); `--head
"changelog/fold-"` matches nothing: that filter is exact-match, and no
branch is named exactly the prefix). If the fold PR is
open but red on `build-gate`, read that PR's job log - the failure is in
the gate, not the fold.

**Two fold PRs open at once (no longer the steady state):** with the
reuse arm live, a daily run that finds an unmerged fold PR pushes
today's fold onto that PR's branch instead of opening a second one, so
two open fold PRs now mean the reuse arm regressed - check the probe
line (above) before anything else. If two are open anyway (a
same-minute race, or the regression is real), the runs stay green,
`CHANGELOG.md` carries both PRs' folds
(idempotent bullets are skipped on merge, so no content is lost or
duplicated), and the older PR is simply superseded. Close the older PR
(`gh pr close <n>`) and keep the newest, or merge them in any order -
the assembler's duplicate-bullet skip makes either order safe. This is
PR-count noise, not an outage: only a red run, fragments accumulating
with no run, or no open fold PR at all is an outage.

### 3. Green run with fragments left in `changelog.d/` (the silent class)

A green run whose fold did not consume everything would mean a dropped
path in the workflow's `git add CHANGELOG.md changelog.d/` scoping or a
partial fold - and no issue is filed, because the run's conclusion is
`success` and both alert layers gate on failure or staleness. Only the
committed state can see it.

**Detect by hand (the standing check):**

```bash
node scripts/assemble-changelog.mjs --check   # exits 1 naming every unconsumed fragment
gh run list --repo kubestellar/console --workflow=changelog-fragment-fold.yml --limit 10
```

A `--check` failure with a green latest run is this class. The
`workflow_dispatch` input `dry_run` (checked) previews a fold without
committing - use it to see what the assembler would consume today.

## Escalation

A fold outage before a Sunday 12:00 UTC weekly tag is the #25805 race
rebuilt: fold by hand (`node scripts/assemble-changelog.mjs`, commit
`CHANGELOG.md` and `changelog.d/` in the same change), and if the
scheduled fold stays broken across consecutive days, comment on
[#25822](https://github.com/kubestellar/console/issues/25822) - its
Done condition is the first green scheduled run folding a live tree.

Since #25882 the scheduled run's success criterion is the fold PR's
existence, not its merge: a green run that opened (or reused) a
`changelog/fold-*` PR has done its job even while that PR waits on
`build-gate` or review. Only a red run, or fragments accumulating with
no run and no open fold PR, is an outage. Since #25903 (merged as
#25908), "reused" means what it says: today's fold lands on the open
PR's branch and the open-PR count stays flat during a review backlog -
a growing count of open fold PRs is no longer an expected steady state
but a reuse-arm regression to triage.

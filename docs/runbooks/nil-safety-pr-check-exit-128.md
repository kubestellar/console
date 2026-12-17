# Nil Safety pr-check — Exit 128 on Large PRs Runbook

**Repository:** `kubestellar/console`
**Applies to:** `.github/workflows/nil-safety.yml`
(job `pr-check`, step `Check for Go file changes`)

---

## Current Status

**Open (issue #25999):** the `Check for Go file changes` step lists the
PR's changed files with `gh pr diff --name-only`, whose underlying
endpoint refuses any diff over GitHub's 20,000-line cap. On such PRs
the step's fallback `git diff origin/main...HEAD` cannot run either
(the job's `actions/checkout` is `fetch-depth: 1` on the
`pull/N/merge` ref, so no `origin/main` exists in the clone), and the
job dies with exit 128 before nilaway ever runs. The workflow half's
exact replacement (take the file list from the paginated pulls API)
is specified in #25999 and waits on the workflows lane; this runbook
is the triage read for the class until and after it lands.

---

## What This Runbook Covers

A red `pr-check` on the Nil Safety workflow whose log ends with:

```
fatal: ambiguous argument 'origin/main...HEAD': unknown revision or
path not in the working tree.
Use '--' to separate paths from revisions, like this:
'git <command> [<revision>...] -- [<file>...]'
##[error]Process completed with exit code 128.
```

with no nilaway output anywhere in the log.

## The Two Reads

The `pr-check` job can go red for two reasons that need opposite
dispositions. Separate them before touching anything:

**1. Exit 128 at the file-listing step (this runbook).** The log has
the `fatal: ambiguous argument` line above and nothing from nilaway:
the job died listing the PR's files, before any analysis. The trigger
is size, not code - `gh pr diff` returns:

```
could not find pull request diff: HTTP 406: Sorry, the diff exceeded
the maximum number of lines (20000)
PullRequest.diff too_large
```

but the step's `2>/dev/null` swallows that message, so the 406 is
never in the run log. Confirm it by hand against the PR:

```bash
gh pr diff <PR-NUMBER> --repo kubestellar/console --name-only
# HTTP 406 ... too_large  => this class
```

or check the PR's diff size (273 files, +107,184/-6 for the
first-observed case, PR #25991, runs
[49895807905](https://github.com/kubestellar/console/actions/runs/49895807905)
and
[49919982295](https://github.com/kubestellar/console/actions/runs/49919982295),
2026-12-16).

**2. Real nilaway findings (not this runbook).** The log shows
`Potential nil panic detected` blocks naming files and lines, and the
failed step is `Run nilaway` or `Filter against baseline`. That is the
gate working as designed on the PR's own code - fix the flagged
dereferences or extend the baseline per the workflow's baseline
contract; do not treat it as infra.

The tell is position: exit 128 means the job died at step 1 of 6
(`Check for Go file changes`), before `Setup Go`. A nilaway red always
shows the Go setup, install, and run steps completed first.

## Disposition for the Exit-128 Class

- **No code change to the PR can fix it.** The red is a property of
  the PR's diff size plus the workflow's file-listing step; the PR's
  own commits are irrelevant to it. Do not re-run the job expecting a
  different verdict - the 406 is deterministic.
- **The PR has had no nil-safety analysis.** Until the workflow half
  of #25999 lands, treat any over-cap PR as un-scanned by this gate:
  if its diff touches Go, run nilaway by hand on the branch before
  trusting the rest of the green checks:
  ```bash
  go install go.uber.org/nilaway/cmd/nilaway@v0.0.0-20260318203545-ad240b12fb4c
  CGO_ENABLED=1 nilaway -include-pkgs="github.com/kubestellar/console" ./...
  ```
  then diff the findings against `.github/nilaway-baseline.json` the
  way the workflow's filter step does.
- **The blocking check needs the workflow fix, not a re-run.** Once
  #25999's workflow half lands, re-run the `pr-check` job on the
  affected PR: the file list then comes from the paginated pulls API
  and the gate proceeds.

## Do Not Mistake for a Flaky Checkout

The `fatal: ambiguous argument` line reads like a transient git or
runner failure, and a re-run sometimes appears to fix it - but only
because the re-run happens on a PR (or a force-push) whose diff is
back under the cap. The cap is the cause; the git error is the
fallback failing on a checkout that never had `origin/main` at any
diff size. Verify the 406 by hand before calling any occurrence
flaky.

## The Fix Under Way

Issue #25999 specifies the exact replacement: `gh pr diff`'s stderr is
surfaced instead of swallowed, the changed-file list falls back to
`gh api --paginate repos/<repo>/pulls/<N>/files` (size-unbounded, same
paths), and an empty list from both methods fails the step with a
message naming the listing, not git. The output vocabulary
(`changed=true|false`) is unchanged, so no downstream step moves.

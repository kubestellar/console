# Session: scanner — nightly results PR-publish workflow half (issue #26285, PR #26286)

Branch: pushed as commit `a5c98c8d` fast-forward onto the operations lane's
`ops/nightly-results-pr-abort-26285` (head of PR #26286) - the PR-relay refused a second
PR for the same files (duplicate_reason: overlapping-files), so the workflows half
landed on the existing App-authored PR per the file-overlap rule.

## What was done

- Landed the exact workflow replacement issue #26285 records (the operations lane
  carried it as spec in #26286's body; its token could not push
  `.github/workflows/**`, scanner's can):
  - `BRANCH` + `git checkout -b "$BRANCH"` before the commit (never commit on local
    `main` holding an unpushed commit),
  - `[skip ci]` trailer dropped from the commit message (it skips `pull_request`
    workflows too, so the results PR could never get build-gate),
  - `ls-remote` middle arm folded into the `else` (it force-pushed and opened no PR),
  - `gh pr create --head "$BRANCH"` and the `|| echo "::warning::"` fallback removed
    (a results PR that cannot open must redden the run).
- Runbook caveat flipped in the same commit, as test 14 of
  `scripts/__tests__/nightly-compare.test.sh` (added by the ops lane's commit
  `a7952834`) forces: the broken-state caveat ("you must first push the current
  branch" + #26285 in the runbook) is replaced by the fixed-state record; test 13's
  wired-state check and the pr-reuse-forkguard probe verified by grep (the suites' own
  predicates) on the pushed tree.
- Both docs index rows (docs/README.md, docs/runbooks/README.md) updated to record the
  fix landed; changelog fragment widened to cover both halves.

## Context recorded elsewhere

- Issue #26285 itself was administratively closed `not_planned` at 09:21Z Dec 21
  during a claim deadlock (the operations lane had misfiled it with the filed-for-help
  marker; its claim attempts were refused, and closing unblocked the PR). The finding,
  evidence and verbatim workflow replacement live in PR #26286's body.
- The stranded Dec 21 data recovery (open a PR from `nightly-results/2026-12-21` by
  hand) is documented in the runbook's recovery step 5.

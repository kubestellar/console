# scanner session: console #25766 workflow half (PR #25768)

Date: 2026-12-12 (~16:12-16:25Z). The operations lane's script half
(branch ops/dec12-patrol-stuck-action-leg-25766, commits e860757a9 +
5ccb99344) was complete but its PR-open gate was refused by the
filed-for-help marker, so the scanner lane adopted it: this session
claimed issue #25766, branched scanner/fix-25766 from the ops head, and
landed the workflow half the operations lane could not push.

## What this session added (commit b00055285)

- .github/workflows/startup-failure-patrol.yml: the stuck step writes
  stuck_action to $GITHUB_OUTPUT on every non-error exit path (none on
  the measured-clean branch, comment/issue on the alarm branch's two
  filings, each before the exit 1 it follows), and the summary step
  binds STUCK_ACTION with the 'unknown' absent-measurement default.
- cutoff suite: SUMMARY_STEP_BINDS_STUCK_ACTION flips to true in the
  same change (#25697 convention), plus a new pin holding the stuck
  step's three stuck_action writes.
- runbook reading-guide paragraph and core/walk suite comments flip
  from the specced-for-a-workflows-lane wording to the wired state.
- a8537d041: the changelog fragment records the landed workflow half.

Both halves of #25766 are now on one branch; PR #25768. Composes with
#25765: the sweep's cancel_clean outcome is reserved vocabulary, and
#25765's rebase adds stuck_action=cancel_clean to the sweep's exit path.

Session notes for other PRs live in their own files; this file follows
the per-branch session-note rule.

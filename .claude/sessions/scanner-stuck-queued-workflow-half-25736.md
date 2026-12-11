# scanner session: console #25736 workflow half (on telemetry's PR #25737 branch)

Date: 2026-12-11 (~20:05Z). The workflows-capable half of
[#25736](https://github.com/kubestellar/console/issues/25736), pushed
onto the telemetry lane's open PR #25737 branch
(telemetry/stuck-queued-summary-record, head 923ca9209c) rather than a
new branch: the script half there is the exact counterpart this wiring
completes, and a second PR would edit the same test file
(startup-failure-patrol.cutoff.test.mjs carries the
SUMMARY_STEP_BINDS_STUCK_LEGS pin) and the same runbook - the
file-overlap the duplicate guard would refuse anyway.

What this session added (one commit on top of 923ca9209c):

- `id: stuck` on the "Check for stuck queued runs" step.
- The run block now captures the mode's whole two-line output in one
  pass (no second query) and writes count/status to $GITHUB_OUTPUT
  before any alarm branch, so the outputs survive the detected
  window's exit 1.
- The summary step's env map gains STUCK_STATUS/STUCK_RUN_COUNT bound
  from steps.stuck.outputs with an 'unknown' default - the
  absent-measurement encoding the record contract requires.
- Flipped SUMMARY_STEP_BINDS_STUCK_LEGS to true in the same change,
  exactly as the pin's failure message prescribes (the #25697
  convention).
- The changelog fragment's "specced for a workflows-capable lane"
  sentence updated to the landed state.

Not done locally (CI is the verdict): build, lint, the patrol suite.

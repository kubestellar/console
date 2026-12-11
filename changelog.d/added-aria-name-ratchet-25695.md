## What changed

- `web/scripts/aria-name-ratchet.mjs` gates accessible names at PR time
  (#25695, owner-approved option A): it runs the repository's own
  tag-aware scanner (`scripts/aria-a11y-scan.mjs`, the same detector
  Auto-QA's Wednesday a11y focus runs post-merge) over `web/src` and
  fails on any finding not in `web/scripts/aria-name-baseline.json` and
  on any stale baseline entry, so the ratchet only tightens. Icon-only
  buttons with no accessible name and images without alt had shipped in
  30+-instance batches since August, each caught only after merge.
  The baseline lands empty: #25700 emptied the current list, so any new
  instance blocks the PR that introduces it.
- `scripts/__tests__/aria-name-ratchet.test.sh` pins the gate's
  contract (same-scanner import, baseline shape, pristine-tree pass,
  RED planted-finding and stale-entry cases, mode behavior).
- Both are wired into `pre-merge-gate.yml` beside the wiring ratchet
  that requires every new suite to be named by a workflow.

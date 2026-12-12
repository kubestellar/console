- Added the stuck arm's own action leg to the startup-failure patrol's
  `PATROL_SUMMARY` outcome record (issue #25766): one patrol run arms two
  alarms - the startup_failure burst arm and the stuck-queued arm - and the
  record's `action` leg carried only what the burst arm's steps did, so the
  2026-12-12 08:25 UTC run that filed stuck tracker #25755 recorded
  `action: "none"` while its stuck arm was commenting on the tracker it had
  just filed. The record now carries `stuck_action`
  (`none`/`issue`/`comment`/`cancel_clean`, plus `unknown` when no stuck
  action is bound - never `none`, the same absent-measurement polarity the
  other stuck legs carry, so an absent binding cannot read as a measured
  did-nothing), a bound `STUCK_ACTION` is validated against the vocabulary
  the way `STUCK_STATUS` already is (a typo in the workflow's env wiring
  exits 1 instead of emitting a record nothing can interpret), and the
  summary table gains the "Stuck arm action" row. The workflow half lands
  with it: the stuck step writes `stuck_action` to `$GITHUB_OUTPUT` on each
  of its exit paths (`none` on a clean count, `cancel_clean` when the
  self-heal sweep clears the window, `comment`/`issue` on the tracker
  branches - always before the alarm exit so the output survives it), and
  the summary step binds `STUCK_ACTION` from that output with an `unknown`
  default. Red-first cases in the existing core, walk and cutoff suites pin
  the record shape, the default polarity, the vocabulary validation and the
  workflow wiring, and the runbook's outcome-record section and the SLO
  record-shape note name the leg's vocabulary.

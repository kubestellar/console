- Extended the startup-failure patrol's `PATROL_SUMMARY` outcome record with
  the stuck-queued legs (issue #25736): one patrol run measures two windows -
  the startup_failure burst window and the run-that-never-starts window the
  "Check for stuck queued runs" step counts - and the record carried only the
  first, so a detected stuck window read as a passing patrol in the one
  grep-able line and the step-summary table the run leaves behind. The record
  now carries `stuck_status` (`clean`/`stuck`/`query_error`, plus `unknown`
  when no stuck measurement is bound - never a clean window, the same
  absent-measurement polarity `run_count`'s literal `unknown` carries) and
  `stuck_run_count`, a bound `STUCK_STATUS` is validated against the
  vocabulary the way `PATROL_STATUS` already is, a stuck `query_error` sets
  the record level to `error` and reds the summary step (which runs
  `if: always()` and could otherwise wash out the stuck step's own red),
  and a stuck detection is an incident marker that exits 0 (the alarm exit
  belongs to the stuck step that filed the tracker). The summary table gains
  the two rows, and 9 red-first cases in
  `scripts/__tests__/startup-failure-patrol.test.mjs` pin the record shape,
  the vocabulary validation, both exit contracts and the workflow wiring's
  recorded-broken state. The workflow half landed with it: the stuck step
  writes its `run_count=`/`status=` pair to `$GITHUB_OUTPUT` before any
  alarm branch, and the summary step binds `STUCK_STATUS` and
  `STUCK_RUN_COUNT` from those outputs with an `unknown` default when the
  stuck step never wrote them (a dead query or a dropped step - never a
  clean window).

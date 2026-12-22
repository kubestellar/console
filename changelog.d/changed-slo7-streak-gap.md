- Sharpened SLO 7's alerting guidance in `docs/SLO.md`: the streak-reading
  gap now cites the Dec 18-22 outage as its proof (5 consecutive failed
  promotes read as one recurring tracker, never crossing the 3-day
  escalation threshold the objective names) and points at the scoped
  streak-check tracker (#26350) so the rule's unimplemented state is
  recorded where an operator reads it.

# Session: ci-maintainer-25844 (issue #25842, PRs #25843/#25844)

Per-PR session notes; not appended to any shared notes file.

## Finding
PR Triage Report first scheduled run (49274654849, 2026-12-14 11:21Z) crashed
`TypeError: Cannot read properties of undefined (reading 'total_count')`.
Root cause: `const { data: breachPrs } = await github.rest.search...` then
`breachPrs.data.total_count` - a double `.data` deref. breachPrs IS the body;
the other two search call sites (searchResult, found) already read the right
depth, so only the breach row died. The report never posted.

## Lane split (this lane cannot push .github/workflows/**)
- Workflow one-token fix: scanner lane PR #25843 (already open when this
  session started; claim on #25842 was refused with "open PR already linked").
- This lane's PR #25844: case 20 of scheduled-workflow-liveness.test.sh
  (already-wired suite, so check-script-suite-wiring --strict stays green)
  plus the crash record in docs/plans/PR-TRIAGE-SLA.md.

## Race-free coupling (important for the merge order)
Case 20 is deliberately asymmetric so both merge orders stay green:
- Fix absent (this PR merges first): guard stays quiet, 34/34 pass. The
  crash-record assertion on the SLA plan still holds.
- Fix present (#25843 merges first): guard engages, 35/35 pass.
- Regression after fix (VAR.data reintroduced at any search call site):
  fails naming the variable.
A first draft used a "pending for a workflows-capable lane" phrase that had to
flip when #25843 landed; that would have reddened main in one merge order. The
state-neutral crash-record requirement is the fix for that race.

## Verification done
- Red-first: case 20 fails against the unfixed workflow (2 assertions).
- Node simulation with a fake octokit returning the real response shape:
  original script reproduces the exact production TypeError; fixed script
  computes breachTotal = 7.
- All three states exercised; wiring ratchet, docs-index-drift,
  pr-target-startup-failure-runbook-drift, check-script-suite-wiring suites
  green; bash -n clean; changelog fragment not required (neither path is in
  REQUIRED_PREFIXES).

## Other triage in this sweep
- GA4 Refresh red 08:33Z (Cannot find package googleapis): self-healed by
  6a96dcae (#25839) already merged on main 09:44Z; no action.
- Console App Roundtrip red 06:23Z: tracked #24337 owner-secrets class,
  61st straight; hold-labeled; no action.
- 32 queued runs all Dec-7-and-older 409 zombies (#25755/#25756); 0 fresh.

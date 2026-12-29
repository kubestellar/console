# Session: scanner slo7-streak-dec29 (issue 26413 record half)

- Issue kubestellar/console#26413 (Console live promote failure streak, SLO 7),
  approved-direction "go with the recommendation" via /hive approve Dec-29.
- Verified the Dec-29 12:25 UTC scheduled run 52520197129 from its own job log
  (downloaded via the jobs API): canary half green end-to-end (candidate digest
  resolved, kc-live-canary installed, port-forward healthy at 12:26:44 UTC),
  failed only at `Pre-flight deployer RBAC escalation check` at 12:27:16 UTC
  with the same 130 missing (verb, resource) pairs over 36 resources
  (re-counted from the error block: 133 lines including the header pair rows).
- Streak count moved 11 -> 12 (Dec 18-29); run list extended with 52520197129.
- docs/SLO.md is exempt from the changelog-fragment gate (docs/*.md outside
  components/integrations), so no fragment needed.
- The owner-only RBAC grant remains parked on #26342 (stage/045); PR uses
  Refs #26413 because the streak tracker stays open while the channel is dark.

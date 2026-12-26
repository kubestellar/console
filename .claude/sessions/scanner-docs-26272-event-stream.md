# Session: scanner docs-26272-event-stream

- Issue kubestellar/console#26272 (Event Stream card docs, Events suite lead card).
- Verified every anchor against main @ 68145a0 before writing: registry static import
  (line 19) and mapping (line 131), liveDataCards (217), default height (301),
  dashboard events-1 6x4 at (0,0), hook default limit 20 vs component 100,
  involvedObject dead fields (config lines 33/72/77/98 vs ClusterEvent object string),
  proxy conversion (kubectlProxy.resources.ts 496), e2e mock third shape
  (Events.spec.ts 33-35), two demo sets (demoData.ts 168 vs demo_data.go 79),
  #6070 config.limit/warningsOnly wiring, #8384 footer min-height.
- Correction to the issue spec recorded in the page: EventStream.test.tsx (28 tests)
  does NOT cover config.limit override or warningsOnly filter; the page cites what
  the suite actually pins.
- PR #26281 opened via hive-open-pr; changelog fragment + README row in same commit;
  check-docs-index-drift.sh and check-changelog-fragment.mjs pass locally.
